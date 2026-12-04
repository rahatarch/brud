import type { RiskLevel } from './config.js';

export interface McpAuditLogEntry {
  readonly timestamp: string;
  readonly client: string;
  readonly tool: string;
  readonly decision:
    | RiskLevel
    | 'pending_confirmation'
    | 'allowed'
    | 'blocked'
    | 'denied'
    | 'refused'
    | 'error'
    | 'approved'
    | 'expired'
    | 'warn';
  readonly detail?: string;
  readonly args?: Readonly<Record<string, unknown>>;
}

const SECRET_KEY_PATTERN = /(secret|password|token|api[_-]?key|encryptionKey)/i;

export function redactSecrets(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(redactSecrets);
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SECRET_KEY_PATTERN.test(k) ? '[REDACTED]' : redactSecrets(v);
  }
  return out;
}

/**
 * Writes diagnostic and audit logs strictly to `stderr` (never `stdout`)
 * so `stdout` remains clean for JSON-RPC 2.0 MCP frames.
 */
export class McpLogger {
  private readonly entries: McpAuditLogEntry[] = [];
  private readonly writeLine: (line: string) => void;

  constructor(writeLine: (line: string) => void = (line) => process.stderr.write(`${line}\n`)) {
    this.writeLine = writeLine;
  }

  record(entry: Omit<McpAuditLogEntry, 'timestamp'>): McpAuditLogEntry {
    const redactedArgs = entry.args
      ? (redactSecrets(entry.args) as Readonly<Record<string, unknown>>)
      : undefined;
    const full: McpAuditLogEntry = {
      timestamp: new Date().toISOString(),
      client: entry.client,
      tool: entry.tool,
      decision: entry.decision,
      ...(entry.detail !== undefined ? { detail: entry.detail } : {}),
      ...(redactedArgs !== undefined ? { args: redactedArgs } : {}),
    };
    this.entries.push(full);
    if (this.entries.length > 500) {
      this.entries.shift();
    }
    const suffix = full.detail ? ` (${full.detail})` : '';
    this.writeLine(`[brud-mcp] ${full.timestamp} ${full.client} called ${full.tool} -> ${full.decision}${suffix}`);
    return full;
  }

  list(): readonly McpAuditLogEntry[] {
    return [...this.entries];
  }
}
