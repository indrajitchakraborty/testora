import React, { useState } from 'react';
import {
  Sparkles,
  Play,
  Save,
  Eraser,
  Cpu,
  Terminal,
  CheckCircle2,
  Settings2,
  RefreshCw,
  ChevronRight,
  Wrench,
  AlertTriangle,
  Plus,
  Trash2,
  ShieldCheck,
  Wand2,
  Radar,
  Eye,
} from 'lucide-react';
import {
  AiAgentId,
  AiAgentInfo,
  BatchExecutionMode,
  BrowserType,
  ExecutionMode,
  GovernanceCredential,
  GovernancePolicy,
  LlmConfig,
  McpServerConfig,
  PlaywrightCliStatus,
  ReaStatusInfo,
  WebAssertion,
  WebAssertionOperator,
  WebAssertionType,
  WebExecutionEngine,
  WebExecutionStrategy,
  WebProject,
  WebTest,
  WebsiteInspectionSummary,
  SavedTestCase,
  TestCaseFolder,
} from '../../types';
import { AiTestCaseGeneratorPanel } from './AiTestCaseGeneratorPanel';
import { ReaScanPhase, ReaWebsiteScanner } from './ReaWebsiteScanner';
import { AiAgentSelectorBar } from './AiAgentSelectorBar';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { Modal } from '../ui/Modal';
import { FormField, inputClass, selectClass, textareaClass } from '../ui/FormControls';
import { isLlmConfigured, LlmRequiredBanner } from '../shared/LlmRequiredModal';
import { GovernancePanel } from '../shared/GovernancePanel';
import { GovernancePromptBanner, protectMatchesInPrompt } from './GovernancePromptBanner';
import {
  DEFAULT_CLIENT_GOVERNANCE_POLICY,
  detectSensitiveDataInPrompt,
  governanceModeLabel,
} from '../../utils/governance';
import { uid } from '../../utils/helpers';

const ASSERTION_TYPE_OPTIONS: {
  value: WebAssertionType;
  label: string;
  needsTarget: boolean;
  needsAttribute?: boolean;
  needsOperator?: boolean;
  needsExpected: boolean;
  targetPlaceholder?: string;
  expectedPlaceholder?: string;
}[] = [
  { value: 'text_visible', label: 'Page Text Visible', needsTarget: false, needsExpected: true, expectedPlaceholder: 'e.g. Welcome back' },
  { value: 'text_not_visible', label: 'Page Text Not Visible', needsTarget: false, needsExpected: true, expectedPlaceholder: 'e.g. Error 500' },
  { value: 'element_visible', label: 'Element Visible', needsTarget: true, needsExpected: false, targetPlaceholder: 'CSS selector or visible label' },
  { value: 'element_not_visible', label: 'Element Hidden / Absent', needsTarget: true, needsExpected: false, targetPlaceholder: 'CSS selector or visible label' },
  { value: 'element_text', label: 'Element Text Matches', needsTarget: true, needsOperator: true, needsExpected: true, targetPlaceholder: 'e.g. h1 or .status-badge', expectedPlaceholder: 'Expected text' },
  { value: 'element_attribute', label: 'Element Attribute', needsTarget: true, needsAttribute: true, needsOperator: true, needsExpected: true, targetPlaceholder: 'e.g. input[name=email]', expectedPlaceholder: 'Expected attribute value' },
  { value: 'element_count', label: 'Element Count', needsTarget: true, needsOperator: true, needsExpected: true, targetPlaceholder: 'e.g. table tbody tr', expectedPlaceholder: 'e.g. 3' },
  { value: 'url_contains', label: 'URL Contains', needsTarget: false, needsExpected: true, expectedPlaceholder: 'e.g. /dashboard' },
  { value: 'url_equals', label: 'URL Equals', needsTarget: false, needsExpected: true, expectedPlaceholder: 'https://example.com/home' },
  { value: 'title_contains', label: 'Title Contains', needsTarget: false, needsExpected: true, expectedPlaceholder: 'e.g. Dashboard' },
  { value: 'title_equals', label: 'Title Equals', needsTarget: false, needsExpected: true, expectedPlaceholder: 'Exact page title' },
  { value: 'no_console_errors', label: 'No Console / Page Errors', needsTarget: false, needsExpected: false },
  { value: 'custom_eval', label: 'Custom JS Expression', needsTarget: true, needsOperator: true, needsExpected: true, targetPlaceholder: 'document.querySelectorAll("li").length', expectedPlaceholder: 'true or expected string' },
];

function extractAssertionsFromInstructions(raw: string): WebAssertion[] {
  const lines = (raw || '')
    .split(/\r?\n+|;+/)
    .map((s) => s.replace(/^\d+[.)]\s*/, '').trim())
    .filter(Boolean);
  const extracted: WebAssertion[] = [];
  for (const line of lines) {
    if (!/^(verify|assert|check|expect|confirm|ensure)\b/i.test(line)) continue;
    const lower = line.toLowerCase();
    const quoted = [...line.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
    if (/\bno\s+(?:browser\s+)?(?:console|page|js)\s+errors?\b/i.test(lower)) {
      extracted.push({ id: uid('was'), type: 'no_console_errors', label: line, expected: '0 errors', enabled: true });
      continue;
    }
    const negate = /\b(not\s+(?:visible|displayed|present|shown)|does\s+not\s+(?:contain|include)|absent|hidden)\b/i.test(lower);
    const val = quoted[0] || line.replace(/^(verify|assert|check|expect|confirm|ensure)\s+(?:that\s+)?(?:the\s+)?/i, '').trim();
    if (!val) continue;
    if (/\burl\b/i.test(lower)) {
      extracted.push({ id: uid('was'), type: 'url_contains', label: line, expected: val, enabled: true });
    } else if (/\btitle\b/i.test(lower)) {
      extracted.push({ id: uid('was'), type: 'title_contains', label: line, expected: val, enabled: true });
    } else {
      extracted.push({
        id: uid('was'),
        type: negate ? 'text_not_visible' : 'text_visible',
        label: line,
        expected: val,
        enabled: true,
      });
    }
  }
  return extracted;
}

const WEB_EXAMPLE_PROMPTS = [
  'Open the website, navigate to the login page, enter the username and password, click Login, and verify that the dashboard is displayed.',
  'Open the homepage, click the Search input, type "Playwright", submit the form, and verify search results appear.',
  'Navigate to the pricing page, toggle annual billing, and verify plan pricing updates without console errors.',
];

interface WebTestBuilderProps {
  projects: WebProject[];
  selectedProject: WebProject | null;
  test: WebTest | null;
  defaultBrowser: BrowserType;
  defaultMode: ExecutionMode;
  defaultTimeoutMs: number;
  defaultMaxRetries: number;
  selectedCliSkillId: string;
  selectedAiAgentId: AiAgentId;
  aiAgents: AiAgentInfo[];
  agentsLoading?: boolean;
  mcpServers: McpServerConfig[];
  cliStatus: PlaywrightCliStatus | null;
  reaStatus?: ReaStatusInfo | null;
  llmConfig: LlmConfig;
  governancePolicy?: GovernancePolicy;
  credentialVault?: GovernanceCredential[];
  onUpdateGovernancePolicy?: (next: GovernancePolicy) => void;
  onSaveVaultEntry?: (entry: {
    name: string;
    category: GovernanceCredential['category'];
    value: string;
    description?: string;
  }) => Promise<GovernanceCredential | null>;
  onDeleteVaultEntry?: (id: string) => Promise<void>;
  onSyncCredentialVault?: (nextVault: GovernanceCredential[]) => void;
  onProtectPromptSecrets?: (
    text: string,
    url: string
  ) => Promise<{ protectedText: string; protectedUrl: string; protectedCount: number }>;
  initialBuilderMode?: 'direct' | 'generate';
  folders?: TestCaseFolder[];
  onSaveFolder?: (draft: { id?: string; name: string; parentId?: string | null }) => TestCaseFolder;
  onConfigureLlm: () => void;
  onSaveTest: (draft: Omit<WebTest, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => WebTest;
  onSaveTestCases?: (
    drafts: Array<Omit<SavedTestCase, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }>
  ) => SavedTestCase[];
  onOpenTestCases?: () => void;
  onRunTest: (test: WebTest) => void | Promise<void>;
  onRunBatchTests?: (
    tests: WebTest[],
    mode: BatchExecutionMode,
    concurrency: number,
    suiteName?: string,
    suiteOptions?: {
      browsers?: BrowserType[];
      browserMode?: ExecutionMode;
    }
  ) => void | Promise<void>;
  onRefreshRea?: () => Promise<void>;
  onConfigureMcp: () => void;
  onTestMcpConnection: (server: McpServerConfig) => Promise<void>;
  onConfigureCli: () => void;
  onVerifyCli: () => Promise<void>;
  onRefreshAgents: () => Promise<void>;
  onSelectAiAgent: (agentId: AiAgentId) => void;
  onTestAgent: (agentId: AiAgentId) => Promise<void>;
  onEnhancePrompt: (
    prompt: string,
    url: string,
    agentId: AiAgentId,
    context: {
      engine: WebExecutionEngine;
      mcpServerId?: string;
      cliSkillId?: string;
      browser: BrowserType;
      executionMode: ExecutionMode;
    }
  ) => Promise<string>;
  onOpenProject: (projectId: string) => void;
}

export const WebTestBuilder: React.FC<WebTestBuilderProps> = ({
  projects,
  selectedProject,
  test,
  defaultBrowser,
  defaultMode,
  defaultTimeoutMs,
  defaultMaxRetries,
  selectedCliSkillId,
  selectedAiAgentId,
  aiAgents,
  agentsLoading = false,
  mcpServers,
  cliStatus,
  reaStatus = null,
  llmConfig,
  governancePolicy = DEFAULT_CLIENT_GOVERNANCE_POLICY,
  credentialVault = [],
  onUpdateGovernancePolicy,
  onSaveVaultEntry,
  onDeleteVaultEntry,
  onSyncCredentialVault,
  onProtectPromptSecrets,
  initialBuilderMode = 'direct',
  folders = [],
  onSaveFolder,
  onConfigureLlm,
  onSaveTest,
  onSaveTestCases,
  onOpenTestCases,
  onRunTest,
  onRunBatchTests,
  onRefreshRea,
  onConfigureMcp,
  onTestMcpConnection,
  onConfigureCli,
  onVerifyCli,
  onRefreshAgents,
  onSelectAiAgent,
  onTestAgent,
  onEnhancePrompt,
  onOpenProject,
}) => {
  const initialProject =
    projects.find((p) => p.id === (test?.projectId || selectedProject?.id)) || projects[0] || null;

  const [projectId, setProjectId] = useState(initialProject?.id || '');
  const [name, setName] = useState(test?.name || 'Untitled Web Test');
  const [websiteUrl, setWebsiteUrl] = useState(
    test?.websiteUrl || initialProject?.baseUrl || 'https://example.com'
  );
  const [browser, setBrowser] = useState<BrowserType>(test?.browser || defaultBrowser);
  const [selectedBrowsers, setSelectedBrowsers] = useState<BrowserType[]>(
    test?.browsers?.length ? test.browsers : [test?.browser || defaultBrowser]
  );
  const [executionStrategy, setExecutionStrategy] = useState<WebExecutionStrategy>(
    test?.executionStrategy || 'Individual'
  );
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(
    test?.executionMode || defaultMode
  );
  const [engine, setEngine] = useState<WebExecutionEngine>(test?.engine || 'playwright-cli');
  const [aiAgentId, setAiAgentId] = useState<AiAgentId>(
    test?.aiAgentId || selectedAiAgentId || 'builtin-llm'
  );
  const [mcpServerId, setMcpServerId] = useState<string>(
    test?.mcpServerId || mcpServers[0]?.id || ''
  );
  const [cliSkillId, setCliSkillId] = useState<string>(
    test?.cliSkillId || selectedCliSkillId || ''
  );
  const [timeoutMs, setTimeoutMs] = useState<number>(test?.timeoutMs || defaultTimeoutMs || 15000);
  const [maxRetries, setMaxRetries] = useState<number>(test?.maxRetries ?? defaultMaxRetries ?? 2);
  const [instructions, setInstructions] = useState(test?.instructions || '');
  const [assertions, setAssertions] = useState<WebAssertion[]>(test?.assertions || []);
  const [enhancing, setEnhancing] = useState(false);
  const [verifyingCli, setVerifyingCli] = useState(false);
  const [testingMcp, setTestingMcp] = useState(false);
  const [showMcpTools, setShowMcpTools] = useState(false);
  const [startingRun, setStartingRun] = useState(false);
  const [builderMode, setBuilderMode] = useState<'direct' | 'generate'>(initialBuilderMode);
  const [refreshingRea, setRefreshingRea] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);
  const [governanceError, setGovernanceError] = useState<string | null>(null);
  const [governanceModalOpen, setGovernanceModalOpen] = useState(false);
  const [protectingSecrets, setProtectingSecrets] = useState(false);
  const [directScanPhase, setDirectScanPhase] = useState<ReaScanPhase>('idle');
  const [directScanElapsedMs, setDirectScanElapsedMs] = useState(0);
  const [directInspection, setDirectInspection] = useState<WebsiteInspectionSummary | null>(null);
  const [directScanError, setDirectScanError] = useState<string | null>(null);

  const directSecretScan = detectSensitiveDataInPrompt(instructions, governancePolicy);
  const isLocalOnlyPolicy = governancePolicy.mode === 'local-only';

  React.useEffect(() => {
    if (directScanPhase !== 'scanning') return;
    const started = performance.now();
    const timer = window.setInterval(() => {
      setDirectScanElapsedMs(Math.round(performance.now() - started));
    }, 100);
    return () => window.clearInterval(timer);
  }, [directScanPhase]);

  const handleDirectReaScan = async () => {
    if (!websiteUrl.trim() || directScanPhase === 'scanning') return;
    const started = performance.now();
    setDirectScanPhase('scanning');
    setDirectScanElapsedMs(0);
    setDirectScanError(null);
    setGovernanceError(null);
    try {
      const res = await fetch('/api/web-tests/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: websiteUrl.trim(), includeRea: true }),
      });
      const data = (await res.json().catch(() => ({}))) as WebsiteInspectionSummary & { error?: string };
      setDirectScanElapsedMs(Math.round(performance.now() - started));
      if (data && typeof data === 'object' && 'finalUrl' in data) {
        setDirectInspection(data);
      }
      if (!res.ok || !data?.reachable) {
        setDirectScanPhase('error');
        setDirectScanError(data?.error || `REA could not reach "${websiteUrl.trim()}".`);
        return;
      }
      setDirectScanPhase('done');
      if (onRefreshRea) await onRefreshRea().catch(() => {});
    } catch (err) {
      setDirectScanElapsedMs(Math.round(performance.now() - started));
      setDirectScanPhase('error');
      setDirectScanError(err instanceof Error ? err.message : 'REA website inspection failed.');
    }
  };

  const activeProject = projects.find((p) => p.id === projectId) || initialProject;
  const selectedMcp = mcpServers.find((s) => s.id === mcpServerId) || mcpServers[0];
  const installedSkills = cliStatus?.installedSkills || [];
  const customSkills = cliStatus?.customSkills || [];
  const allSkills = [...installedSkills, ...customSkills];
  const resolvedSkill =
    allSkills.find((s) => s.id === (cliSkillId || selectedCliSkillId)) ||
    installedSkills[0] ||
    customSkills[0] ||
    null;

  const missingSelectedBrowsers = (
    executionStrategy === 'Parallel' ? selectedBrowsers : [browser]
  ).filter((selectedBrowser) =>
    cliStatus?.browsers?.some((info) => info.name === selectedBrowser && !info.installed)
  );

  const protectDirectPromptBeforePersist = async (): Promise<{
    nextInstructions: string;
    nextUrl: string;
  } | null> => {
    setGovernanceError(null);
    if (governancePolicy.mode === 'block-sensitive' && directSecretScan.hasSensitiveData) {
      setGovernanceError(
        `Data Governance Policy ("Block Prompts Containing Raw Secrets") blocked saving or running raw sensitive data (${directSecretScan.categories.join(', ')}). Click "Move to Encrypted Vault" or remove raw credentials.`
      );
      return null;
    }
    if (
      governancePolicy.blockOnHighRiskExposure &&
      !isLocalOnlyPolicy &&
      directInspection?.securityAudit?.riskLevel === 'high'
    ) {
      setGovernanceError(
        'Data Governance Policy ("Block on High-Risk Security Exposure") blocked running external AI on this site because REA detected high-risk security findings. Switch to Local-Only mode or remediate the findings.'
      );
      return null;
    }
    let nextInstructions = instructions;
    let nextUrl = websiteUrl.trim() || 'https://example.com';
    if (
      governancePolicy.redactPersistentStorage &&
      directSecretScan.hasSensitiveData &&
      onProtectPromptSecrets
    ) {
      const res = await onProtectPromptSecrets(nextInstructions, nextUrl);
      if (res.protectedCount > 0) {
        nextInstructions = res.protectedText;
        nextUrl = res.protectedUrl;
        setInstructions(nextInstructions);
        setWebsiteUrl(nextUrl);
      }
    }
    return { nextInstructions, nextUrl };
  };

  const handleSave = async (): Promise<WebTest | null> => {
    if (!projectId && projects.length === 0) return null;
    const protectedPayload = await protectDirectPromptBeforePersist();
    if (!protectedPayload) return null;

    const effectiveBrowsers =
      executionStrategy === 'Parallel'
        ? selectedBrowsers.length > 0
          ? selectedBrowsers
          : [browser]
        : [browser];
    const primaryBrowser =
      executionStrategy === 'Parallel' ? effectiveBrowsers[0] : browser;
    const saved = onSaveTest({
      id: test?.id,
      projectId: projectId || projects[0].id,
      name: name.trim() || 'Untitled Web Test',
      websiteUrl: protectedPayload.nextUrl,
      browser: primaryBrowser,
      browsers: effectiveBrowsers,
      executionStrategy,
      executionMode,
      engine,
      aiAgentId,
      mcpServerId: engine === 'playwright-mcp' ? selectedMcp?.id : undefined,
      cliSkillId: engine === 'playwright-cli' ? cliSkillId || undefined : undefined,
      cliSkillName: engine === 'playwright-cli' ? resolvedSkill?.displayName : undefined,
      timeoutMs,
      maxRetries,
      instructions: protectedPayload.nextInstructions,
      assertions,
      lastStatus: test?.lastStatus,
      lastExecutedAt: test?.lastExecutedAt,
    });
    return saved;
  };

  const handleRun = async () => {
    if (startingRun || (executionStrategy === 'Parallel' && selectedBrowsers.length === 0)) return;
    const protectedPayload = await protectDirectPromptBeforePersist();
    if (!protectedPayload) return;

    if (protectedPayload.nextInstructions.trim() && !isLocalOnlyPolicy && !isLlmConfigured(llmConfig)) {
      setLlmError(
        'LLM is not configured in Settings. Your prompt cannot run until you configure an AI provider, API key (if required), and model.'
      );
      const effectiveBrowsers =
        executionStrategy === 'Parallel'
          ? selectedBrowsers.length > 0
            ? selectedBrowsers
            : [browser]
          : [browser];
      const primaryBrowser = executionStrategy === 'Parallel' ? effectiveBrowsers[0] : browser;
      await onRunTest({
        id: test?.id || uid('wtest_pending'),
        projectId: projectId || projects[0]?.id || '',
        name: name.trim() || 'Untitled Web Test',
        websiteUrl: protectedPayload.nextUrl,
        browser: primaryBrowser,
        browsers: effectiveBrowsers,
        executionStrategy,
        executionMode,
        engine,
        aiAgentId,
        mcpServerId: engine === 'playwright-mcp' ? selectedMcp?.id : undefined,
        cliSkillId: engine === 'playwright-cli' ? cliSkillId || undefined : undefined,
        cliSkillName: engine === 'playwright-cli' ? resolvedSkill?.displayName : undefined,
        timeoutMs,
        maxRetries,
        instructions: protectedPayload.nextInstructions,
        assertions,
        createdAt: test?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return;
    }
    setLlmError(null);
    const saved = await handleSave();
    if (saved) {
      setStartingRun(true);
      try {
        await onRunTest(saved);
      } finally {
        setStartingRun(false);
      }
    }
  };

  const handleEnhance = async () => {
    if (!instructions.trim()) return;
    if (governancePolicy.mode === 'block-sensitive' && directSecretScan.hasSensitiveData) {
      setGovernanceError(
        `Data Governance Policy ("Block Prompts Containing Raw Secrets") blocked sending raw credentials (${directSecretScan.categories.join(', ')}) to AI. Move them to the Encrypted Vault first.`
      );
      return;
    }
    if (!isLocalOnlyPolicy && !isLlmConfigured(llmConfig)) {
      setLlmError(
        'LLM is not configured in Settings. Configure an AI provider and model to enhance your prompt with AI.'
      );
      await onEnhancePrompt(instructions, websiteUrl, aiAgentId, {
        engine,
        mcpServerId: engine === 'playwright-mcp' ? selectedMcp?.id : undefined,
        cliSkillId: engine === 'playwright-cli' ? cliSkillId || undefined : undefined,
        browser,
        executionMode,
      });
      return;
    }
    setLlmError(null);
    setGovernanceError(null);
    setEnhancing(true);
    try {
      const next = await onEnhancePrompt(instructions, websiteUrl, aiAgentId, {
        engine,
        mcpServerId: engine === 'playwright-mcp' ? selectedMcp?.id : undefined,
        cliSkillId: engine === 'playwright-cli' ? cliSkillId || undefined : undefined,
        browser,
        executionMode,
      });
      setInstructions(next);
    } finally {
      setEnhancing(false);
    }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E5E7EB]">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
            <button
              type="button"
              onClick={() => activeProject && onOpenProject(activeProject.id)}
              className="hover:text-[#111827] cursor-pointer"
            >
              {activeProject ? activeProject.name : 'Web Tests'}
            </button>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="text-[#111827] font-medium truncate">{name || 'New Web Test'}</span>
          </div>
          <h1 className="text-lg font-semibold text-[#111827] mt-1">Web AI Test Builder</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              if (!onRefreshRea) return;
              setRefreshingRea(true);
              try {
                await onRefreshRea();
              } finally {
                setRefreshingRea(false);
              }
            }}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-medium border transition-colors cursor-pointer ${
              reaStatus?.connected
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
            }`}
            title={
              reaStatus?.connected
                ? `REA ${reaStatus.version || ''} connected (${reaStatus.totalTools} MCP tools) — Click to refresh`
                : reaStatus?.error || 'REA disconnected — Click to re-check'
            }
          >
            <Cpu className={`h-3.5 w-3.5 ${refreshingRea ? 'animate-spin' : ''}`} />
            <span>
              {reaStatus?.connected
                ? `REA ${reaStatus.version || 'Connected'} (${reaStatus.totalTools} tools)`
                : reaStatus === null
                  ? 'Checking REA...'
                  : 'REA Unavailable'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setGovernanceModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-medium bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] hover:bg-[#DCFCE7] transition-colors cursor-pointer"
            title="Configure AI Data Security Governance & Encrypted Credential Vault"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{governanceModeLabel(governancePolicy.mode)}</span>
          </button>
          <button
            type="button"
            onClick={onConfigureLlm}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-xs font-medium bg-[#F8FAFC] border border-[#E5E7EB] text-[#64748B] hover:text-[#111827] hover:border-[#635BFF]/40 transition-colors cursor-pointer"
            title="Configure LLM Provider"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#635BFF]" />
            <span>{llmConfig.model ? `LLM: ${llmConfig.model}` : 'Configure LLM'}</span>
          </button>
          <Button variant="secondary" onClick={() => void handleSave()} disabled={projects.length === 0}>
            <Save className="h-4 w-4" />
            Save Test
          </Button>
          <Button
            onClick={() => void handleRun()}
            disabled={
              startingRun ||
              projects.length === 0 ||
              !websiteUrl.trim() ||
              (executionStrategy === 'Parallel' && selectedBrowsers.length === 0)
            }
          >
            <Play className="h-4 w-4" />
            {startingRun ? 'Starting...' : 'Run Test'}
          </Button>
        </div>
      </div>

      {/* Compact Test Configuration */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <FormField label="Test Name" required>
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Login Flow"
            />
          </FormField>

          <FormField label="Website URL" required>
            <input
              type="url"
              className={inputClass}
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://app.example.com"
            />
          </FormField>

          <FormField label="Project">
            <select
              className={selectClass}
              value={projectId}
              onChange={(e) => {
                const nextProj = projects.find((p) => p.id === e.target.value);
                setProjectId(e.target.value);
                if (nextProj && !test) setWebsiteUrl(nextProj.baseUrl);
              }}
            >
              {projects.length === 0 ? (
                <option value="">Create a project first</option>
              ) : (
                projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))
              )}
            </select>
          </FormField>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-[#E5E7EB]">
          {/* Execution Mode: Individual vs Parallel */}
          <div className="md:col-span-4 space-y-1.5">
            <span className="block text-xs font-medium text-[#111827]">Execution Mode</span>
            <div
              className="grid grid-cols-2 gap-1 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[9px] p-0.5 h-9"
              role="group"
              aria-label="Execution Mode"
            >
              {(['Individual', 'Parallel'] as const).map((strategy) => (
                <button
                  key={strategy}
                  type="button"
                  onClick={() => {
                    setExecutionStrategy(strategy);
                    if (strategy === 'Parallel' && selectedBrowsers.length === 0) {
                      setSelectedBrowsers([browser]);
                    }
                  }}
                  className={`rounded-[7px] text-xs font-medium transition-all duration-150 cursor-pointer ${
                    executionStrategy === strategy
                      ? 'bg-white text-[#635BFF] shadow-2xs border border-[#E5E7EB]'
                      : 'text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {strategy}
                </button>
              ))}
            </div>
          </div>

          {/* Browser Selection */}
          <div className="md:col-span-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#111827]">
                {executionStrategy === 'Parallel'
                  ? `Browsers (${selectedBrowsers.length}/3)`
                  : 'Browser'}
              </span>
              {executionStrategy === 'Parallel' && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedBrowsers(
                      selectedBrowsers.length === 3 ? [browser] : ['Chromium', 'Firefox', 'WebKit']
                    )
                  }
                  className="text-[11px] font-medium text-[#635BFF] hover:underline cursor-pointer"
                >
                  {selectedBrowsers.length === 3 ? 'Reset' : 'Select all'}
                </button>
              )}
            </div>
            {executionStrategy === 'Individual' ? (
              <div
                className="grid grid-cols-3 gap-1 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[9px] p-0.5 h-9"
                role="group"
                aria-label="Browser Selection"
              >
                {(['Chromium', 'Firefox', 'WebKit'] as const).map((browserOption) => (
                  <button
                    key={browserOption}
                    type="button"
                    onClick={() => setBrowser(browserOption)}
                    className={`rounded-[7px] text-xs font-medium transition-all duration-150 cursor-pointer ${
                      browser === browserOption
                        ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
                        : 'text-[#64748B] hover:text-[#111827]'
                    }`}
                  >
                    {browserOption}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex h-9 items-center justify-between gap-2 rounded-[9px] border border-[#E5E7EB] bg-white px-2.5">
                {(['Chromium', 'Firefox', 'WebKit'] as const).map((browserOption) => {
                  const checked = selectedBrowsers.includes(browserOption);
                  return (
                    <label
                      key={browserOption}
                      className={`inline-flex items-center gap-1.5 text-xs cursor-pointer select-none ${
                        checked ? 'text-[#111827] font-medium' : 'text-[#64748B]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedBrowsers((current) =>
                            e.target.checked
                              ? [...current, browserOption]
                              : current.filter((value) => value !== browserOption)
                          );
                        }}
                        className="accent-[#635BFF] cursor-pointer"
                      />
                      {browserOption}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Headed vs Headless Mode */}
          <div className="md:col-span-4 space-y-1.5">
            <span className="block text-xs font-medium text-[#111827]">Browser Display Mode</span>
            <div
              className="grid grid-cols-2 gap-1 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[9px] p-0.5 h-9"
              role="group"
              aria-label="Browser Mode"
            >
              {(
                [
                  ['Headed', 'Headed · Live'],
                  ['Headless', 'Headless · Silent'],
                ] as const
              ).map(([modeVal, modeLabel]) => (
                <button
                  key={modeVal}
                  type="button"
                  onClick={() => setExecutionMode(modeVal)}
                  className={`rounded-[7px] text-xs font-medium transition-all duration-150 cursor-pointer ${
                    executionMode === modeVal
                      ? 'bg-white text-[#635BFF] shadow-2xs border border-[#E5E7EB]'
                      : 'text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {modeLabel}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-[#E5E7EB]">
          <FormField label="Step Timeout (ms)">
            <input
              type="number"
              min={3000}
              max={120000}
              step={1000}
              className={inputClass}
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(Math.max(3000, Number(e.target.value) || 15000))}
            />
          </FormField>
          <FormField label="Max Retries (0–3)">
            <input
              type="number"
              min={0}
              max={3}
              step={1}
              className={inputClass}
              value={maxRetries}
              onChange={(e) => setMaxRetries(Math.max(0, Math.min(3, Number(e.target.value) || 0)))}
            />
          </FormField>
          {executionStrategy === 'Parallel' && selectedBrowsers.length === 0 && (
            <div className="sm:col-span-3 flex items-center gap-2 px-3 py-2 rounded-[8px] bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>Select at least one browser to run in Parallel mode.</span>
            </div>
          )}
          {missingSelectedBrowsers.length > 0 && engine === 'playwright-cli' && (
            <div className="sm:col-span-3 flex items-center gap-2 px-3 py-2 rounded-[8px] bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-xs text-[#92400E]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#F59E0B]" />
              <span>
                {missingSelectedBrowsers.join(', ')} browser binaries were not detected locally. Install them with{' '}
                {missingSelectedBrowsers.map((missingBrowser) => (
                  <code key={missingBrowser} className="ml-1 font-mono font-semibold">
                    npx playwright install {missingBrowser.toLowerCase()}
                  </code>
                ))}
                .
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Workflow Mode Switcher: Direct Automation vs AI Test Case Generation */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-[10px] bg-[#F1F5F9] border border-[#E5E7EB]">
        <button
          type="button"
          onClick={() => setBuilderMode('direct')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-medium transition-colors cursor-pointer ${
            builderMode === 'direct'
              ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
              : 'text-[#64748B] hover:text-[#111827]'
          }`}
        >
          <Play className="h-3.5 w-3.5 text-[#635BFF]" />
          Direct AI Automation (Prompt -&gt; Run)
        </button>
        <button
          type="button"
          onClick={() => setBuilderMode('generate')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-xs font-medium transition-colors cursor-pointer ${
            builderMode === 'generate'
              ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
              : 'text-[#64748B] hover:text-[#111827]'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 text-[#635BFF]" />
          AI Test Case Generator (REA + Inspect -&gt; Approve)
        </button>
      </div>

      {builderMode === 'generate' ? (
        <AiTestCaseGeneratorPanel
          projectId={projectId}
          websiteUrl={websiteUrl}
          browser={browser}
          selectedBrowsers={selectedBrowsers}
          executionStrategy={executionStrategy}
          executionMode={executionMode}
          engine={engine}
          aiAgentId={aiAgentId}
          aiAgents={aiAgents}
          agentsLoading={agentsLoading}
          mcpServerId={selectedMcp?.id}
          cliSkillId={cliSkillId}
          timeoutMs={timeoutMs}
          maxRetries={maxRetries}
          llmConfig={llmConfig}
          reaStatus={reaStatus}
          governancePolicy={governancePolicy}
          credentialVault={credentialVault}
          onSaveVaultEntry={onSaveVaultEntry}
          onSyncCredentialVault={onSyncCredentialVault}
          onOpenGovernanceSettings={() => setGovernanceModalOpen(true)}
          folders={folders}
          onSaveFolder={onSaveFolder}
          onConfigureLlm={onConfigureLlm}
          onRefreshRea={onRefreshRea || (async () => {})}
          onSelectAiAgent={(next) => {
            setAiAgentId(next);
            onSelectAiAgent(next);
          }}
          onRefreshAgents={onRefreshAgents}
          onTestAgent={onTestAgent}
          onEnhancePrompt={(rawPrompt, targetUrl, chosenAgentId) =>
            onEnhancePrompt(rawPrompt, targetUrl, chosenAgentId, {
              engine,
              mcpServerId: engine === 'playwright-mcp' ? selectedMcp?.id : undefined,
              cliSkillId: engine === 'playwright-cli' ? cliSkillId || undefined : undefined,
              browser,
              executionMode,
            })
          }
          onSaveTest={onSaveTest}
          onSaveTestCases={onSaveTestCases}
          onOpenTestCases={onOpenTestCases}
          onRunTest={onRunTest}
          onRunBatchTests={onRunBatchTests}
        />
      ) : (
        <>
          {/* Primary Focus: AI Instruction Editor */}
          <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 shadow-2xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[#111827]">
              Describe what you want to test
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Select the AI agent responsible for processing your natural-language input.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleDirectReaScan()}
              loading={directScanPhase === 'scanning'}
              disabled={!websiteUrl.trim()}
              title="Run REA CDP + Playwright inspection and Passive Security Audit on the target URL before running"
            >
              <Radar className="h-3.5 w-3.5 text-[#635BFF]" />
              REA Scan &amp; Audit
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleEnhance()}
              loading={enhancing}
              disabled={!instructions.trim()}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#635BFF]" />
              AI Enhance Prompt
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setInstructions('');
                setLlmError(null);
                setGovernanceError(null);
              }}
              disabled={!instructions}
            >
              <Eraser className="h-3.5 w-3.5" />
              Clear Prompt
            </Button>
          </div>
        </div>

        {/* AI Agent Selector Bar */}
        <AiAgentSelectorBar
          aiAgentId={aiAgentId}
          aiAgents={aiAgents}
          agentsLoading={agentsLoading}
          llmConfig={llmConfig}
          onSelectAiAgent={(next) => {
            setAiAgentId(next);
            onSelectAiAgent(next);
          }}
          onRefreshAgents={onRefreshAgents}
          onTestAgent={onTestAgent}
        />

        {!isLocalOnlyPolicy && !isLlmConfigured(llmConfig) && (llmError || instructions.trim().length > 0) && (
          <LlmRequiredBanner
            isError={Boolean(llmError)}
            message={
              llmError ||
              'LLM is not configured in Settings. Configure an AI provider and model before running this prompt with your AI agent.'
            }
            onConfigureLlm={onConfigureLlm}
            onDismiss={llmError ? () => setLlmError(null) : undefined}
          />
        )}

        <textarea
          className={`${textareaClass} min-h-[200px] text-[14px] leading-relaxed`}
          value={instructions}
          onChange={(e) => {
            setInstructions(e.target.value);
            if (llmError) setLlmError(null);
            if (governanceError) setGovernanceError(null);
          }}
          placeholder="Example: Open the website, navigate to the login page, enter the username and password, click Login, and verify that the dashboard is displayed."
        />

        {governanceError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>{governanceError}</span>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setGovernanceModalOpen(true)}>
              <ShieldCheck className="h-3.5 w-3.5" />
              Policy &amp; Vault
            </Button>
          </div>
        )}

        <GovernancePromptBanner
          policy={governancePolicy}
          matches={directSecretScan.matches}
          categories={directSecretScan.categories}
          protecting={protectingSecrets}
          vaultCount={credentialVault.length}
          onOpenGovernanceSettings={() => setGovernanceModalOpen(true)}
          onProtectInVault={
            onSaveVaultEntry
              ? async () => {
                  setProtectingSecrets(true);
                  try {
                    const nextText = await protectMatchesInPrompt(
                      instructions,
                      directSecretScan.matches,
                      onSaveVaultEntry
                    );
                    setInstructions(nextText);
                  } finally {
                    setProtectingSecrets(false);
                  }
                }
              : undefined
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[#64748B] mr-1">Example prompts:</span>
            {WEB_EXAMPLE_PROMPTS.map((example, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setInstructions(example)}
                className="px-2.5 py-1 rounded-[8px] text-[11px] font-medium bg-[#F8FAFC] border border-[#E5E7EB] text-[#64748B] hover:text-[#111827] hover:border-[#635BFF]/40 transition-colors cursor-pointer"
              >
                Example {idx + 1}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => void handleSave()} disabled={projects.length === 0}>
              Save Test
            </Button>
            <Button
              size="sm"
              onClick={() => void handleRun()}
              disabled={
                startingRun ||
                projects.length === 0 ||
                !websiteUrl.trim() ||
                (executionStrategy === 'Parallel' && selectedBrowsers.length === 0)
              }
            >
              <Play className="h-3.5 w-3.5" />
              Run Test
            </Button>
          </div>
        </div>
      </div>

      {/* Live REA Scan & Passive Security Audit in Direct AI Automation Mode */}
      {directScanPhase !== 'idle' && (
        <div className="space-y-3">
          <ReaWebsiteScanner
            url={websiteUrl.trim() || 'https://'}
            phase={directScanPhase}
            elapsedMs={directScanElapsedMs}
            reaStatus={reaStatus}
            inspection={directInspection}
            errorMsg={directScanError}
          />
          {directInspection?.dom && (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Eye className="h-4 w-4 text-[#635BFF]" />
                  <span className="font-semibold text-[#111827]">
                    REA Grounded Controls &amp; Passive Security Audit
                  </span>
                  <StatusBadge status={directInspection.reachable ? 'Passed' : 'Failed'} />
                </div>
                {directInspection.reaAnalysis && (
                  <span className="text-[11px] font-mono text-[#64748B]">
                    REA CDP: {directInspection.reaAnalysis.connected ? directInspection.reaAnalysis.toolsUsed.join(', ') : 'Offline'}
                  </span>
                )}
              </div>
              <p className="text-[#475569]">
                Observed: <strong>{directInspection.dom.inputs.length}</strong> input(s) ·{' '}
                <strong>{directInspection.dom.buttons.length}</strong> button(s) ·{' '}
                <strong>{directInspection.dom.links.length}</strong> link(s)
                {directInspection.reaAnalysis?.pageInspection?.accessibilityNodeCount != null
                  ? ` · ${directInspection.reaAnalysis.pageInspection.accessibilityNodeCount} a11y nodes`
                  : ''}
              </p>
              {directInspection.securityAudit && directInspection.securityAudit.findings.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                  {directInspection.securityAudit.findings.map((f) => (
                    <div
                      key={f.id}
                      className="rounded-[8px] border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-2 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#111827]">{f.title}</span>
                        <span className="text-[10px] font-mono uppercase text-[#64748B]">
                          {f.source} · {f.severity}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#475569]">{f.detail}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Dedicated Assertions Builder */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 shadow-2xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#635BFF]" />
              <h2 className="text-[15px] font-semibold text-[#111827]">
                Test Assertions (Expected vs Actual)
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F1F5F9] text-[#475569]">
                {assertions.filter((a) => a.enabled).length} active
              </span>
            </div>
            <p className="text-xs text-[#64748B] mt-0.5">
              Define exact assertions to verify after your steps run. Reports compare Expected vs Actual for every check.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {instructions.trim() && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const found = extractAssertionsFromInstructions(instructions);
                  if (found.length > 0) {
                    setAssertions((prev) => [...prev, ...found]);
                  }
                }}
                title="Extract verify/assert lines from the prompt into structured assertions"
              >
                <Wand2 className="h-3.5 w-3.5 text-[#635BFF]" />
                Extract from Prompt
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setAssertions((prev) => [
                  ...prev,
                  {
                    id: uid('was'),
                    type: 'text_visible',
                    expected: '',
                    enabled: true,
                  },
                ])
              }
            >
              <Plus className="h-3.5 w-3.5" />
              Add Assertion
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#64748B] mr-1">Quick add:</span>
          {(
            [
              ['text_visible', '+ Text Visible', { expected: '' }],
              ['element_text', '+ Element Text', { target: 'h1', operator: 'contains', expected: '' }],
              ['url_contains', '+ URL Contains', { expected: '/' }],
              ['title_contains', '+ Title Contains', { expected: '' }],
              ['no_console_errors', '+ No Console Errors', { expected: '0 errors' }],
            ] as [WebAssertionType, string, Partial<WebAssertion>][]
          ).map(([type, btnLabel, defaults]) => (
            <button
              key={type}
              type="button"
              onClick={() =>
                setAssertions((prev) => [
                  ...prev,
                  {
                    id: uid('was'),
                    type,
                    expected: '',
                    enabled: true,
                    ...defaults,
                  },
                ])
              }
              className="px-2.5 py-1 rounded-[8px] text-[11px] font-medium bg-[#F8FAFC] border border-[#E5E7EB] text-[#64748B] hover:text-[#111827] hover:border-[#635BFF]/40 transition-colors cursor-pointer"
            >
              {btnLabel}
            </button>
          ))}
        </div>

        {assertions.length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC]/60 px-4 py-4 text-xs text-[#64748B]">
            No explicit assertions configured yet. Add assertions above (or include{' '}
            <code className="font-mono text-[#111827]">verify &quot;...&quot;</code> steps in your prompt) to capture Expected vs Actual results in reports.
          </div>
        ) : (
          <div className="space-y-2.5">
            {assertions.map((assertion, idx) => {
              const meta =
                ASSERTION_TYPE_OPTIONS.find((o) => o.value === assertion.type) ||
                ASSERTION_TYPE_OPTIONS[0];
              return (
                <div
                  key={assertion.id}
                  className={`p-3 rounded-[10px] border transition-colors ${
                    assertion.enabled
                      ? 'bg-[#F8FAFC]/70 border-[#E5E7EB]'
                      : 'bg-[#F8FAFC]/30 border-[#E5E7EB]/60 opacity-65'
                  }`}
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                    <div className="md:col-span-3 flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={assertion.enabled}
                        onChange={(e) =>
                          setAssertions((prev) =>
                            prev.map((a) =>
                              a.id === assertion.id ? { ...a, enabled: e.target.checked } : a
                            )
                          )
                        }
                        className="h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                        title="Enable/disable assertion"
                      />
                      <select
                        aria-label={`Assertion ${idx + 1} type`}
                        className={`${selectClass} h-8 text-xs bg-white`}
                        value={assertion.type}
                        onChange={(e) => {
                          const nextType = e.target.value as WebAssertionType;
                          setAssertions((prev) =>
                            prev.map((a) =>
                              a.id === assertion.id
                                ? {
                                    ...a,
                                    type: nextType,
                                    expected:
                                      nextType === 'no_console_errors' && !a.expected
                                        ? '0 errors'
                                        : a.expected,
                                  }
                                : a
                            )
                          );
                        }}
                      >
                        {ASSERTION_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {meta.needsTarget && (
                      <div className={meta.needsAttribute ? 'md:col-span-2' : 'md:col-span-3'}>
                        <input
                          className={`${inputClass} h-8 text-xs bg-white font-mono`}
                          value={assertion.target || ''}
                          onChange={(e) =>
                            setAssertions((prev) =>
                              prev.map((a) =>
                                a.id === assertion.id ? { ...a, target: e.target.value } : a
                              )
                            )
                          }
                          placeholder={meta.targetPlaceholder || 'Target selector or text'}
                        />
                      </div>
                    )}

                    {meta.needsAttribute && (
                      <div className="md:col-span-2">
                        <input
                          className={`${inputClass} h-8 text-xs bg-white font-mono`}
                          value={assertion.attribute || ''}
                          onChange={(e) =>
                            setAssertions((prev) =>
                              prev.map((a) =>
                                a.id === assertion.id ? { ...a, attribute: e.target.value } : a
                              )
                            )
                          }
                          placeholder="attr (e.g. value, href)"
                        />
                      </div>
                    )}

                    {meta.needsOperator && (
                      <div className="md:col-span-2">
                        <select
                          className={`${selectClass} h-8 text-xs bg-white`}
                          value={assertion.operator || (assertion.type === 'element_count' || assertion.type === 'element_attribute' ? 'equals' : 'contains')}
                          onChange={(e) =>
                            setAssertions((prev) =>
                              prev.map((a) =>
                                a.id === assertion.id
                                  ? { ...a, operator: e.target.value as WebAssertionOperator }
                                  : a
                              )
                            )
                          }
                        >
                          <option value="contains">Contains</option>
                          <option value="equals">Equals</option>
                          <option value="not_contains">Not Contains</option>
                          <option value="matches">Regex Matches</option>
                          <option value="gte">&gt;= (Greater/Equal)</option>
                          <option value="gt">&gt; (Greater)</option>
                          <option value="lte">&lt;= (Less/Equal)</option>
                          <option value="truthy">Truthy</option>
                        </select>
                      </div>
                    )}

                    {meta.needsExpected && (
                      <div
                        className={
                          meta.needsTarget && meta.needsOperator && meta.needsAttribute
                            ? 'md:col-span-2'
                            : meta.needsTarget && meta.needsOperator
                              ? 'md:col-span-3'
                              : meta.needsTarget
                                ? 'md:col-span-5'
                                : 'md:col-span-8'
                        }
                      >
                        <input
                          className={`${inputClass} h-8 text-xs bg-white`}
                          value={assertion.expected}
                          onChange={(e) =>
                            setAssertions((prev) =>
                              prev.map((a) =>
                                a.id === assertion.id ? { ...a, expected: e.target.value } : a
                              )
                            )
                          }
                          placeholder={meta.expectedPlaceholder || 'Expected value'}
                        />
                      </div>
                    )}

                    {!meta.needsExpected && !meta.needsTarget && (
                      <div className="md:col-span-8 text-xs text-[#64748B] px-1">
                        Verifies zero browser console errors or uncaught page exceptions.
                      </div>
                    )}

                    {!meta.needsExpected && meta.needsTarget && (
                      <div className="md:col-span-5 text-xs text-[#64748B] px-1">
                        Checks visibility state of target element.
                      </div>
                    )}

                    <div className="md:col-span-1 flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setAssertions((prev) => prev.filter((a) => a.id !== assertion.id))
                        }
                        className="p-1.5 rounded-[8px] text-[#64748B] hover:text-[#EF4444] hover:bg-white cursor-pointer"
                        title="Remove assertion"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </>
      )}

      {/* Execution Engine Selection */}
      <div className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
          Execution Engine Selection
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Playwright MCP Card */}
          <div
            onClick={() => setEngine('playwright-mcp')}
            className={`bg-white rounded-[12px] p-4 border transition-all duration-150 cursor-pointer space-y-3 ${
              engine === 'playwright-mcp'
                ? 'border-[#635BFF] ring-2 ring-[#635BFF]/15'
                : 'border-[#E5E7EB] hover:border-[#D1D5DB]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-[8px] bg-[#635BFF]/10 text-[#635BFF] flex items-center justify-center">
                  <Cpu className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#111827]">Playwright MCP</h3>
                  <p className="text-xs text-[#64748B]">
                    Connect your Playwright MCP server and execute via dynamically discovered tools.
                  </p>
                </div>
              </div>
              {engine === 'playwright-mcp' && (
                <CheckCircle2 className="h-4 w-4 text-[#635BFF] shrink-0" />
              )}
            </div>

            <div className="pt-2 border-t border-[#E5E7EB] space-y-2.5" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between gap-2">
                <select
                  className={`${selectClass} h-8 text-xs flex-1`}
                  value={selectedMcp?.id || ''}
                  onChange={(e) => setMcpServerId(e.target.value)}
                >
                  {mcpServers.length === 0 ? (
                    <option value="">No MCP servers configured</option>
                  ) : (
                    mcpServers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))
                  )}
                </select>
                <StatusBadge status={selectedMcp?.status || 'Disconnected'} />
              </div>

              {selectedMcp?.status === 'Connected' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 text-[#635BFF] font-medium">
                      <Wrench className="h-3 w-3" />
                      {(selectedMcp.tools || []).length} tools available
                    </span>
                    {(selectedMcp.tools || []).length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowMcpTools((v) => !v)}
                        className="text-[11px] text-[#64748B] hover:text-[#111827] underline cursor-pointer"
                      >
                        {showMcpTools ? 'Hide tools' : 'Inspect tools'}
                      </button>
                    )}
                  </div>
                  {showMcpTools && (selectedMcp.tools || []).length > 0 && (
                    <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto p-2 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px]">
                      {(selectedMcp.tools || []).map((t) => (
                        <span
                          key={t.name}
                          className="px-1.5 py-0.5 rounded bg-white border border-[#E5E7EB] text-[10px] font-mono text-[#111827]"
                          title={t.description || t.name}
                        >
                          {t.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={onConfigureMcp}>
                  <Settings2 className="h-3.5 w-3.5" />
                  Configure Server
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!selectedMcp}
                  loading={testingMcp}
                  onClick={async () => {
                    if (!selectedMcp) return;
                    setTestingMcp(true);
                    try {
                      await onTestMcpConnection(selectedMcp);
                    } finally {
                      setTestingMcp(false);
                    }
                  }}
                >
                  Test Connection
                </Button>
              </div>
            </div>
          </div>

          {/* Playwright CLI Card */}
          <div
            onClick={() => setEngine('playwright-cli')}
            className={`bg-white rounded-[12px] p-4 border transition-all duration-150 cursor-pointer space-y-3 ${
              engine === 'playwright-cli'
                ? 'border-[#635BFF] ring-2 ring-[#635BFF]/15'
                : 'border-[#E5E7EB] hover:border-[#D1D5DB]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-[8px] bg-[#3B82F6]/10 text-[#3B82F6] flex items-center justify-center">
                  <Terminal className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#111827]">Playwright CLI</h3>
                  <p className="text-xs text-[#64748B]">
                    Execute browser automation using local Playwright & selected CLI skill.
                  </p>
                </div>
              </div>
              {engine === 'playwright-cli' && (
                <CheckCircle2 className="h-4 w-4 text-[#635BFF] shrink-0" />
              )}
            </div>

            <div className="pt-2 border-t border-[#E5E7EB] space-y-2.5" onClick={(e) => e.stopPropagation()}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-[#64748B]">CLI:</span>
                  <StatusBadge status={cliStatus?.cliInstalled ? 'Installed' : 'Not Installed'} />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[#64748B]">Runtime:</span>
                  <StatusBadge status={cliStatus?.playwrightInstalled ? 'Installed' : 'Not Installed'} />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[#64748B]">Skill:</span>
                  <StatusBadge status={allSkills.length > 0 ? 'Installed' : 'Not Installed'} />
                </div>
              </div>

              <FormField label="CLI Skill Selection">
                <select
                  className={`${selectClass} h-8 text-xs`}
                  value={cliSkillId}
                  onChange={(e) => setCliSkillId(e.target.value)}
                >
                  <option value="">
                    Workspace Default ({resolvedSkill?.displayName || 'Auto-detect'})
                  </option>
                  {installedSkills.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName} [Default Installed]
                    </option>
                  ))}
                  {customSkills.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName} [User Uploaded]
                    </option>
                  ))}
                </select>
              </FormField>

              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={onConfigureCli}>
                  <Settings2 className="h-3.5 w-3.5" />
                  Configure CLI & Skills
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={verifyingCli}
                  onClick={async () => {
                    setVerifyingCli(true);
                    try {
                      await onVerifyCli();
                    } finally {
                      setVerifyingCli(false);
                    }
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Verify Installation
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {onUpdateGovernancePolicy && onSaveVaultEntry && onDeleteVaultEntry && (
        <Modal
          open={governanceModalOpen}
          onClose={() => setGovernanceModalOpen(false)}
          title="AI Data Security & Governance"
          description="Configure how Testora protects credentials, PII, and sensitive data across REA + AI testing."
          maxWidth="max-w-3xl"
        >
          <div className="space-y-4">
            <GovernancePanel
              policy={governancePolicy}
              vault={credentialVault}
              onUpdatePolicy={onUpdateGovernancePolicy}
              onSaveVaultEntry={onSaveVaultEntry}
              onDeleteVaultEntry={onDeleteVaultEntry}
              compact
              onInsertPlaceholder={(token) => {
                if (builderMode === 'direct') {
                  setInstructions((prev) => (prev ? `${prev} ${token}` : token));
                }
                setGovernanceModalOpen(false);
              }}
            />
            <div className="flex justify-end pt-2 border-t border-[#E5E7EB]">
              <Button variant="secondary" size="sm" onClick={() => setGovernanceModalOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
