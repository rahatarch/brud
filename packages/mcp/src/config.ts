import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export type RiskLevel = 'allow' | 'ask' | 'block';

export interface BrudMcpConfig {
  readonly name: string;
  readonly home?: string;
  readonly configPath?: string;
  readonly expose?: readonly string[];
  readonly hide?: readonly string[];
  readonly risk: Readonly<Record<string, RiskLevel>>;
  readonly defaultRisk: RiskLevel;
  readonly ttlMs: number;
  readonly approvalTimeoutMs: number;
}

const READ_LIKE_OPERATIONS = new Set(['list', 'get', 'read', 'search', 'find', 'view']);

export const DEFAULT_MCP_CONFIG: BrudMcpConfig = {
  name: 'brud',
  risk: {},
  defaultRisk: 'ask',
  ttlMs: 2_000,
  approvalTimeoutMs: 120_000,
};

function isRiskLevel(value: unknown): value is RiskLevel {
  return value === 'allow' || value === 'ask' || value === 'block';
}

function asStringArray(value: unknown, field: string): readonly string[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item.trim().length === 0)) {
    throw new Error(`Invalid brud.mcp.json: "${field}" must be an array of non-empty strings`);
  }
  return value as readonly string[];
}

/**
 * Loads `brud.mcp.json` from an explicit path or `<cwd>/brud.mcp.json`.
 * Returns safe defaults when no file exists.
 */
export function loadMcpConfig(configOrDir: string = process.cwd()): BrudMcpConfig {
  const candidate = configOrDir.endsWith('.json')
    ? resolve(configOrDir)
    : resolve(configOrDir, 'brud.mcp.json');

  let rawText: string;
  try {
    rawText = readFileSync(candidate, 'utf8');
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return DEFAULT_MCP_CONFIG;
    }
    throw error;
  }

  const parsed: unknown = JSON.parse(rawText);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid brud.mcp.json: root must be a JSON object');
  }

  const obj = parsed as Record<string, unknown>;
  const root = typeof obj.mcp === 'object' && obj.mcp !== null && !Array.isArray(obj.mcp)
    ? (obj.mcp as Record<string, unknown>)
    : obj;

  const risk: Record<string, RiskLevel> = {};
  if (root.risk !== undefined) {
    if (typeof root.risk !== 'object' || root.risk === null || Array.isArray(root.risk)) {
      throw new Error('Invalid brud.mcp.json: "risk" must be an object');
    }
    for (const [pattern, level] of Object.entries(root.risk as Record<string, unknown>)) {
      if (!isRiskLevel(level)) {
        throw new Error(`Invalid brud.mcp.json: risk["${pattern}"] must be "allow", "ask", or "block"`);
      }
      risk[pattern] = level;
    }
  }

  let defaultRisk: RiskLevel = 'ask';
  if (root.defaultRisk !== undefined) {
    if (!isRiskLevel(root.defaultRisk)) {
      throw new Error('Invalid brud.mcp.json: "defaultRisk" must be "allow", "ask", or "block"');
    }
    defaultRisk = root.defaultRisk;
  }

  const ttlMs = typeof root.ttlMs === 'number' && Number.isInteger(root.ttlMs) && root.ttlMs >= 0
    ? root.ttlMs
    : DEFAULT_MCP_CONFIG.ttlMs;

  const approvalTimeoutMs = typeof root.approvalTimeoutMs === 'number'
    && Number.isInteger(root.approvalTimeoutMs)
    && root.approvalTimeoutMs > 0
    ? root.approvalTimeoutMs
    : DEFAULT_MCP_CONFIG.approvalTimeoutMs;

  return {
    name: typeof root.name === 'string' && root.name.trim().length > 0 ? root.name.trim() : DEFAULT_MCP_CONFIG.name,
    ...(typeof root.home === 'string' && root.home.trim().length > 0 ? { home: root.home.trim() } : {}),
    ...(typeof root.configPath === 'string' && root.configPath.trim().length > 0 ? { configPath: root.configPath.trim() } : {}),
    ...(root.expose !== undefined ? { expose: asStringArray(root.expose, 'expose') } : {}),
    ...(root.hide !== undefined ? { hide: asStringArray(root.hide, 'hide') } : {}),
    risk,
    defaultRisk,
    ttlMs,
    approvalTimeoutMs,
  };
}

/** Matches simple `kind.operation` glob patterns such as `invoice.*`, `*.delete`, or `*`. */
export function matchesOperationPattern(pattern: string, kind: string, operation: string): boolean {
  const target = `${kind}.${operation}`;
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(target);
}

export function isOperationExposed(config: BrudMcpConfig, kind: string, operation: string): boolean {
  if (config.hide?.some((pattern) => matchesOperationPattern(pattern, kind, operation))) {
    return false;
  }
  if (config.expose && config.expose.length > 0) {
    return config.expose.some((pattern) => matchesOperationPattern(pattern, kind, operation));
  }
  return true;
}

export function resolveRiskLevel(config: BrudMcpConfig, kind: string, operation: string): RiskLevel {
  const exact = `${kind}.${operation}`;
  if (exact in config.risk) {
    return config.risk[exact];
  }

  for (const [pattern, level] of Object.entries(config.risk)) {
    if (pattern.includes('*') && matchesOperationPattern(pattern, kind, operation)) {
      return level;
    }
  }

  if (READ_LIKE_OPERATIONS.has(operation.toLowerCase())) {
    return 'allow';
  }

  return config.defaultRisk;
}
