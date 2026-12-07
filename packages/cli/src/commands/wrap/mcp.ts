/** A risk level a caller must satisfy before an operation may run. */
export type RiskLevel = 'allow' | 'ask' | 'block';

/** One operation projected from a unit into the MCP surface. */
export interface McpOperation {
  readonly kind: string;
  readonly name: string;
  readonly profile: 'D' | 'W' | 'L';
}

/** The generated `brud.mcp.json` document. */
export interface McpConfig {
  readonly risk: Readonly<Record<string, RiskLevel>>;
  readonly defaultRisk: RiskLevel;
}

/** Operation-name prefixes whose calls only read state. */
const READ_PREFIXES = ['get', 'read', 'list', 'fetch', 'query', 'balance', 'is', 'has', 'check', 'validate', 'find', 'search', 'view', 'load', 'show'];

/** Operation-name prefixes whose calls remove state, which is never allowed by default. */
const DESTRUCTIVE_PREFIXES = ['delete', 'remove', 'destroy', 'drop', 'purge', 'clear', 'erase'];

function startsWithAny(name: string, prefixes: readonly string[]): boolean {
  const lower = name.toLowerCase();

  return prefixes.some((prefix) => lower.startsWith(prefix));
}

/** The last segment of a possibly dotted operation name, such as the `balance` in `Account.balance`. */
function leafName(name: string): string {
  return name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : name;
}

/** Operation-name words that mark a read-only call, matched anywhere in the name. */
const READ_WORDS = ['balance', 'count', 'total', 'status', 'info', 'summary', 'permissions', 'session'];

function containsAny(name: string, words: readonly string[]): boolean {
  const lower = name.toLowerCase();

  return words.some((word) => lower.includes(word));
}

/** The safe default risk level for one operation. */
export function riskFor(operation: McpOperation): RiskLevel {
  const leaf = leafName(operation.name);

  if (startsWithAny(leaf, DESTRUCTIVE_PREFIXES)) {
    return 'block';
  }

  if (operation.profile === 'W') {
    return 'ask';
  }

  // A leading read verb (`getX`, `listX`, `isX`) or a read word inside the name (`accountBalance`) reads state.
  if (startsWithAny(leaf, READ_PREFIXES) || containsAny(leaf, READ_WORDS)) {
    return 'allow';
  }

  return 'ask';
}

/**
 * Builds the risk map for every operation under `kind.operation`, the key the
 * MCP bridge resolves against first. Every other operation falls back to `ask`.
 */
export function synthesizeMcpConfig(operations: readonly McpOperation[]): McpConfig {
  const risk: Record<string, RiskLevel> = {};

  for (const operation of [...operations].sort((left, right) => {
    const leftKey = `${left.kind}.${left.name}`;
    const rightKey = `${right.kind}.${right.name}`;

    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  })) {
    risk[`${operation.kind}.${operation.name}`] = riskFor(operation);
  }

  return { risk, defaultRisk: 'ask' };
}

/** Renders the MCP config as JSON text. */
export function renderMcpConfig(config: McpConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}
