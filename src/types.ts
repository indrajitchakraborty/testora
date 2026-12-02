export type TestingApproach = 'web' | 'api';

export type EnvironmentType = 'Development' | 'Staging' | 'Production';

export type BrowserType = 'Chromium' | 'Firefox' | 'WebKit';

export type ExecutionMode = 'Headless' | 'Headed';

export type WebExecutionStrategy = 'Individual' | 'Parallel';

export type WebExecutionEngine = 'playwright-mcp' | 'playwright-cli';

export type AiAgentId =
  | 'builtin-llm'
  | 'claude-code'
  | 'gemini-cli'
  | 'codex-cli'
  | 'copilot-cli'
  | 'qwen-code'
  | 'opencode';

export interface AiAgentInfo {
  id: AiAgentId;
  name: string;
  command: string | null;
  kind: 'builtin' | 'cli';
  installed: boolean;
  version: string | null;
  executablePath: string | null;
  description: string;
}

export type StepStatus = 'Pending' | 'Running' | 'Passed' | 'Failed' | 'Skipped';

export type RunStatus = 'Running' | 'Passed' | 'Failed' | 'Stopped';

export type McpConnectionStatus = 'Connected' | 'Disconnected' | 'Connection Failed';

export type LlmProviderId =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'together'
  | 'mistral'
  | 'deepseek'
  | 'ollama'
  | 'custom';

export interface LlmProviderPreset {
  id: LlmProviderId;
  name: string;
  kind: 'openai-compatible' | 'anthropic' | 'gemini' | 'ollama';
  defaultBaseUrl: string;
  requiresApiKey: boolean;
  defaultModel: string;
  placeholderKey: string;
}

export interface LlmModelOption {
  id: string;
  label: string;
}

export interface LlmConfig {
  providerId: LlmProviderId;
  baseUrl: string;
  apiKey: string;
  apiKeyConfigured?: boolean;
  apiKeyMasked?: string;
  model: string;
  availableModels: LlmModelOption[];
  lastVerifiedAt?: string | null;
  status: 'unconfigured' | 'configured' | 'connected' | 'error';
  lastError?: string;
}

export type GovernanceMode = 'strict-redact' | 'block-sensitive' | 'local-only';

export interface GovernancePolicy {
  mode: GovernanceMode;
  zeroRetentionMode: boolean;
  redactPersistentStorage: boolean;
  redactPiiInAiPrompts: boolean;
  reaSecurityAudit: boolean;
  blockOnHighRiskExposure?: boolean;
}

export interface GovernanceCredential {
  id: string;
  name: string;
  placeholder: string;
  category: 'credential' | 'password' | 'api_key' | 'token' | 'pii';
  description?: string;
  hasValue?: boolean;
  maskedPreview?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface GovernanceAuditSummary {
  mode: GovernanceMode;
  policyEnforced: boolean;
  zeroRetentionMode: boolean;
  redactPersistentStorage: boolean;
  llmReceivedSecrets: boolean;
  llmMemoryDisabled: boolean;
  sensitiveItemsDetected: number;
  sensitiveCategories: string[];
  redactedCount: number;
  tokensIssued?: Array<{ placeholder: string; category: string; masked: string }>;
  localFallbackUsed?: boolean;
  reaSecurityFindingsCount?: number;
  auditTimestamp: string;
}

export interface ReaSecurityFinding {
  id: string;
  severity: 'high' | 'medium' | 'low' | 'info';
  category: string;
  source: 'REA' | 'DOM' | 'Transport';
  title: string;
  detail: string;
  recommendation: string;
}

export interface ReaSecurityAudit {
  riskLevel: 'high' | 'medium' | 'low' | 'clean';
  findings: ReaSecurityFinding[];
  sensitiveFieldsDetected: number;
  passwordInputsCount: number;
  exposedSecretsCount: number;
  storageKeysCount: number;
  redactedForLlm: boolean;
  auditedAt: string;
}

export interface WebProject {
  id: string;
  name: string;
  description: string;
  baseUrl: string;
  environment: EnvironmentType;
  createdAt: string;
  updatedAt: string;
}

export type WebAssertionType =
  | 'text_visible'
  | 'text_not_visible'
  | 'element_visible'
  | 'element_not_visible'
  | 'element_text'
  | 'element_attribute'
  | 'element_count'
  | 'url_contains'
  | 'url_equals'
  | 'title_contains'
  | 'title_equals'
  | 'no_console_errors'
  | 'custom_eval';

export type WebAssertionOperator =
  | 'contains'
  | 'equals'
  | 'not_contains'
  | 'matches'
  | 'gte'
  | 'lte'
  | 'gt'
  | 'truthy';

export interface WebAssertion {
  id: string;
  type: WebAssertionType;
  label?: string;
  target?: string;
  attribute?: string;
  operator?: WebAssertionOperator;
  expected: string;
  enabled: boolean;
}

export interface WebAssertionResult {
  id: string;
  type: WebAssertionType;
  label: string;
  target?: string;
  attribute?: string;
  operator?: WebAssertionOperator;
  expected: string;
  actual: string;
  passed: boolean;
  durationMs: number;
  error?: string;
  screenshotDataUrl?: string;
  screenshotUrl?: string;
}

export interface WebTest {
  id: string;
  projectId: string;
  name: string;
  websiteUrl: string;
  browser: BrowserType;
  browsers?: BrowserType[];
  executionStrategy?: WebExecutionStrategy;
  executionMode: ExecutionMode;
  engine: WebExecutionEngine;
  aiAgentId?: AiAgentId;
  mcpServerId?: string;
  cliSkillId?: string;
  cliSkillName?: string;
  timeoutMs?: number;
  maxRetries?: number;
  instructions: string;
  assertions?: WebAssertion[];
  lastStatus?: RunStatus;
  lastExecutedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebExecutionStep {
  stepNumber: number;
  action: string;
  status: StepStatus;
  durationMs: number;
  detail?: string;
  error?: string;
  expected?: string;
  actual?: string;
  startedAt?: string;
  completedAt?: string;
  skillUsed?: string;
  toolUsed?: string;
  attempts?: number;
  screenshotDataUrl?: string;
  screenshotUrl?: string;
}

export interface WebRunReportFiles {
  htmlReady: boolean;
  pdfReady: boolean;
  pdfError?: string | null;
  htmlUrl: string;
  pdfUrl: string;
  generatedAt: string;
}

export interface ReaStatusInfo {
  connected: boolean;
  installed: boolean;
  packageName?: string;
  version?: string | null;
  skillVersion?: string | null;
  totalTools: number;
  totalCliCommands?: number;
  availableWebTools: string[];
  registrations: Array<{ client: string; state: string; configPath?: string }>;
  doctorHealthy: boolean;
  entrypointSource?: string | null;
  commandPath?: string;
  error?: string | null;
  checkedAt?: string;
}

export interface WebsiteInspectionSummary {
  reachable: boolean;
  requestedUrl: string;
  finalUrl: string;
  statusCode: number;
  title: string;
  durationMs: number;
  dom: {
    headings: Array<{ level: string; text: string }>;
    forms: Array<{ index: number; id: string; name: string; action: string; method: string; fieldCount: number }>;
    inputs: Array<{
      tag: string;
      type: string;
      name: string;
      id: string;
      label: string;
      placeholder: string;
      required: boolean;
      disabled: boolean;
      minLength: number | null;
      maxLength: number | null;
      pattern: string | null;
      selector: string;
    }>;
    selects: Array<{
      name: string;
      id: string;
      label: string;
      required: boolean;
      selector: string;
      options: Array<{ text: string; value: string }>;
    }>;
    buttons: Array<{ text: string; type: string; id: string; disabled: boolean; selector: string }>;
    links: Array<{ text: string; href: string }>;
    bodyTextExcerpt: string;
  } | null;
  capabilities?: {
    hasPasswordField: boolean;
    hasLoginHints: boolean;
    hasRegistrationHints: boolean;
    hasSearchHints: boolean;
    hasCheckoutHints: boolean;
    hasFormElements: boolean;
  } | null;
  consoleErrors?: string[];
  pageErrors?: string[];
  screenshotUrl?: string | null;
  securityAudit?: ReaSecurityAudit | null;
  reaAnalysis?: {
    connected: boolean;
    durationMs?: number;
    toolsUsed: string[];
    evidenceIds: string[];
    targetSummary?: { targetId: string; url: string; title: string } | null;
    pageInspection?: {
      evidenceId?: string | null;
      title?: string;
      url?: string;
      origin?: string;
      browserProduct?: string;
      domNodeCount?: number | null;
      accessibilityNodeCount?: number | null;
      accessibilityPreview?: string[];
      domUrls?: string[];
      storageKeys?: string[];
      networkRequestCount?: number;
      networkRequests?: Array<{
        method: string;
        url: string;
        status: number | null;
        resourceType?: string;
      }>;
      consoleEventCount?: number;
    } | null;
    bundleAnalysis?: {
      evidenceId?: string | null;
      endpointCandidates?: string[];
      routeCount?: number | null;
      scriptCount?: number | null;
    } | null;
    webMcpTools?: unknown[];
    limitations?: string[];
    error?: string | null;
  } | null;
  error?: string | null;
  logs?: string[];
}

export type TestCaseCategory = 'Positive' | 'Negative' | 'Boundary' | 'Validation';
export type TestCasePriority = 'Critical' | 'High' | 'Medium' | 'Low';

export interface GeneratedTestCase {
  id: string;
  title: string;
  category: TestCaseCategory;
  priority: TestCasePriority;
  objective: string;
  preconditions: string;
  testData: Record<string, unknown>;
  steps: string[];
  expectedResult: string;
  assertions: Array<{
    id?: string;
    type: WebAssertionType;
    target?: string;
    operator?: string;
    expected: string;
    enabled?: boolean;
  }>;
  groundedElements: string[];
  approved: boolean;
}

export interface TestCaseFolder {
  id: string;
  name: string;
  parentId?: string | null;
  projectId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SavedTestCase {
  id: string;
  caseCode: string;
  projectId: string;
  folderId?: string | null;
  title: string;
  category: TestCaseCategory;
  priority: TestCasePriority;
  objective: string;
  preconditions: string;
  testData: Record<string, unknown>;
  steps: string[];
  expectedResult: string;
  assertions: WebAssertion[];
  groundedElements: string[];
  websiteUrl: string;
  browser: BrowserType;
  browsers?: BrowserType[];
  executionStrategy?: WebExecutionStrategy;
  executionMode: ExecutionMode;
  engine: WebExecutionEngine;
  aiAgentId?: AiAgentId;
  mcpServerId?: string;
  cliSkillId?: string;
  timeoutMs?: number;
  maxRetries?: number;
  source?: 'REA + AI' | 'Manual';
  reaEvidenceIds?: string[];
  lastStatus?: RunStatus;
  lastExecutedAt?: string;
  lastRunId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecoveryHistoryEntry {
  stepNumber: number;
  attempt: number;
  issue: string;
  investigation: string;
  recoveryAction: string;
  recovered: boolean;
  timestamp: string;
}

export interface WebRun {
  id: string;
  batchId?: string;
  workerIndex?: number;
  testId: string;
  testName: string;
  projectId: string;
  projectName: string;
  engine: WebExecutionEngine;
  browser: BrowserType;
  executionStrategy?: WebExecutionStrategy;
  executionMode: ExecutionMode;
  targetUrl: string;
  status: RunStatus;
  durationMs: number;
  startedAt: string;
  completedAt?: string;
  skillId?: string | null;
  skillUsed?: string;
  aiAgentId?: string;
  aiAgentName?: string;
  aiAgentFallbackReason?: string | null;
  llmProvider?: string;
  llmModel?: string;
  bridgeCalls?: number;
  mcpServerName?: string;
  discoveredMcpTools?: string[];
  reportFiles?: WebRunReportFiles;
  steps: WebExecutionStep[];
  assertions?: WebAssertionResult[];
  logs: string[];
  console: string[];
  errors: string[];
  screenshotDataUrl?: string;
  latestScreenshotUrl?: string;
  previewFrameId?: number;
  reaAnalysis?: {
    connected: boolean;
    durationMs?: number;
    toolsUsed?: string[];
    evidenceIds?: string[];
    accessibilityNodeCount?: number | null;
    networkRequestCount?: number;
    endpointCandidates?: string[];
    securityAudit?: ReaSecurityAudit | null;
    error?: string | null;
  } | null;
  governance?: GovernanceAuditSummary | null;
  inspectionSummary?: {
    reachable: boolean;
    finalUrl?: string;
    statusCode?: number;
    title?: string;
    formsCount?: number;
    inputsCount?: number;
    buttonsCount?: number;
    linksCount?: number;
    screenshotUrl?: string | null;
  } | null;
  aiPlanSummary?: string | null;
  recoveryHistory?: RecoveryHistoryEntry[];
  pageSnapshot?: {
    url: string;
    statusCode: number;
    title: string;
    contentType: string;
    textPreview: string;
    htmlBytes: number;
  };
}

export type BatchExecutionMode = 'parallel' | 'sequential';

export type BatchItemStatus = 'Queued' | 'Running' | 'Passed' | 'Failed' | 'Stopped';

export interface WebBatchRunItem {
  testId: string;
  testName: string;
  projectName: string;
  websiteUrl: string;
  browser: BrowserType;
  executionMode?: ExecutionMode;
  engine: WebExecutionEngine;
  status: BatchItemStatus;
  runId?: string;
  workerIndex?: number;
  startedAt?: string;
  completedAt?: string;
  durationMs: number;
  stepsTotal: number;
  stepsPassed: number;
  stepsFailed: number;
  assertionsTotal: number;
  assertionsPassed: number;
  assertionsFailed: number;
  latestScreenshotUrl?: string;
  error?: string;
}

export interface WebBatchRun {
  id: string;
  suiteId?: string;
  name: string;
  mode: BatchExecutionMode;
  browserMode?: ExecutionMode;
  concurrency: number;
  status: RunStatus;
  startedAt: string;
  completedAt?: string;
  durationMs: number;
  cumulativeDurationMs: number;
  totalTests: number;
  passedTests: number;
  failedTests: number;
  stoppedTests: number;
  runningTests: number;
  queuedTests: number;
  items: WebBatchRunItem[];
  reportFiles?: WebRunReportFiles;
  reaSummary?: {
    enabled: boolean;
    toolsUsed: string[];
    evidenceIds: string[];
    runsWithRea: number;
    endpointCandidatesCount: number;
  };
  governance?: GovernanceAuditSummary | null;
}

export interface WebTestSuiteReaAnalysis {
  connected: boolean;
  analyzedAt: string;
  durationMs: number;
  summary: string;
  toolsUsed: string[];
  evidenceIds: string[];
  urlsChecked: string[];
  endpointCandidates: string[];
  accessibilityNodesTotal: number;
  networkRequestsTotal: number;
  webMcpToolsCount: number;
  error?: string | null;
}

export type SuiteRunStrategy = 'standalone' | 'parallel' | 'sequential';

export interface WebTestSuite {
  id: string;
  name: string;
  description: string;
  projectId?: string;
  testIds: string[];
  runStrategy?: SuiteRunStrategy;
  browser: BrowserType;
  browsers?: BrowserType[];
  browserMode: ExecutionMode;
  executionMode: BatchExecutionMode;
  concurrency: number;
  useReaAnalysis?: boolean;
  reaAnalysis?: WebTestSuiteReaAnalysis | null;
  lastBatchId?: string;
  lastStatus?: RunStatus;
  lastExecutedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpServerConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  status: McpConnectionStatus;
  lastCheckedAt?: string;
  lastError?: string;
  tools?: McpToolInfo[];
  serverInfo?: { name?: string; version?: string } | null;
  protocolVersion?: string | null;
}

export interface PlaywrightBrowserInfo {
  name: BrowserType;
  installed: boolean;
  revision: string | null;
  executablePath: string | null;
  source: 'playwright-cache' | 'system' | 'missing';
}

export interface PlaywrightSkillInfo {
  id: string;
  name: string;
  displayName: string;
  description: string;
  filename: string;
  path?: string;
  source: 'installed' | 'custom';
  isDefault: boolean;
  uploadedAt?: string;
  content?: string;
  directives?: {
    preferredMode?: ExecutionMode | null;
    slowMoMs?: number;
    snapshotBeforeInteract?: boolean;
    waitForNetworkIdle?: boolean;
    scrollIntoView?: boolean;
    checkConsoleErrors?: boolean;
    summary?: string[];
  };
}

export interface PlaywrightGuidanceItem {
  level: 'info' | 'warning' | 'error';
  title: string;
  message: string;
  command?: string;
}

export interface PlaywrightCliStatus {
  cliInstalled: boolean;
  cliVersion: string | null;
  cliDetail?: string;
  cliPath?: string | null;
  playwrightInstalled?: boolean;
  playwrightCoreVersion?: string | null;
  playwrightCorePath?: string | null;
  playwrightGlobalInstalled?: boolean;
  playwrightGlobalVersion?: string | null;
  playwrightGlobalPath?: string | null;
  skillInstalled: boolean;
  skillPath: string | null;
  installedSkills?: PlaywrightSkillInfo[];
  customSkills?: PlaywrightSkillInfo[];
  browsersRoot?: string;
  browsers?: PlaywrightBrowserInfo[];
  nodeVersion?: string;
  platform?: string;
  guidance?: PlaywrightGuidanceItem[];
  checkedAt?: string;
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export interface KeyValuePair {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
}

export type AuthType = 'none' | 'bearer' | 'basic' | 'apikey';

export interface ApiAuthConfig {
  type: AuthType;
  token?: string;
  username?: string;
  password?: string;
  keyName?: string;
  keyValue?: string;
  in?: 'header' | 'query';
}

export type BodyFormat =
  | 'none'
  | 'json'
  | 'raw'
  | 'form-data'
  | 'x-www-form-urlencoded'
  | 'graphql';

export type RawBodySubType = 'text' | 'json' | 'xml' | 'html' | 'javascript';

export type ApiExtractionSource = 'json_body' | 'header' | 'cookie' | 'status_code' | 'regex_body';

export interface ApiExtractionRule {
  id: string;
  variableName: string;
  source: ApiExtractionSource;
  path: string;
  isSecret: boolean;
  saveToVault?: boolean;
  enabled: boolean;
}

export type ApiStructuredAssertionType =
  | 'status_code'
  | 'json_field'
  | 'header'
  | 'response_time'
  | 'body_match';

export type ApiAssertionOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'exists'
  | 'not_empty'
  | 'gt'
  | 'lt'
  | 'matches';

export interface ApiStructuredAssertion {
  id: string;
  type: ApiStructuredAssertionType;
  target?: string;
  operator: ApiAssertionOperator;
  expected: string;
  enabled: boolean;
}

export interface ApiProject {
  id: string;
  name: string;
  description: string;
  baseUrl: string;
  environment: EnvironmentType;
  createdAt: string;
  updatedAt: string;
}

export interface ApiTest {
  id: string;
  projectId: string;
  collectionId?: string;
  name: string;
  method: HttpMethod;
  endpoint: string;
  params: KeyValuePair[];
  headers: KeyValuePair[];
  auth: ApiAuthConfig;
  bodyType: BodyFormat;
  rawSubType?: RawBodySubType;
  body: string;
  formData: KeyValuePair[];
  graphqlQuery?: string;
  graphqlVariables?: string;
  instructions: string;
  aiAgentId?: AiAgentId;
  assertions?: ApiStructuredAssertion[];
  extractions?: ApiExtractionRule[];
  timeoutMs?: number;
  followRedirects?: boolean;
  ignoreHttpsErrors?: boolean;
  lastStatus?: RunStatus;
  lastExecutedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiCollection {
  id: string;
  projectId?: string;
  name: string;
  description: string;
  testIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ApiEnvironmentVariable {
  id: string;
  key: string;
  value: string;
  sensitive: boolean;
  hasValue?: boolean;
  maskedPreview?: string;
}

export interface ApiEnvironment {
  id: string;
  name: string;
  baseUrl: string;
  variables: ApiEnvironmentVariable[];
  createdAt: string;
  updatedAt: string;
}

export interface ApiAssertionResult {
  id: string;
  type: 'status_code' | 'json_field' | 'header' | 'response_time' | 'body_match' | 'network';
  label: string;
  expected: string;
  actual: string;
  passed: boolean;
}

export interface ApiExtractedVariableResult {
  key: string;
  source: ApiExtractionSource;
  path: string;
  isSecret: boolean;
  maskedValue: string;
  savedToVault?: boolean;
  vaultPlaceholder?: string;
  found: boolean;
}

export interface ApiEngineInfo {
  engine: string;
  playwrightCoreVersion?: string | null;
  playwrightCorePath?: string | null;
  playwrightGlobalVersion?: string | null;
  playwrightGlobalPath?: string | null;
  cliVersion?: string | null;
  nodeVersion?: string;
  platform?: string;
}

export interface ApiExecutionStep {
  stepNumber: number;
  action: string;
  status: StepStatus;
  durationMs: number;
  detail?: string;
  error?: string;
  expected?: string;
  actual?: string;
  startedAt?: string;
  completedAt?: string;
  toolUsed?: string;
}

export interface ApiRun {
  id: string;
  testId: string;
  testName: string;
  projectId: string;
  projectName: string;
  environmentName?: string;
  status: RunStatus;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  aiAgentId?: AiAgentId;
  aiAgentName?: string;
  llmProvider?: string;
  llmModel?: string;
  bridgeCalls?: number;
  engineInfo?: ApiEngineInfo | null;
  steps?: ApiExecutionStep[];
  reportFiles?: WebRunReportFiles;
  request: {
    method: HttpMethod;
    url: string;
    headers: Record<string, string>;
    body: string;
  };
  response: {
    statusCode: number;
    statusText: string;
    durationMs: number;
    sizeBytes: number;
    headers: Record<string, string>;
    cookies?: Record<string, string>;
    body: string;
    isJson: boolean;
  };
  assertions: ApiAssertionResult[];
  extractedVariables?: ApiExtractedVariableResult[];
  governance?: GovernanceAuditSummary | null;
  reaSecurityAudit?: ReaSecurityAudit | null;
  logs: string[];
  error?: string | null;
}

export interface ApiChainStep {
  id: string;
  testId: string;
  enabled: boolean;
  customName?: string;
  overrideEndpoint?: string;
  delayMs?: number;
  extractions?: ApiExtractionRule[];
}

export interface ApiChain {
  id: string;
  projectId?: string;
  environmentId?: string;
  name: string;
  description: string;
  steps: ApiChainStep[];
  aiAgentId?: AiAgentId;
  stopOnFailure: boolean;
  instructions?: string;
  lastStatus?: RunStatus;
  lastExecutedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiChainRunStepResult {
  stepIndex: number;
  stepId: string;
  testId: string;
  testName: string;
  method: HttpMethod;
  url: string;
  status: RunStatus | 'Skipped';
  statusCode: number;
  statusText: string;
  durationMs: number;
  request: {
    method: HttpMethod;
    url: string;
    headers: Record<string, string>;
    body: string;
  };
  response: {
    statusCode: number;
    statusText: string;
    durationMs: number;
    sizeBytes: number;
    headers: Record<string, string>;
    body: string;
    isJson: boolean;
  };
  assertions: ApiAssertionResult[];
  extractedVariables: ApiExtractedVariableResult[];
  reaSecurityAudit?: ReaSecurityAudit | null;
  logs: string[];
  error?: string | null;
}

export interface ApiChainRun {
  id: string;
  chainId: string;
  chainName: string;
  projectId?: string;
  projectName?: string;
  environmentName?: string;
  status: RunStatus;
  startedAt: string;
  completedAt?: string;
  durationMs: number;
  aiAgentId?: AiAgentId;
  aiAgentName?: string;
  llmProvider?: string;
  llmModel?: string;
  engineInfo?: ApiEngineInfo | null;
  steps: ApiChainRunStepResult[];
  aiSummary?: string | null;
  governance?: GovernanceAuditSummary | null;
  reportFiles?: WebRunReportFiles;
  error?: string | null;
}

export interface ApiReaDiscoveredEndpoint {
  method: HttpMethod;
  url: string;
  path: string;
  summary?: string;
  source: 'REA Bundle' | 'REA Network' | 'OpenAPI Spec' | 'WebMCP';
  requiresAuth?: boolean;
  sampleBody?: string;
}

export interface ApiReaDiscoveryResult {
  ok: boolean;
  targetUrl: string;
  mode: 'web-rea' | 'openapi';
  reaConnected: boolean;
  toolsUsed: string[];
  evidenceIds: string[];
  endpoints: ApiReaDiscoveredEndpoint[];
  securityAudit?: ReaSecurityAudit | null;
  summary: string;
  error?: string | null;
}

export interface AppPreferences {
  compactDensity: boolean;
  autoSaveTests: boolean;
  defaultBrowser: BrowserType;
  defaultExecutionMode: ExecutionMode;
  defaultTimeoutMs: number;
  maxRetries?: number;
  selectedCliSkillId?: string;
  selectedAiAgentId?: AiAgentId;
}

export interface AppState {
  lastApproach: TestingApproach | null;
  webProjects: WebProject[];
  webTests: WebTest[];
  webTestCases?: SavedTestCase[];
  webTestCaseFolders?: TestCaseFolder[];
  webSuites?: WebTestSuite[];
  webRuns: WebRun[];
  webBatchRuns?: WebBatchRun[];
  mcpServers: McpServerConfig[];
  apiProjects: ApiProject[];
  apiTests: ApiTest[];
  apiCollections: ApiCollection[];
  apiEnvironments: ApiEnvironment[];
  apiRuns: ApiRun[];
  apiChains?: ApiChain[];
  apiChainRuns?: ApiChainRun[];
  activeApiEnvironmentId?: string;
  llmConfig: LlmConfig;
  governancePolicy?: GovernancePolicy;
  credentialVault?: GovernanceCredential[];
  preferences: AppPreferences;
}

export interface AppNotification {
  id: string;
  title: string;
  description?: string;
  variant: 'info' | 'success' | 'error' | 'warning';
  createdAt: string;
  read: boolean;
}

export type WorkspaceView =
  | 'dashboard'
  | 'projects'
  | 'project-detail'
  | 'tests'
  | 'test-cases'
  | 'test-suites'
  | 'test-builder'
  | 'api-chains'
  | 'test-runs'
  | 'execution'
  | 'playwright-mcp'
  | 'playwright-cli'
  | 'collections'
  | 'environments'
  | 'reports'
  | 'settings'
  | 'help';
