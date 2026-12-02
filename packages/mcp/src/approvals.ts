import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { redactSecrets } from './logger.js';

export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'expired';

export interface PendingApproval {
  readonly approvalId: string;
  readonly client: string;
  readonly tool: string;
  readonly kind: string;
  readonly operation: string;
  readonly argsPreview: unknown;
  readonly createdAt: string;
  readonly expiresAtMs: number;
  status: ApprovalStatus;
  reason?: string;
}

interface InternalApproval extends PendingApproval {
  readonly requestKey: string;
  oneTimeTokenHash?: string;
  pendingToken?: string;
  oneTimeConsumed: boolean;
  retryConsumed: boolean;
  timer?: ReturnType<typeof setTimeout>;
  readonly waiters: Array<(status: ApprovalStatus) => void>;
}

function stableSortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableSortValue);
  }
  if (typeof value === 'object' && value !== null) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = stableSortValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalRequestKey(tool: string, args: Record<string, unknown>): string {
  return createHash('sha256')
    .update(JSON.stringify({ tool, args: stableSortValue(args) }))
    .digest('hex');
}

function sha256Hex(value: string): string {
  // Use randomBytes-sized HMAC-less hash via Node crypto
  return Buffer.from(value, 'utf8').toString('hex');
}

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/**
 * In-memory approval queue owned by the active control-panel leader.
 * Uses `setTimeout` so tests can exercise 120s expiration with fake timers.
 */
export class ApprovalQueue {
  private readonly items = new Map<string, InternalApproval>();

  createPending(input: {
    readonly client: string;
    readonly tool: string;
    readonly kind: string;
    readonly operation: string;
    readonly args: Record<string, unknown>;
    readonly timeoutMs: number;
  }): { readonly approvalId: string; readonly oneTimeToken: string; readonly expiresAtMs: number } {
    const approvalId = randomBytes(12).toString('hex');
    const oneTimeToken = randomBytes(24).toString('hex');
    const expiresAtMs = Date.now() + input.timeoutMs;

    const record: InternalApproval = {
      approvalId,
      requestKey: canonicalRequestKey(input.tool, input.args),
      client: input.client,
      tool: input.tool,
      kind: input.kind,
      operation: input.operation,
      argsPreview: redactSecrets(input.args),
      createdAt: new Date().toISOString(),
      expiresAtMs,
      status: 'pending',
      oneTimeTokenHash: sha256Hex(oneTimeToken),
      pendingToken: oneTimeToken,
      oneTimeConsumed: false,
      retryConsumed: false,
      waiters: [],
    };

    record.timer = setTimeout(() => {
      if (record.status === 'pending') {
        record.status = 'expired';
        record.reason = 'Approval timed out';
        record.oneTimeTokenHash = undefined;
        record.pendingToken = undefined;
        for (const resolveWaiter of record.waiters.splice(0)) {
          resolveWaiter('expired');
        }
      }
    }, input.timeoutMs);
    record.timer.unref?.();

    this.items.set(approvalId, record);
    return { approvalId, oneTimeToken, expiresAtMs };
  }

  /**
   * Validates and consumes the single-use browser approval link token.
   */
  consumeOneTimeToken(approvalId: string, token: string): PendingApproval | null {
    const record = this.items.get(approvalId);
    if (!record || record.oneTimeConsumed || !record.oneTimeTokenHash) {
      return null;
    }
    if (Date.now() > record.expiresAtMs || record.status !== 'pending') {
      return null;
    }
    if (!constantTimeMatch(sha256Hex(token), record.oneTimeTokenHash)) {
      return null;
    }
    record.oneTimeConsumed = true;
    record.oneTimeTokenHash = undefined;
    record.pendingToken = undefined;
    return this.toPublic(record);
  }

  /**
   * Resolves a retry for clients without MRTR/elicitation support by matching
   * `(tool, canonical(args))`. Approved and denied entries are single-use.
   */
  resolveRetry(
    tool: string,
    args: Record<string, unknown>,
  ): { readonly status: 'approved' | 'denied' | 'pending'; readonly approvalId: string; readonly oneTimeToken?: string } | null {
    const key = canonicalRequestKey(tool, args);
    const records = [...this.items.values()].reverse();
    for (const record of records) {
      if (record.requestKey !== key || record.retryConsumed) {
        continue;
      }
      if (record.status === 'pending' && Date.now() > record.expiresAtMs) {
        this.decide(record.approvalId, 'denied', 'Approval expired');
        record.status = 'expired';
        record.retryConsumed = true;
        return null;
      }
      if (record.status === 'expired') {
        record.retryConsumed = true;
        return null;
      }
      if (record.status === 'approved') {
        record.retryConsumed = true;
        return { status: 'approved', approvalId: record.approvalId };
      }
      if (record.status === 'denied') {
        record.retryConsumed = true;
        return { status: 'denied', approvalId: record.approvalId };
      }
      if (record.status === 'pending') {
        return {
          status: 'pending',
          approvalId: record.approvalId,
          ...(record.pendingToken ? { oneTimeToken: record.pendingToken } : {}),
        };
      }
    }
    return null;
  }

  decide(approvalId: string, decision: 'approved' | 'denied', reason?: string): PendingApproval | null {
    const record = this.items.get(approvalId);
    if (!record) {
      return null;
    }
    if (record.status !== 'pending') {
      return this.toPublic(record);
    }
    if (record.timer) {
      clearTimeout(record.timer);
      record.timer = undefined;
    }
    record.status = decision;
    record.reason = reason;
    record.oneTimeTokenHash = undefined;
    record.pendingToken = undefined;
    for (const resolveWaiter of record.waiters.splice(0)) {
      resolveWaiter(decision);
    }
    return this.toPublic(record);
  }

  getStatus(approvalId: string): ApprovalStatus {
    const record = this.items.get(approvalId);
    if (!record) {
      return 'denied';
    }
    if (record.status === 'pending' && Date.now() > record.expiresAtMs) {
      this.decide(approvalId, 'denied', 'Approval expired');
      return 'expired';
    }
    return record.status;
  }

  waitForDecision(approvalId: string): Promise<ApprovalStatus> {
    const record = this.items.get(approvalId);
    if (!record) {
      return Promise.resolve('denied');
    }
    if (record.status !== 'pending') {
      return Promise.resolve(record.status);
    }
    return new Promise<ApprovalStatus>((resolve) => {
      record.waiters.push(resolve);
    });
  }

  list(): readonly PendingApproval[] {
    return [...this.items.values()].map((r) => this.toPublic(r));
  }

  /**
   * Fails closed when the control panel leader exits: every pending approval
   * is denied with an explicit reason so no orphaned approval can succeed.
   */
  failAllOnLeaderExit(): number {
    let count = 0;
    for (const record of this.items.values()) {
      if (record.status === 'pending') {
        this.decide(record.approvalId, 'denied', 'leader exited before approval');
        count++;
      }
    }
    return count;
  }

  private toPublic(record: InternalApproval): PendingApproval {
    return {
      approvalId: record.approvalId,
      client: record.client,
      tool: record.tool,
      kind: record.kind,
      operation: record.operation,
      argsPreview: record.argsPreview,
      createdAt: record.createdAt,
      expiresAtMs: record.expiresAtMs,
      status: record.status,
      ...(record.reason ? { reason: record.reason } : {}),
    };
  }
}
