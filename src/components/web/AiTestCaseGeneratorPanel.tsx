import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Edit3,
  Eraser,
  Eye,
  Play,
  Radar,
  Save,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
  CheckSquare,
  Square,
} from 'lucide-react';
import {
  AiAgentId,
  AiAgentInfo,
  BatchExecutionMode,
  BrowserType,
  ExecutionMode,
  GeneratedTestCase,
  GovernanceAuditSummary,
  GovernanceCredential,
  GovernancePolicy,
  LlmConfig,
  ReaStatusInfo,
  SavedTestCase,
  TestCaseCategory,
  TestCaseFolder,
  TestCasePriority,
  WebExecutionEngine,
  WebExecutionStrategy,
  WebTest,
  WebsiteInspectionSummary,
} from '../../types';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { FormField, inputClass, selectClass, textareaClass } from '../ui/FormControls';
import { AiAgentSelectorBar } from './AiAgentSelectorBar';
import { isLlmConfigured, LlmRequiredBanner } from '../shared/LlmRequiredModal';
import { ReaScanPhase, ReaWebsiteScanner } from './ReaWebsiteScanner';
import { getCategoryBadgeClass, savedTestCaseToRunnableWebTest } from './WebTestCasesView';
import { buildFolderPathMap, SaveTestCasesFolderModal } from './TestCaseFolderTree';
import { GovernancePromptBanner, protectMatchesInPrompt } from './GovernancePromptBanner';
import { DEFAULT_CLIENT_GOVERNANCE_POLICY, detectSensitiveDataInPrompt } from '../../utils/governance';

const FUNCTIONALITY_OPTIONS = [
  'General',
  'Login',
  'Registration',
  'Search',
  'Checkout',
  'Form Submission',
  'Navigation',
];

const CATEGORY_OPTIONS: TestCaseCategory[] = ['Positive', 'Negative', 'Boundary', 'Validation'];
const PRIORITY_OPTIONS: TestCasePriority[] = ['Critical', 'High', 'Medium', 'Low'];

function inferPromptCategoryFocus(promptText: string): TestCaseCategory[] | null {
  const text = promptText.trim();
  if (!text) return null;
  if (/\b(?:all\s+(?:4\s+)?(?:types|categories)|comprehensive|end[-\s]to[-\s]end\s+suite)\b/i.test(text)) {
    return null;
  }
  const wantsNegative = /\bnegative\b/i.test(text);
  const wantsPositive = /\bpositive\b/i.test(text);
  const wantsBoundary = /\bboundary\b/i.test(text);
  const wantsValidation =
    /\bvalidation\s+(?:test|case|scenario|suite|check)s?\b/i.test(text) ||
    /\b(?:only|just|strictly|exclusively|generate|create|write)\s+(?:[\w\s,]+?\b)?validation\b/i.test(text);

  const inferred: TestCaseCategory[] = [];
  if (wantsPositive) inferred.push('Positive');
  if (wantsNegative) inferred.push('Negative');
  if (wantsBoundary) inferred.push('Boundary');
  if (wantsValidation) inferred.push('Validation');
  return inferred.length > 0 && inferred.length < CATEGORY_OPTIONS.length ? inferred : null;
}

const GENERATOR_EXAMPLE_PROMPTS = [
  'Cover valid login, invalid credentials rejection, empty required field validation, and boundary length checks.',
  'Generate positive, negative, boundary, and validation test cases for user registration and form constraints.',
  'Test search input behavior, submission flow, navigation links, and zero console/page errors.',
];

interface AiTestCaseGeneratorPanelProps {
  projectId: string;
  websiteUrl: string;
  browser: BrowserType;
  selectedBrowsers: BrowserType[];
  executionStrategy: WebExecutionStrategy;
  executionMode: ExecutionMode;
  engine: WebExecutionEngine;
  aiAgentId: AiAgentId;
  aiAgents: AiAgentInfo[];
  agentsLoading?: boolean;
  mcpServerId?: string;
  cliSkillId?: string;
  timeoutMs: number;
  maxRetries: number;
  llmConfig: LlmConfig;
  reaStatus: ReaStatusInfo | null;
  governancePolicy?: GovernancePolicy;
  credentialVault?: GovernanceCredential[];
  onSaveVaultEntry?: (entry: {
    name: string;
    category: GovernanceCredential['category'];
    value: string;
  }) => Promise<GovernanceCredential | null>;
  onSyncCredentialVault?: (nextVault: GovernanceCredential[]) => void;
  onOpenGovernanceSettings?: () => void;
  folders?: TestCaseFolder[];
  onSaveFolder?: (draft: { id?: string; name: string; parentId?: string | null }) => TestCaseFolder;
  onConfigureLlm?: () => void;
  onRefreshRea: () => Promise<void>;
  onSelectAiAgent: (agentId: AiAgentId) => void;
  onRefreshAgents: () => Promise<void>;
  onTestAgent: (agentId: AiAgentId) => Promise<void>;
  onEnhancePrompt: (prompt: string, url: string, agentId: AiAgentId) => Promise<string>;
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
      useReaAnalysis?: boolean;
    }
  ) => void | Promise<void>;
}

export const AiTestCaseGeneratorPanel: React.FC<AiTestCaseGeneratorPanelProps> = ({
  projectId,
  websiteUrl,
  browser,
  selectedBrowsers,
  executionStrategy,
  executionMode,
  engine,
  aiAgentId,
  aiAgents,
  agentsLoading = false,
  mcpServerId,
  cliSkillId,
  timeoutMs,
  maxRetries,
  llmConfig,
  reaStatus,
  governancePolicy = DEFAULT_CLIENT_GOVERNANCE_POLICY,
  credentialVault = [],
  onSaveVaultEntry,
  onSyncCredentialVault,
  onOpenGovernanceSettings,
  folders = [],
  onSaveFolder,
  onConfigureLlm,
  onRefreshRea,
  onSelectAiAgent,
  onRefreshAgents,
  onTestAgent,
  onEnhancePrompt,
  onSaveTest,
  onSaveTestCases,
  onOpenTestCases,
  onRunTest,
  onRunBatchTests,
}) => {
  const [functionality, setFunctionality] = useState('General');
  const [categories, setCategories] = useState<TestCaseCategory[]>([
    'Positive',
    'Negative',
    'Boundary',
    'Validation',
  ]);
  const [categoriesCustomized, setCategoriesCustomized] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [enhancing, setEnhancing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [scanPhase, setScanPhase] = useState<ReaScanPhase>('idle');
  const [scanElapsedMs, setScanElapsedMs] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [agentNotice, setAgentNotice] = useState<string | null>(null);
  const [generatorSource, setGeneratorSource] = useState<string | null>(null);
  const [agentLabelUsed, setAgentLabelUsed] = useState<string | null>(null);
  const [inspection, setInspection] = useState<WebsiteInspectionSummary | null>(null);
  const [cases, setCases] = useState<GeneratedTestCase[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [runningApproved, setRunningApproved] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveFolderModalOpen, setSaveFolderModalOpen] = useState(false);
  const [pendingSaveAction, setPendingSaveAction] = useState<'save' | 'run'>('save');
  const [protectingSecrets, setProtectingSecrets] = useState(false);
  const [governanceAudit, setGovernanceAudit] = useState<GovernanceAuditSummary | null>(null);

  const promptSecretScan = detectSensitiveDataInPrompt(prompt, governancePolicy);
  const isLocalOnlyPolicy = governancePolicy.mode === 'local-only';
  const llmBypassed = isLocalOnlyPolicy;

  useEffect(() => {
    if (scanPhase !== 'scanning' && scanPhase !== 'generating') return;
    const started = performance.now();
    const timer = window.setInterval(() => {
      setScanElapsedMs(Math.round(performance.now() - started));
    }, 100);
    return () => window.clearInterval(timer);
  }, [scanPhase]);

  const toggleCategory = (cat: TestCaseCategory) => {
    setCategoriesCustomized(true);
    setCategories((prev) =>
      prev.includes(cat) ? (prev.length > 1 ? prev.filter((c) => c !== cat) : prev) : [...prev, cat]
    );
  };

  const applyPromptWithAutoCategories = (nextPrompt: string) => {
    setPrompt(nextPrompt);
    if (!categoriesCustomized) {
      const focused = inferPromptCategoryFocus(nextPrompt);
      setCategories(focused || [...CATEGORY_OPTIONS]);
    }
  };

  const handleEnhance = async () => {
    if (!prompt.trim()) return;
    if (governancePolicy.mode === 'block-sensitive' && promptSecretScan.hasSensitiveData) {
      setErrorCode('GOVERNANCE_BLOCKED');
      setErrorMsg(
        `Data Governance Policy ("Block Prompts Containing Raw Secrets") blocked sending raw sensitive data (${promptSecretScan.categories.join(', ')}) to AI. Move them to the Encrypted Vault first.`
      );
      return;
    }
    if (!llmBypassed && !isLlmConfigured(llmConfig)) {
      setErrorCode('LLM_NOT_CONFIGURED');
      setErrorMsg(
        'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before enhancing prompts.'
      );
      await onEnhancePrompt(prompt, websiteUrl, aiAgentId);
      return;
    }
    setErrorMsg(null);
    setErrorCode(null);
    setEnhancing(true);
    try {
      const next = await onEnhancePrompt(prompt, websiteUrl, aiAgentId);
      setPrompt(next);
    } finally {
      setEnhancing(false);
    }
  };

  const handleGenerate = async () => {
    if (!websiteUrl.trim()) return;
    if (governancePolicy.mode === 'block-sensitive' && promptSecretScan.hasSensitiveData) {
      setErrorCode('GOVERNANCE_BLOCKED');
      setErrorMsg(
        `Data Governance Policy ("Block Prompts Containing Raw Secrets") blocked sending raw credentials/sensitive data (${promptSecretScan.categories.join(', ')}) to external AI. Move them to the Encrypted Vault ({{VAULT_*}}) or switch Governance Mode.`
      );
      setCases([]);
      return;
    }
    if (!llmBypassed && !isLlmConfigured(llmConfig)) {
      setErrorCode('LLM_NOT_CONFIGURED');
      setErrorMsg(
        'LLM is not configured in Settings. Configure an AI provider, API key (if required), and model before generating test cases with REA & AI prompts.'
      );
      setCases([]);
      return;
    }
    const overallStartedAt = performance.now();
    setGenerating(true);
    setScanPhase('scanning');
    setScanElapsedMs(0);
    setInspection(null);
    setGovernanceAudit(null);
    setCases([]);
    setErrorMsg(null);
    setErrorCode(null);
    setAgentNotice(null);
    setSavedNotice(null);
    try {
      // Phase 1: Real Playwright + REA website scan BEFORE generating test cases
      const inspectRes = await fetch('/api/web-tests/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: websiteUrl.trim(),
          includeRea: true,
        }),
      });
      const inspectData = (await inspectRes.json().catch(() => ({}))) as WebsiteInspectionSummary & {
        error?: string;
      };
      if (inspectData && typeof inspectData === 'object' && 'finalUrl' in inspectData) {
        setInspection(inspectData);
      }
      if (!inspectRes.ok || !inspectData?.reachable) {
        setScanElapsedMs(Math.round(performance.now() - overallStartedAt));
        setScanPhase('error');
        setErrorCode('UNREACHABLE');
        setErrorMsg(
          inspectData?.error || `REA could not reach or inspect website "${websiteUrl.trim()}".`
        );
        await onRefreshRea().catch(() => {});
        return;
      }

      if (
        governancePolicy.blockOnHighRiskExposure &&
        governancePolicy.mode !== 'local-only' &&
        inspectData.securityAudit?.riskLevel === 'high'
      ) {
        setScanElapsedMs(Math.round(performance.now() - overallStartedAt));
        setScanPhase('error');
        setErrorCode('GOVERNANCE_HIGH_RISK_BLOCKED');
        setErrorMsg(
          'Data Governance Policy ("Block on High-Risk Security Exposure") blocked external AI generation because REA detected high-risk security findings on the target site. Switch to Local-Only mode or review the Security Audit below.'
        );
        return;
      }

      // Phase 2: Generate grounded test cases from the captured REA scan evidence + prompt
      setScanPhase('generating');
      const inferredFromPrompt = !categoriesCustomized ? inferPromptCategoryFocus(prompt) : null;
      const effectiveCategories = inferredFromPrompt || categories;
      const res = await fetch('/api/web-tests/generate-cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: websiteUrl.trim(),
          prompt: prompt.trim(),
          functionality,
          categories: effectiveCategories,
          inspection: inspectData,
          aiAgentId,
          llmConfig,
          includeRea: true,
        }),
      });
      const data = await res.json();
      if (data.inspection) {
        setInspection(data.inspection);
      }
      if (data.governance) {
        setGovernanceAudit(data.governance);
      }
      if (Array.isArray(data.credentialVault) && onSyncCredentialVault) {
        onSyncCredentialVault(data.credentialVault);
      }
      setScanElapsedMs(Math.round(performance.now() - overallStartedAt));
      if (!res.ok || !data.ok) {
        setScanPhase('error');
        setErrorCode(data.code || null);
        setErrorMsg(data.error || 'Could not generate grounded test cases from REA inspection.');
        setCases([]);
        return;
      }
      const nextCases: GeneratedTestCase[] = Array.isArray(data.testCases) ? data.testCases : [];
      setCases(nextCases);
      setSelectedIds(new Set(nextCases.map((c) => c.id)));
      setGeneratorSource(data.generatorSource || null);
      setAgentLabelUsed(data.agentName || data.llmModel || null);
      setAgentNotice(
        data.autoVaultedCount > 0
          ? `${data.agentNotice ? `${data.agentNotice} ` : ''}Data Governance automatically encrypted ${data.autoVaultedCount} credential(s) into the local Vault ({{VAULT_*}}) so generated cases execute cleanly without storing plaintext secrets.`
          : data.agentNotice || null
      );
      setScanPhase('done');
      await onRefreshRea().catch(() => {});
    } catch (err) {
      setScanElapsedMs(Math.round(performance.now() - overallStartedAt));
      setScanPhase('error');
      setErrorCode(null);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to inspect and generate test cases.');
    } finally {
      setGenerating(false);
    }
  };

  const updateCase = (id: string, patch: Partial<GeneratedTestCase>) => {
    setCases((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const approvedAndSelected = cases.filter((c) => selectedIds.has(c.id) && c.approved);

  const materializeCaseDraft = (
    tc: GeneratedTestCase,
    targetFolderId: string | null = null
  ): Omit<SavedTestCase, 'id' | 'createdAt' | 'updatedAt'> => ({
    caseCode: tc.id,
    projectId,
    folderId: targetFolderId,
    title: tc.title,
    category: tc.category,
    priority: tc.priority,
    objective: tc.objective,
    preconditions: tc.preconditions,
    testData: tc.testData || {},
    steps: tc.steps,
    expectedResult: tc.expectedResult,
    assertions: (tc.assertions || []).map((a, idx) => ({
      id: a.id || `gen_${tc.id}_${idx}`,
      type: a.type,
      target: a.target,
      operator: a.operator as SavedTestCase['assertions'][number]['operator'],
      expected: a.expected,
      enabled: true,
    })),
    groundedElements: tc.groundedElements || [],
    websiteUrl: websiteUrl.trim(),
    browser: executionStrategy === 'Parallel' ? selectedBrowsers[0] || browser : browser,
    browsers: executionStrategy === 'Parallel' ? selectedBrowsers : [browser],
    executionStrategy,
    executionMode,
    engine,
    aiAgentId,
    mcpServerId: engine === 'playwright-mcp' ? mcpServerId : undefined,
    cliSkillId: engine === 'playwright-cli' ? cliSkillId || undefined : undefined,
    timeoutMs,
    maxRetries,
    source: 'REA + AI',
    reaEvidenceIds: inspection?.reaAnalysis?.evidenceIds || [],
  });

  const materializeCaseAsWebTest = (tc: GeneratedTestCase): WebTest => {
    const instructions = [
      ...tc.steps,
      tc.expectedResult && !tc.steps.some((s) => /verify|assert|confirm|expect/i.test(s))
        ? `Verify ${tc.expectedResult}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    return onSaveTest({
      projectId,
      name: `${tc.id}: ${tc.title}`.slice(0, 90),
      websiteUrl: websiteUrl.trim(),
      browser: executionStrategy === 'Parallel' ? selectedBrowsers[0] || browser : browser,
      browsers: executionStrategy === 'Parallel' ? selectedBrowsers : [browser],
      executionStrategy,
      executionMode,
      engine,
      aiAgentId,
      mcpServerId: engine === 'playwright-mcp' ? mcpServerId : undefined,
      cliSkillId: engine === 'playwright-cli' ? cliSkillId || undefined : undefined,
      timeoutMs,
      maxRetries,
      instructions,
      assertions: (tc.assertions || []).map((a, idx) => ({
        id: a.id || `gen_${tc.id}_${idx}`,
        type: a.type,
        target: a.target,
        operator: a.operator as NonNullable<WebTest['assertions']>[number]['operator'],
        expected: a.expected,
        enabled: true,
      })),
    });
  };

  const persistApprovedToTestCases = (targetFolderId: string | null = null): WebTest[] => {
    if (onSaveTestCases) {
      const savedCases = onSaveTestCases(
        approvedAndSelected.map((tc) => materializeCaseDraft(tc, targetFolderId))
      );
      return savedCases.map(savedTestCaseToRunnableWebTest);
    }
    return approvedAndSelected.map((tc) => materializeCaseAsWebTest(tc));
  };

  const executeRunTests = async (runnableTests: WebTest[]) => {
    setRunningApproved(true);
    try {
      const targetBrowsers =
        executionStrategy === 'Parallel' && selectedBrowsers.length > 0
          ? selectedBrowsers
          : [browser];
      if (runnableTests.length === 1 || !onRunBatchTests) {
        await onRunTest(runnableTests[0]);
      } else {
        await onRunBatchTests(
          runnableTests,
          executionStrategy === 'Parallel' ? 'parallel' : 'sequential',
          executionStrategy === 'Parallel'
            ? Math.min(runnableTests.length * targetBrowsers.length, 6)
            : 1,
          `REA Test Cases (${runnableTests.length})`,
          {
            browsers: targetBrowsers,
            browserMode: executionMode,
            useReaAnalysis: true,
          }
        );
      }
    } finally {
      setRunningApproved(false);
    }
  };

  const handleSaveApproved = () => {
    if (approvedAndSelected.length === 0 || !projectId) return;
    if (onSaveTestCases) {
      setPendingSaveAction('save');
      setSaveFolderModalOpen(true);
      return;
    }
    persistApprovedToTestCases(null);
    setSavedNotice(`Saved ${approvedAndSelected.length} approved test case(s) to the active project.`);
  };

  const handleRunApproved = async () => {
    if (approvedAndSelected.length === 0 || !projectId) return;
    if (onSaveTestCases) {
      setPendingSaveAction('run');
      setSaveFolderModalOpen(true);
      return;
    }
    const runnableTests = persistApprovedToTestCases(null);
    await executeRunTests(runnableTests);
  };

  const handleConfirmFolderSave = async (selection: {
    folderId: string | null;
    newFolderName?: string;
    newParentFolderId?: string | null;
  }) => {
    let resolvedFolderId = selection.folderId || null;
    let folderLabel = resolvedFolderId
      ? buildFolderPathMap(folders).get(resolvedFolderId) || 'Selected Folder'
      : 'Unfiled';

    if (selection.newFolderName?.trim() && onSaveFolder) {
      const created = onSaveFolder({
        name: selection.newFolderName.trim(),
        parentId: selection.newParentFolderId || null,
      });
      resolvedFolderId = created.id;
      const parentPath = selection.newParentFolderId
        ? buildFolderPathMap(folders).get(selection.newParentFolderId)
        : '';
      folderLabel = parentPath ? `${parentPath} / ${created.name}` : created.name;
    }

    setSaveFolderModalOpen(false);
    const runnableTests = persistApprovedToTestCases(resolvedFolderId);
    setSavedNotice(
      `Saved ${approvedAndSelected.length} generated test case(s) into folder "${folderLabel}" inside Test Cases.`
    );
    if (pendingSaveAction === 'run') {
      await executeRunTests(runnableTests);
    }
  };

  return (
    <div className="space-y-4">
      {/* Unified Prompt + AI Agent + REA Generation Card (mirrors Direct Run layout) */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 shadow-2xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold text-[#111827]">
                Describe what you want test cases generated for
              </h2>
              {reaStatus && (
                <StatusBadge status={reaStatus.connected ? 'Connected' : 'Connection Failed'} />
              )}
            </div>
            <p className="text-xs text-[#64748B] mt-0.5">
              Choose your AI agent and describe your testing goals. REA + Playwright automatically inspect the live website to generate grounded test cases.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={handleEnhance}
              loading={enhancing}
              disabled={!prompt.trim()}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#635BFF]" />
              AI Enhance Prompt
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPrompt('');
                setCategoriesCustomized(false);
                setCategories([...CATEGORY_OPTIONS]);
              }}
              disabled={!prompt}
            >
              <Eraser className="h-3.5 w-3.5" />
              Clear Prompt
            </Button>
          </div>
        </div>

        {/* Target Focus & Categories */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <FormField label="Functionality Focus">
            <select
              className={selectClass}
              value={functionality}
              onChange={(e) => setFunctionality(e.target.value)}
            >
              {FUNCTIONALITY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </FormField>

          <div className="md:col-span-2 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#111827]">
                Test Categories
                {!categoriesCustomized && inferPromptCategoryFocus(prompt) && (
                  <span className="ml-2 text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#4338CA]">
                    Matched from prompt
                  </span>
                )}
              </span>
              {categories.length < CATEGORY_OPTIONS.length && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoriesCustomized(true);
                    setCategories([...CATEGORY_OPTIONS]);
                  }}
                  className="text-[11px] font-medium text-[#635BFF] hover:underline cursor-pointer"
                >
                  Select All (4)
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORY_OPTIONS.map((cat) => {
                const active = categories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`px-3 py-1.5 rounded-[8px] text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#635BFF]/10 border-[#635BFF]/40 text-[#635BFF]'
                        : 'bg-[#F8FAFC] border-[#E5E7EB] text-[#64748B] hover:text-[#111827]'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Same AI Agent Selector Bar as Direct Run */}
        <AiAgentSelectorBar
          aiAgentId={aiAgentId}
          aiAgents={aiAgents}
          agentsLoading={agentsLoading}
          llmConfig={llmConfig}
          onSelectAiAgent={onSelectAiAgent}
          onRefreshAgents={onRefreshAgents}
          onTestAgent={onTestAgent}
        />

        <textarea
          className={`${textareaClass} min-h-[160px] text-[14px] leading-relaxed`}
          value={prompt}
          onChange={(e) => {
            applyPromptWithAutoCategories(e.target.value);
            if (errorMsg && /llm|governance/i.test(errorMsg)) setErrorMsg(null);
          }}
          placeholder="Example: Test login authentication flows on this site including valid login, wrong password handling, empty email/password validation, and field length limits."
        />

        <GovernancePromptBanner
          policy={governancePolicy}
          matches={promptSecretScan.matches}
          categories={promptSecretScan.categories}
          protecting={protectingSecrets}
          vaultCount={credentialVault.length}
          onOpenGovernanceSettings={onOpenGovernanceSettings}
          onProtectInVault={
            onSaveVaultEntry
              ? async () => {
                  setProtectingSecrets(true);
                  try {
                    const nextText = await protectMatchesInPrompt(
                      prompt,
                      promptSecretScan.matches,
                      onSaveVaultEntry
                    );
                    applyPromptWithAutoCategories(nextText);
                  } finally {
                    setProtectingSecrets(false);
                  }
                }
              : undefined
          }
        />

        {!llmBypassed && !isLlmConfigured(llmConfig) && onConfigureLlm && !errorMsg && (
          <LlmRequiredBanner
            message="LLM is not configured in Settings. Configure an AI provider and model to run REA AI Test Case Generation."
            onConfigureLlm={onConfigureLlm}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[#64748B] mr-1">Example prompts:</span>
            {GENERATOR_EXAMPLE_PROMPTS.map((example, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => applyPromptWithAutoCategories(example)}
                className="px-2.5 py-1 rounded-[8px] text-[11px] font-medium bg-[#F8FAFC] border border-[#E5E7EB] text-[#64748B] hover:text-[#111827] hover:border-[#635BFF]/40 transition-colors cursor-pointer"
              >
                Example {idx + 1}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {generatorSource && (
              <span className="text-[11px] text-[#64748B]">
                Generated by:{' '}
                <strong className="text-[#111827]">
                  {agentLabelUsed || generatorSource}
                </strong>
              </span>
            )}
            <Button
              size="sm"
              loading={generating}
              disabled={!websiteUrl.trim()}
              onClick={handleGenerate}
            >
              {scanPhase === 'scanning' ? (
                <Radar className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {scanPhase === 'scanning'
                ? 'Scanning Site with REA...'
                : scanPhase === 'generating'
                  ? 'Generating Test Cases...'
                  : 'Scan & Generate Test Cases'}
            </Button>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]"
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>{errorMsg}</span>
            </div>
            {onConfigureLlm && errorCode === 'LLM_NOT_CONFIGURED' && (
              <Button size="sm" variant="primary" onClick={onConfigureLlm}>
                <Sparkles className="h-3.5 w-3.5" />
                Configure LLM
              </Button>
            )}
            {onOpenGovernanceSettings &&
              (errorCode === 'GOVERNANCE_BLOCKED' || errorCode === 'GOVERNANCE_HIGH_RISK_BLOCKED') && (
                <Button size="sm" variant="secondary" onClick={onOpenGovernanceSettings}>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Governance Policy &amp; Vault
                </Button>
              )}
          </div>
        )}
        {agentNotice && (
          <div className="rounded-[8px] border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
            {agentNotice}
          </div>
        )}
        {savedNotice && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs text-[#15803D]">
            <span>{savedNotice}</span>
            {onOpenTestCases && (
              <Button size="sm" variant="secondary" onClick={onOpenTestCases}>
                Open Test Cases →
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Animated REA Website Scanner (shows live website scan animation before & during test case generation) */}
      <ReaWebsiteScanner
        url={websiteUrl.trim() || 'https://'}
        phase={scanPhase}
        elapsedMs={scanElapsedMs}
        reaStatus={reaStatus}
        inspection={inspection}
        casesCount={cases.length}
        errorMsg={errorMsg}
      />

      {/* Live Website Inspection & REA Evidence Summary (populated automatically on Generate) */}
      {inspection && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-[#635BFF]" />
              <h3 className="text-sm font-semibold text-[#111827]">
                REA &amp; Playwright Website Inspection
              </h3>
              <StatusBadge status={inspection.reachable ? 'Passed' : 'Failed'} />
              <span className="text-xs text-[#64748B] font-mono">
                HTTP {inspection.statusCode || '—'} · {inspection.durationMs}ms
              </span>
            </div>
            {inspection.reaAnalysis && (
              <span className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-0.5 rounded-full bg-[#F8FAFC] border border-[#E5E7EB] text-[#475569]">
                <Cpu className="h-3 w-3 text-[#635BFF]" />
                REA CDP: {inspection.reaAnalysis.connected ? `Connected (${inspection.reaAnalysis.toolsUsed.join(', ')})` : inspection.reaAnalysis.error || 'Disconnected'}
              </span>
            )}
          </div>

          {inspection.dom && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
              <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F8FAFC] p-3 space-y-1.5 lg:col-span-2">
                <p className="font-semibold text-[#111827] truncate">
                  {inspection.title || inspection.finalUrl}
                </p>
                <p className="text-[#64748B]">
                  Observed DOM: <strong>{inspection.dom.forms.length}</strong> form(s) ·{' '}
                  <strong>{inspection.dom.inputs.length}</strong> visible input(s) ·{' '}
                  <strong>{inspection.dom.selects.length}</strong> select(s) ·{' '}
                  <strong>{inspection.dom.buttons.length}</strong> button(s) ·{' '}
                  <strong>{inspection.dom.links.length}</strong> link(s)
                </p>
                {inspection.dom.inputs.length > 0 && (
                  <p className="text-[11px] text-[#475569]">
                    Inputs:{' '}
                    {inspection.dom.inputs
                      .slice(0, 6)
                      .map((i) => `${i.label || i.placeholder || i.selector} (${i.type})`)
                      .join(', ')}
                  </p>
                )}
                {inspection.dom.buttons.length > 0 && (
                  <p className="text-[11px] text-[#475569]">
                    Buttons:{' '}
                    {inspection.dom.buttons
                      .slice(0, 6)
                      .map((b) => `"${b.text}"`)
                      .join(', ')}
                  </p>
                )}
                {inspection.reaAnalysis?.connected && (
                  <div className="space-y-0.5 text-[11px] text-[#635BFF]">
                    <p>
                      REA Evidence ({inspection.reaAnalysis.evidenceIds.join(', ') || 'attached'}):{' '}
                      {inspection.reaAnalysis.pageInspection?.accessibilityNodeCount ?? 0} a11y nodes ·{' '}
                      {inspection.reaAnalysis.pageInspection?.networkRequestCount ?? 0} network request(s) ·{' '}
                      {inspection.reaAnalysis.bundleAnalysis?.endpointCandidates?.length ?? 0} bundle endpoint(s)
                    </p>
                    {inspection.reaAnalysis.pageInspection?.accessibilityPreview?.length ? (
                      <p className="text-[#475569] truncate">
                        A11y controls: {inspection.reaAnalysis.pageInspection.accessibilityPreview.slice(0, 5).join(' · ')}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>

              {inspection.screenshotUrl && (
                <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F8FAFC] p-2 flex items-center justify-center">
                  <img
                    src={inspection.screenshotUrl}
                    alt="Website inspection snapshot"
                    className="max-h-28 w-full object-contain rounded-[6px]"
                  />
                </div>
              )}
            </div>
          )}

          {inspection.securityAudit && inspection.securityAudit.findings.length > 0 && (
            <div className="rounded-[10px] border border-[#E5E7EB] bg-[#F8FAFC] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                  <ShieldCheck className="h-4 w-4 text-[#16A34A]" />
                  <span>REA Passive Security &amp; Sensitive Data Audit</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                    inspection.securityAudit.riskLevel === 'high'
                      ? 'bg-[#FEE2E2] text-[#B91C1C]'
                      : inspection.securityAudit.riskLevel === 'medium'
                        ? 'bg-[#FEF3C7] text-[#92400E]'
                        : 'bg-[#DCFCE7] text-[#15803D]'
                  }`}
                >
                  Risk: {inspection.securityAudit.riskLevel}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {inspection.securityAudit.findings.map((f) => (
                  <div
                    key={f.id}
                    className="rounded-[8px] border border-[#E5E7EB] bg-white px-2.5 py-2 text-[11px] space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#111827]">{f.title}</span>
                      <span className="text-[10px] font-mono uppercase text-[#64748B]">
                        {f.source} · {f.severity}
                      </span>
                    </div>
                    <p className="text-[#475569]">{f.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {governanceAudit && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[11px] text-[#166534]">
              <span>
                <strong>Governance Audit:</strong> Policy <code>{governanceAudit.mode}</code> · Zero-Retention:{' '}
                <strong>{governanceAudit.zeroRetentionMode ? 'ON' : 'OFF'}</strong> · Raw Secrets Sent to LLM:{' '}
                <strong>{governanceAudit.llmReceivedSecrets ? 'YES' : 'NO (0 bytes)'}</strong> · Redacted:{' '}
                <strong>{governanceAudit.redactedCount}</strong>
              </span>
            </div>
          )}
        </div>
      )}

      {/* Generated Test Cases List */}
      {cases.length > 0 && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-semibold text-[#111827]">
                Generated Test Cases ({cases.length})
              </h3>
              <p className="text-xs text-[#64748B]">
                Edit any case, select &amp; approve the ones you want, then save or execute on {executionStrategy === 'Parallel' ? selectedBrowsers.join(', ') : browser} ({executionMode}, {engine === 'playwright-mcp' ? 'MCP' : 'CLI'}).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setSelectedIds(
                    selectedIds.size === cases.length ? new Set() : new Set(cases.map((c) => c.id))
                  )
                }
              >
                {selectedIds.size === cases.length ? 'Deselect All' : 'Select All'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={approvedAndSelected.length === 0 || !projectId}
                onClick={handleSaveApproved}
              >
                <Save className="h-3.5 w-3.5" />
                Save to Test Cases ({approvedAndSelected.length})
              </Button>
              <Button
                size="sm"
                loading={runningApproved}
                disabled={approvedAndSelected.length === 0 || !projectId}
                onClick={handleRunApproved}
              >
                <Play className="h-3.5 w-3.5" />
                Run Approved ({approvedAndSelected.length})
              </Button>
            </div>
          </div>

          <div className="space-y-2.5">
            {cases.map((tc) => {
              const selected = selectedIds.has(tc.id);
              const isEditing = editingId === tc.id;
              return (
                <div
                  key={tc.id}
                  className={`rounded-[10px] border p-3.5 transition-colors ${
                    selected && tc.approved
                      ? 'border-[#635BFF]/40 bg-[#635BFF]/[0.02]'
                      : 'border-[#E5E7EB] bg-[#F8FAFC]/60'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => toggleSelected(tc.id)}
                        className="mt-0.5 text-[#635BFF] cursor-pointer"
                        title={selected ? 'Deselect test case' : 'Select test case'}
                      >
                        {selected ? (
                          <CheckSquare className="h-4 w-4" />
                        ) : (
                          <Square className="h-4 w-4 text-[#94A3B8]" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-[#EEF2FF] text-[#4338CA]">
                            {tc.id}
                          </span>
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded ${getCategoryBadgeClass(tc.category)}`}>
                            {tc.category}
                          </span>
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#FEF3C7] text-[#92400E]">
                            {tc.priority}
                          </span>
                          <span className="text-sm font-semibold text-[#111827]">{tc.title}</span>
                        </div>
                        <p className="text-xs text-[#475569]">{tc.objective}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCase(tc.id, { approved: !tc.approved })}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11px] font-medium border cursor-pointer ${
                          tc.approved
                            ? 'bg-[#DCFCE7] border-[#86EFAC] text-[#15803D]'
                            : 'bg-white border-[#E5E7EB] text-[#64748B]'
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {tc.approved ? 'Approved' : 'Unapproved'}
                      </button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingId(isEditing ? null : tc.id)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        {isEditing ? 'Done' : 'Edit'}
                      </Button>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="mt-3 pt-3 border-t border-[#E5E7EB] grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <FormField label="Title">
                        <input
                          className={`${inputClass} h-8 text-xs`}
                          value={tc.title}
                          onChange={(e) => updateCase(tc.id, { title: e.target.value })}
                        />
                      </FormField>
                      <div className="grid grid-cols-2 gap-2">
                        <FormField label="Category">
                          <select
                            className={`${selectClass} h-8 text-xs`}
                            value={tc.category}
                            onChange={(e) =>
                              updateCase(tc.id, { category: e.target.value as TestCaseCategory })
                            }
                          >
                            {CATEGORY_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </FormField>
                        <FormField label="Priority">
                          <select
                            className={`${selectClass} h-8 text-xs`}
                            value={tc.priority}
                            onChange={(e) =>
                              updateCase(tc.id, { priority: e.target.value as TestCasePriority })
                            }
                          >
                            {PRIORITY_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </FormField>
                      </div>
                      <FormField label="Preconditions">
                        <input
                          className={`${inputClass} h-8 text-xs`}
                          value={tc.preconditions}
                          onChange={(e) => updateCase(tc.id, { preconditions: e.target.value })}
                        />
                      </FormField>
                      <FormField label="Expected Result">
                        <input
                          className={`${inputClass} h-8 text-xs`}
                          value={tc.expectedResult}
                          onChange={(e) => updateCase(tc.id, { expectedResult: e.target.value })}
                        />
                      </FormField>
                      <div className="md:col-span-2">
                        <FormField label="Executable Steps (one action per line)">
                          <textarea
                            className={`${textareaClass} min-h-[90px] text-xs font-mono`}
                            value={tc.steps.join('\n')}
                            onChange={(e) =>
                              updateCase(tc.id, {
                                steps: e.target.value
                                  .split(/\r?\n/)
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                          />
                        </FormField>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2.5 pl-6.5 space-y-1.5 text-xs">
                      <p className="text-[#64748B]">
                        <strong className="text-[#111827]">Preconditions:</strong> {tc.preconditions}
                      </p>
                      <ol className="list-decimal list-inside space-y-0.5 text-[#334155]">
                        {tc.steps.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ol>
                      <p className="text-[#15803D]">
                        <strong>Expected:</strong> {tc.expectedResult}
                      </p>
                      {tc.groundedElements.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <ShieldCheck className="h-3 w-3 text-[#635BFF]" />
                          <span className="text-[11px] text-[#64748B]">Grounded DOM:</span>
                          {tc.groundedElements.slice(0, 5).map((el, i) => (
                            <code
                              key={i}
                              className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[10px] text-[#475569]"
                            >
                              {el}
                            </code>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <SaveTestCasesFolderModal
        open={saveFolderModalOpen}
        casesToSave={approvedAndSelected}
        folders={folders}
        defaultFolderName={functionality !== 'General' ? functionality : ''}
        onClose={() => setSaveFolderModalOpen(false)}
        onConfirmSave={(selection) => {
          void handleConfirmFolderSave(selection);
        }}
      />
    </div>
  );
};
