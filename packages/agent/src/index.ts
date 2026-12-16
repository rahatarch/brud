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
export {
  DEFAULT_GROUP_SIZE,
  agentPaths,
  runBrudAnalyze,
  runBrudGraphRead,
  runBrudJudgeSave,
} from './understand.js';
export type {
  AgentError,
  AgentPaths,
  AnalyzeInput,
  AnalyzeResult,
  GraphGroup,
  GraphReadInput,
  GraphReadResult,
  JudgeRefusal,
  JudgeSaveInput,
  JudgeSaveResult,
  JudgmentInput,
  SavedJudgment,
  UnderstandOptions,
} from './understand.js';
export {
  compressGraph,
  defaultCommandRunner,
  ensureGraph,
  GRAPHIFY_INSTALLERS,
  graphCacheDir,
  graphCachePath,
  graphifySearchPaths,
  GraphifyError,
  readGraph,
} from './graphify.js';
export type {
  CommandRun,
  CommandRunner,
  CompressedEdge,
  CompressedGraph,
  CompressedNode,
  EnsureGraphResult,
  GraphifyProvision,
} from './graphify.js';
export { runBrudCli } from './brud-cli.js';
export type { BrudCliRun, BrudCliRunner } from './brud-cli.js';
export {
  AGENT_COMMAND,
  AGENT_SERVER_NAME,
  SETUP_CLIENTS,
  agentPackageVersion,
  formatSetupSummary,
  normalizeSetupClient,
  resolveAgentLaunch,
  resolveClientConfigPath,
  runSetup,
} from './setup.js';
export type {
  AgentLaunch,
  SetupClient,
  SetupClientName,
  SetupOptions,
  SetupResult,
} from './setup.js';
export { allowListKey, kindFromFile, runBrudListExposed, runBrudWrap } from './expose.js';
export type {
  ExposeOptions,
  ExposedEntry,
  ListExposedInput,
  ListExposedResult,
  WrapInput,
  WrapResult,
} from './expose.js';
export { resolveInspectTarget, runBrudInspect } from './inspect.js';
export type {
  InspectExposure,
  InspectInput,
  InspectKind,
  InspectOptions,
  InspectPackage,
  InspectParticipant,
  InspectResult,
} from './inspect.js';
export {
  CONNECT_CLIENTS,
  runBrudCall,
  runBrudCheck,
  runBrudConnect,
  runBrudDoctor,
  runBrudVerify,
} from './verify.js';
export type {
  CallInput,
  CallOptions,
  CallResult,
  CheckInput,
  CheckOptions,
  CheckResult,
  CliFinding,
  ConnectClient,
  ConnectInput,
  ConnectOptions,
  ConnectResult,
  DoctorInput,
  DoctorOptions,
  DoctorResult,
  FindingsResult,
  VerifyCheck,
  VerifyFailure,
  VerifyInput,
  VerifyOptions,
  VerifyResult,
} from './verify.js';
export {
  AGENT_VERSION,
  BRUD_ANALYZE_TOOL,
  BRUD_CALL_TOOL,
  BRUD_CHECK_TOOL,
  BRUD_CONNECT_TOOL,
  BRUD_DOCTOR_TOOL,
  BRUD_GRAPH_READ_TOOL,
  BRUD_INSPECT_TOOL,
  BRUD_INIT_TOOL,
  BRUD_JUDGE_SAVE_TOOL,
  BRUD_LIST_EXPOSED_TOOL,
  BRUD_TOOLS,
  BRUD_VERIFY_TOOL,
  BRUD_WRAP_TOOL,
  handleLine,
  handleMessage,
  serveStdio,
} from './mcp.js';
export type { AgentServerOptions, JsonRpcMessage } from './mcp.js';
