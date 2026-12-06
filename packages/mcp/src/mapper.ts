import type { KernelKindInfo, KernelKindOperation } from '@brud/protocol';
import type { BrudMcpConfig, RiskLevel } from './config.js';
import { isOperationExposed, resolveRiskLevel } from './config.js';

export interface McpToolAnnotations {
  readonly readOnlyHint: boolean;
  readonly destructiveHint: boolean;
}

export interface MappedMcpTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly outputSchema?: Readonly<Record<string, unknown>>;
  readonly kind: string;
  readonly operation: string;
  readonly isOpenKind: boolean;
  readonly hasDeclaredInputSchema: boolean;
  readonly risk: RiskLevel;
  readonly annotations?: McpToolAnnotations;
}

export const ASK_CONFIRMATION_PREFIX =
  "[Requires user confirmation: Ask the user's permission through your answer/permission dialogue if available, if not, ask normally.] ";

function annotationsForRisk(risk: RiskLevel): McpToolAnnotations | undefined {
  if (risk === 'allow') {
    return { readOnlyHint: true, destructiveHint: false };
  }
  if (risk === 'ask') {
    return { readOnlyHint: false, destructiveHint: true };
  }
  return undefined;
}

function descriptionForRisk(risk: RiskLevel, description: string): string {
  return risk === 'ask' ? `${ASK_CONFIRMATION_PREFIX}${description}` : description;
}

const DEFAULT_INPUT_SCHEMA: Readonly<Record<string, unknown>> = {
  type: 'object',
};

function sanitizeToolSegment(segment: string): string {
  return segment.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function buildDescription(kindInfo: KernelKindInfo, opName: string, opInfo?: KernelKindOperation): string {
  const parts = [opInfo?.description, kindInfo.description].filter(
    (part): part is string => typeof part === 'string' && part.trim().length > 0,
  );
  if (parts.length > 0) {
    return parts.join(' — ');
  }
  return `Run ${kindInfo.kind}.${opName} in this app`;
}

/**
 * Maps `kernel.kinds` metadata into deterministic, sorted MCP tool definitions.
 */
export function mapKindsToMcpTools(
  kinds: readonly KernelKindInfo[],
  config: BrudMcpConfig,
): readonly MappedMcpTool[] {
  const mapped: MappedMcpTool[] = [];
  const sortedKinds = [...kinds].sort((a, b) => a.kind.localeCompare(b.kind));

  for (const kindInfo of sortedKinds) {
    const operations = kindInfo.operations;
    if (!operations || Object.keys(operations).length === 0) {
      // Open kind fallback (`<kind>_call`)
      if (!isOperationExposed(config, kindInfo.kind, 'call')) {
        continue;
      }
      const openRisk = resolveRiskLevel(config, kindInfo.kind, 'call');
      const openAnnotations = annotationsForRisk(openRisk);
      mapped.push({
        name: `${sanitizeToolSegment(kindInfo.kind)}_call`,
        description: descriptionForRisk(openRisk, buildDescription(kindInfo, 'call')),
        inputSchema: {
          type: 'object',
          properties: {
            operation: { type: 'string', description: 'Operation name to invoke' },
            params: { type: 'object', description: 'Operation parameters' },
          },
          required: ['operation'],
        },
        kind: kindInfo.kind,
        operation: 'call',
        isOpenKind: true,
        hasDeclaredInputSchema: true,
        risk: openRisk,
        ...(openAnnotations ? { annotations: openAnnotations } : {}),
      });
      continue;
    }

    const sortedOps = Object.keys(operations).sort((a, b) => a.localeCompare(b));
    for (const opName of sortedOps) {
      if (!isOperationExposed(config, kindInfo.kind, opName)) {
        continue;
      }
      const opInfo = operations[opName] as KernelKindOperation & {
        readonly output?: Readonly<Record<string, unknown>>;
      };
      const hasDeclaredInputSchema = Boolean(opInfo?.input && typeof opInfo.input === 'object');
      const inputSchema = hasDeclaredInputSchema
        ? opInfo.input!
        : DEFAULT_INPUT_SCHEMA;

      const opRisk = resolveRiskLevel(config, kindInfo.kind, opName);
      const opAnnotations = annotationsForRisk(opRisk);
      mapped.push({
        name: `${sanitizeToolSegment(kindInfo.kind)}_${sanitizeToolSegment(opName)}`,
        description: descriptionForRisk(opRisk, buildDescription(kindInfo, opName, opInfo)),
        inputSchema,
        ...(opInfo?.output && typeof opInfo.output === 'object' ? { outputSchema: opInfo.output } : {}),
        kind: kindInfo.kind,
        operation: opName,
        isOpenKind: false,
        hasDeclaredInputSchema,
        risk: opRisk,
        ...(opAnnotations ? { annotations: opAnnotations } : {}),
      });
    }
  }

  return mapped;
}
