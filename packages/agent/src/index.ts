/** The published package name of the end-user BrudOS agent. */
export const AGENT_PACKAGE_NAME = '@brud/agent';

export { runBrudInit } from './brud-init.js';
export type {
  BrudInitError,
  BrudInitInput,
  BrudInitLanguage,
  BrudInitOptions,
  BrudInitResult,
  CliRun,
} from './brud-init.js';
export { AGENT_VERSION, BRUD_INIT_TOOL, handleLine, handleMessage, serveStdio } from './mcp.js';
export type { AgentServerOptions, JsonRpcMessage } from './mcp.js';
