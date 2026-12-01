import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileBarChart2,
  Folder,
  Globe,
  Layers,
  ListChecks,
  ListOrdered,
  Monitor,
  Pencil,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BatchExecutionMode,
  BrowserType,
  ExecutionMode,
  GovernancePolicy,
  LlmConfig,
  SavedTestCase,
  TestCaseCategory,
  TestCaseFolder,
  TestCasePriority,
  WebBatchRun,
  WebProject,
  WebRun,
  WebTest,
} from '../../types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { LiveTimestamp } from '../ui/LiveTimestamp';
import { FormField, inputClass, selectClass, textareaClass } from '../ui/FormControls';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { isLlmConfigured, LlmRequiredBanner } from '../shared/LlmRequiredModal';
import {
  buildFolderPathMap,
  buildHierarchicalFolderOptions,
  getFolderDescendantIds,
  TestCaseFolderSidebar,
} from './TestCaseFolderTree';

export function getCategoryBadgeClass(category: TestCaseCategory): string {
  switch (category) {
    case 'Negative':
      return 'bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C]';
    case 'Boundary':
      return 'bg-[#FEF3C7] border border-[#FDE68A] text-[#92400E]';
    case 'Validation':
      return 'bg-[#E0F2FE] border border-[#BAE6FD] text-[#0369A1]';
    case 'Positive':
    default:
      return 'bg-[#DCFCE7] border border-[#BBF7D0] text-[#15803D]';
  }
}
import { formatDateTime, formatDuration } from '../../utils/helpers';

const ALL_BROWSERS: BrowserType[] = ['Chromium', 'Firefox', 'WebKit'];
const CATEGORY_OPTIONS: TestCaseCategory[] = ['Positive', 'Negative', 'Boundary', 'Validation'];
const PRIORITY_OPTIONS: TestCasePriority[] = ['Critical', 'High', 'Medium', 'Low'];

export function savedTestCaseToRunnableWebTest(tc: SavedTestCase): WebTest {
  const instructions = [
    ...tc.steps,
    tc.expectedResult && !tc.steps.some((s) => /verify|assert|confirm|expect/i.test(s))
      ? `Verify ${tc.expectedResult}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    id: tc.id,
    projectId: tc.projectId,
    name: `${tc.caseCode}: ${tc.title}`.slice(0, 100),
    websiteUrl: tc.websiteUrl,
    browser: tc.browser,
    browsers: tc.browsers?.length ? tc.browsers : [tc.browser],
    executionStrategy: tc.executionStrategy || 'Individual',
    executionMode: tc.executionMode,
    engine: tc.engine,
    aiAgentId: tc.aiAgentId,
    mcpServerId: tc.mcpServerId,
    cliSkillId: tc.cliSkillId,
    timeoutMs: tc.timeoutMs,
    maxRetries: tc.maxRetries,
    instructions,
    assertions: tc.assertions || [],
    lastStatus: tc.lastStatus,
    lastExecutedAt: tc.lastExecutedAt,
    createdAt: tc.createdAt,
    updatedAt: tc.updatedAt,
  };
}

interface WebTestCasesViewProps {
  testCases: SavedTestCase[];
  folders: TestCaseFolder[];
  projects: WebProject[];
  runs: WebRun[];
  batchRuns: WebBatchRun[];
  defaultBrowser: BrowserType;
  defaultMode: ExecutionMode;
  searchQuery: string;
  llmConfig: LlmConfig;
  governancePolicy?: GovernancePolicy;
  onConfigureLlm: () => void;
  onSaveFolder: (draft: { id?: string; name: string; parentId?: string | null }) => TestCaseFolder;
  onDeleteFolder: (folderId: string) => void;
  onSaveTestCase: (
    draft: Omit<SavedTestCase, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => SavedTestCase;
  onDeleteTestCases: (ids: string[]) => void;
  onRunSingleTestCase: (tc: SavedTestCase, browser: BrowserType, mode: ExecutionMode) => Promise<void>;
  onRunBatchTestCases: (
    cases: SavedTestCase[],
    mode: BatchExecutionMode,
    browsers: BrowserType[],
    executionMode: ExecutionMode,
    runLabel: string
  ) => Promise<void>;
  onOpenRun: (runId: string) => void;
  onViewReport: (opts: { runId?: string; batchId?: string }) => void;
  onOpenTestRuns: () => void;
  onOpenReaGenerator: () => void;
}

export const WebTestCasesView: React.FC<WebTestCasesViewProps> = ({
  testCases,
  folders,
  projects,
  runs,
  batchRuns,
  defaultBrowser,
  defaultMode,
  searchQuery,
  llmConfig,
  governancePolicy,
  onConfigureLlm,
  onSaveFolder,
  onDeleteFolder,
  onSaveTestCase,
  onDeleteTestCases,
  onRunSingleTestCase,
  onRunBatchTestCases,
  onOpenRun,
  onViewReport,
  onOpenTestRuns,
  onOpenReaGenerator,
}) => {
  const confirm = useConfirm();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [selectedFolderFilter, setSelectedFolderFilter] = useState<string>('__all__');
  const [localSearch, setLocalSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<TestCaseCategory | 'All'>('All');
  const [projectFilter, setProjectFilter] = useState<string>('');
  const [singleBrowser, setSingleBrowser] = useState<BrowserType>(defaultBrowser);
  const [browserMode, setBrowserMode] = useState<ExecutionMode>(defaultMode);

  // Create / Edit Test Case Modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingCase, setEditingCase] = useState<SavedTestCase | null>(null);
  const [caseCode, setCaseCode] = useState('TC-001');
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [folderId, setFolderId] = useState<string>('');
  const [websiteUrl, setWebsiteUrl] = useState(projects[0]?.baseUrl || 'https://');
  const [category, setCategory] = useState<TestCaseCategory>('Positive');
  const [priority, setPriority] = useState<TestCasePriority>('High');
  const [objective, setObjective] = useState('');
  const [preconditions, setPreconditions] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [expectedResult, setExpectedResult] = useState('');

  const folderPathMap = useMemo(() => buildFolderPathMap(folders), [folders]);
  const folderOptions = useMemo(() => buildHierarchicalFolderOptions(folders), [folders]);
  const validFolderIds = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);

  const effectiveQuery = (localSearch || searchQuery).trim().toLowerCase();

  const filteredCases = useMemo(() => {
    return testCases.filter((tc) => {
      if (selectedFolderFilter === '__unfiled__') {
        if (tc.folderId && validFolderIds.has(tc.folderId)) return false;
      } else if (selectedFolderFilter !== '__all__') {
        const descendantIds = getFolderDescendantIds(selectedFolderFilter, folders);
        if (!tc.folderId || !descendantIds.has(tc.folderId)) return false;
      }
      if (categoryFilter !== 'All' && tc.category !== categoryFilter) return false;
      if (projectFilter && tc.projectId !== projectFilter) return false;
      if (!effectiveQuery) return true;
      return (
        tc.title.toLowerCase().includes(effectiveQuery) ||
        tc.caseCode.toLowerCase().includes(effectiveQuery) ||
        tc.objective.toLowerCase().includes(effectiveQuery) ||
        tc.websiteUrl.toLowerCase().includes(effectiveQuery) ||
        tc.steps.some((s) => s.toLowerCase().includes(effectiveQuery))
      );
    });
  }, [testCases, selectedFolderFilter, folders, validFolderIds, categoryFilter, projectFilter, effectiveQuery]);

  const caseIdSet = useMemo(() => new Set(testCases.map((tc) => tc.id)), [testCases]);
  const caseRuns = useMemo(() => runs.filter((r) => caseIdSet.has(r.testId)), [runs, caseIdSet]);
  const caseBatches = useMemo(
    () => batchRuns.filter((b) => b.items.some((i) => caseIdSet.has(i.testId))),
    [batchRuns, caseIdSet]
  );

  const selectedCases = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const set = new Set(selectedIds);
    return filteredCases.filter((tc) => set.has(tc.id));
  }, [filteredCases, selectedIds]);

  const targetCasesForToolbar = selectedCases.length > 0 ? selectedCases : filteredCases;

  const openModal = (tc?: SavedTestCase) => {
    if (tc) {
      setEditingCase(tc);
      setCaseCode(tc.caseCode);
      setTitle(tc.title);
      setProjectId(tc.projectId);
      setFolderId(tc.folderId || '');
      setWebsiteUrl(tc.websiteUrl);
      setCategory(tc.category);
      setPriority(tc.priority);
      setObjective(tc.objective);
      setPreconditions(tc.preconditions);
      setStepsText(tc.steps.join('\n'));
      setExpectedResult(tc.expectedResult);
    } else {
      const nextNum = testCases.length + 1;
      setEditingCase(null);
      setCaseCode(`TC-${String(nextNum).padStart(3, '0')}`);
      setTitle('');
      const fallbackProj = projects[0];
      setProjectId(fallbackProj?.id || '');
      setFolderId(
        selectedFolderFilter !== '__all__' && selectedFolderFilter !== '__unfiled__'
          ? selectedFolderFilter
          : ''
      );
      setWebsiteUrl(fallbackProj?.baseUrl || 'https://');
      setCategory('Positive');
      setPriority('High');
      setObjective('');
      setPreconditions('');
      setStepsText('Open https://example.com\nVerify page heading is visible');
      setExpectedResult('');
    }
    setEditModalOpen(true);
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !websiteUrl.trim()) return;
    const steps = stepsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    onSaveTestCase({
      id: editingCase?.id,
      caseCode: caseCode.trim() || `TC-${String(testCases.length + 1).padStart(3, '0')}`,
      projectId: projectId || projects[0]?.id || '',
      folderId: folderId || null,
      title: title.trim(),
      category,
      priority,
      objective: objective.trim() || title.trim(),
      preconditions: preconditions.trim() || `Browser navigates to ${websiteUrl.trim()}`,
      testData: editingCase?.testData || {},
      steps: steps.length > 0 ? steps : [`Open ${websiteUrl.trim()}`],
      expectedResult: expectedResult.trim() || 'Expected behavior renders cleanly without errors.',
      assertions: editingCase?.assertions || [],
      groundedElements: editingCase?.groundedElements || [],
      websiteUrl: websiteUrl.trim(),
      browser: editingCase?.browser || singleBrowser,
      browsers: editingCase?.browsers || [singleBrowser],
      executionStrategy: editingCase?.executionStrategy || 'Individual',
      executionMode: editingCase?.executionMode || browserMode,
      engine: editingCase?.engine || 'playwright-cli',
      aiAgentId: editingCase?.aiAgentId,
      mcpServerId: editingCase?.mcpServerId,
      cliSkillId: editingCase?.cliSkillId,
      timeoutMs: editingCase?.timeoutMs,
      maxRetries: editingCase?.maxRetries,
      source: editingCase?.source || 'Manual',
      reaEvidenceIds: editingCase?.reaEvidenceIds,
      lastStatus: editingCase?.lastStatus,
      lastExecutedAt: editingCase?.lastExecutedAt,
      lastRunId: editingCase?.lastRunId,
    });
    setEditModalOpen(false);
  };

  const confirmAndRunBatch = async (
    targetList: SavedTestCase[],
    mode: BatchExecutionMode,
    browsers: BrowserType[],
    label: string
  ) => {
    if (targetList.length === 0) return;
    const totalExecs = targetList.length * browsers.length;
    const ok = await confirm({
      title: label,
      message: `Execute ${targetList.length} test case(s) across ${browsers.join(', ')} (${totalExecs} total run${totalExecs === 1 ? '' : 's'}) in ${mode === 'parallel' ? 'Parallel' : 'One-by-One Sequential'} · ${browserMode} mode?`,
      confirmLabel: `Run (${totalExecs})`,
      variant: 'primary',
    });
    if (!ok) return;
    await onRunBatchTestCases(targetList, mode, browsers, browserMode, label);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">Test Cases</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Saved REA &amp; manual test cases with detailed steps. Run them parallel in 3 browsers, one by one, or standalone, and track execution history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && (
            <Button
              size="sm"
              variant="danger"
              data-has-confirm="true"
              onClick={async () => {
                const ok = await confirm({
                  title: `Delete ${selectedIds.length} Test Case(s)`,
                  message: `Permanently delete ${selectedIds.length} selected test case(s)?`,
                  confirmLabel: `Delete (${selectedIds.length})`,
                  variant: 'danger',
                });
                if (!ok) return;
                onDeleteTestCases(selectedIds);
                setSelectedIds([]);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected ({selectedIds.length})
            </Button>
          )}
          <Button variant="secondary" onClick={onOpenReaGenerator}>
            <Sparkles className="h-4 w-4 text-[#635BFF]" />
            Generate with REA
          </Button>
          <Button onClick={() => openModal()} disabled={projects.length === 0}>
            <Plus className="h-4 w-4" />
            New Test Case
          </Button>
        </div>
      </div>

      {governancePolicy?.mode !== 'local-only' &&
        !isLlmConfigured(llmConfig) &&
        testCases.some((tc) => tc.steps.length > 0) && (
          <LlmRequiredBanner
            message="LLM is not configured in Settings. Configure an AI provider and model to run prompt/step-based Test Cases."
            onConfigureLlm={onConfigureLlm}
          />
        )}

      {/* Execution & Filter Toolbar */}
      {testCases.length > 0 && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
                <input
                  type="checkbox"
                  checked={
                    filteredCases.length > 0 &&
                    filteredCases.every((tc) => selectedIds.includes(tc.id))
                  }
                  onChange={(e) =>
                    setSelectedIds(e.target.checked ? filteredCases.map((tc) => tc.id) : [])
                  }
                  className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                />
                <span>
                  {selectedIds.length > 0
                    ? `${selectedIds.length} selected`
                    : `All ${filteredCases.length} case(s)`}
                </span>
              </label>

              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={localSearch}
                  onChange={(e) => setLocalSearch(e.target.value)}
                  placeholder="Search test cases or steps..."
                  className="w-full h-8 pl-8 pr-3 rounded-[8px] border border-[#E5E7EB] text-xs text-[#111827] focus:outline-none focus:border-[#635BFF]"
                />
              </div>

              {projects.length > 1 && (
                <select
                  className={`${selectClass} h-8 text-xs w-auto`}
                  value={projectFilter}
                  onChange={(e) => setProjectFilter(e.target.value)}
                >
                  <option value="">All Projects</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['All', ...CATEGORY_OPTIONS] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium border cursor-pointer transition-colors ${
                    categoryFilter === cat
                      ? 'bg-[#635BFF]/10 border-[#635BFF]/40 text-[#635BFF]'
                      : 'bg-[#F8FAFC] border-[#E5E7EB] text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Browser Mode + 3 Run Strategies right from Test Cases */}
          <div className="pt-3 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="inline-flex items-center gap-1.5">
                <Monitor className="h-3.5 w-3.5 text-[#64748B]" />
                <span className="text-[#64748B]">Single Browser:</span>
                <select
                  className={`${selectClass} h-8 text-xs w-auto`}
                  value={singleBrowser}
                  onChange={(e) => setSingleBrowser(e.target.value as BrowserType)}
                >
                  {ALL_BROWSERS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div className="inline-flex items-center gap-1 rounded-[8px] bg-[#F8FAFC] border border-[#E5E7EB] p-0.5">
                {(['Headless', 'Headed'] as ExecutionMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBrowserMode(m)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] text-[11px] font-medium cursor-pointer transition-colors ${
                      browserMode === m
                        ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
                        : 'text-[#64748B] hover:text-[#111827]'
                    }`}
                  >
                    {m === 'Headless' ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                disabled={targetCasesForToolbar.length === 0}
                onClick={() =>
                  void confirmAndRunBatch(
                    targetCasesForToolbar,
                    'parallel',
                    ALL_BROWSERS,
                    `Test Cases Parallel (3 Browsers · ${targetCasesForToolbar.length} case${targetCasesForToolbar.length === 1 ? '' : 's'})`
                  )
                }
              >
                <Layers className="h-3.5 w-3.5" />
                Run 3 Browsers Parallel ({targetCasesForToolbar.length})
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={targetCasesForToolbar.length === 0}
                onClick={() =>
                  void confirmAndRunBatch(
                    targetCasesForToolbar,
                    'sequential',
                    [singleBrowser],
                    `Test Cases One by One (${singleBrowser} · ${targetCasesForToolbar.length} case${targetCasesForToolbar.length === 1 ? '' : 's'})`
                  )
                }
              >
                <ListOrdered className="h-3.5 w-3.5" />
                Run One by One ({singleBrowser})
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={targetCasesForToolbar.length === 0}
                onClick={() => {
                  const first = targetCasesForToolbar[0];
                  if (first) void onRunSingleTestCase(first, singleBrowser, browserMode);
                }}
              >
                <Play className="h-3.5 w-3.5" />
                Run Single ({singleBrowser})
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Main Folder Sidebar + Test Cases List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 xl:col-span-3">
          <TestCaseFolderSidebar
            folders={folders}
            testCases={testCases}
            selectedFolderFilter={selectedFolderFilter}
            onSelectFolderFilter={(next) => {
              setSelectedFolderFilter(next);
              setSelectedIds([]);
            }}
            onSaveFolder={onSaveFolder}
            onDeleteFolder={onDeleteFolder}
          />
        </div>

        <div className="lg:col-span-8 xl:col-span-9 space-y-3">
          {selectedIds.length > 0 && folders.length > 0 && (
            <div className="bg-[#EEF2FF]/70 border border-[#C7D2FE] rounded-[10px] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#312E81]">
                Move {selectedIds.length} selected test case(s) to folder:
              </span>
              <select
                className={`${selectClass} h-8 text-xs w-auto bg-white`}
                defaultValue=""
                onChange={(e) => {
                  const target = e.target.value;
                  if (!target) return;
                  const nextFolderId = target === '__unfiled__' ? null : target;
                  for (const tc of selectedCases) {
                    onSaveTestCase({ ...tc, folderId: nextFolderId });
                  }
                  e.target.value = '';
                }}
              >
                <option value="" disabled>
                  Choose destination folder...
                </option>
                <option value="__unfiled__">Unfiled (No Folder)</option>
                {folderOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.path}
                  </option>
                ))}
              </select>
            </div>
          )}

          {testCases.length === 0 ? (
            <EmptyState
              icon={ListChecks}
              message="No saved test cases yet. Generate grounded test cases with REA + AI and save them into a folder, or create a manual test case."
              actionLabel="Generate Test Cases with REA"
              onAction={onOpenReaGenerator}
            />
          ) : filteredCases.length === 0 ? (
            <EmptyState
              icon={Search}
              message="No test cases in this folder match your search or filter."
            />
          ) : (
            <div className="space-y-3">
              {filteredCases.map((tc) => {
                const expanded = Boolean(expandedIds[tc.id]);
                const project = projects.find((p) => p.id === tc.projectId);
                const folderLabel = tc.folderId ? folderPathMap.get(tc.folderId) : null;
                const matchingRuns = runs.filter((r) => r.testId === tc.id);
                const latestRun = matchingRuns[0] || null;

                return (
                  <div
                    key={tc.id}
                    data-test-case-id={tc.id}
                    className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden shadow-2xs"
                  >
                    <div className="px-4 py-3.5 flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          aria-label={`Select test case ${tc.caseCode}`}
                          checked={selectedIds.includes(tc.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, tc.id]
                                : prev.filter((id) => id !== tc.id)
                            )
                          }
                          className="h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0 mt-1"
                        />

                        <button
                          type="button"
                          onClick={() => toggleExpand(tc.id)}
                          className="mt-0.5 p-0.5 text-[#64748B] hover:text-[#111827] cursor-pointer"
                          aria-label={expanded ? 'Collapse details' : 'Expand details'}
                        >
                          {expanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-[#EEF2FF] text-[#4338CA]">
                              {tc.caseCode}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E5E7EB] text-[#334155]">
                              <Folder className="h-3 w-3 text-[#635BFF]" />
                              {folderLabel || 'Unfiled'}
                            </span>
                            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded ${getCategoryBadgeClass(tc.category)}`}>
                              {tc.category}
                            </span>
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#FEF3C7] text-[#92400E]">
                              {tc.priority}
                            </span>
                            {tc.source === 'REA + AI' && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]">
                                <Cpu className="h-3 w-3" />
                                REA + AI
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleExpand(tc.id)}
                              className="text-sm font-semibold text-[#111827] hover:text-[#635BFF] text-left cursor-pointer"
                            >
                              {tc.title}
                            </button>
                          </div>

                          <p className="text-xs text-[#475569]">{tc.objective}</p>

                          <div className="text-[11px] text-[#64748B] flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                            <span className="inline-flex items-center gap-1">
                              <Globe className="h-3 w-3 text-[#635BFF]" />
                              <span className="font-mono truncate max-w-[260px]">{tc.websiteUrl}</span>
                            </span>
                            {project && <span>Project: {project.name}</span>}
                            <span>{tc.steps.length} step(s)</span>
                            <span>{matchingRuns.length} execution(s)</span>
                            {tc.lastExecutedAt ? (
                              <LiveTimestamp iso={tc.lastExecutedAt} prefix="Last run:" />
                            ) : (
                              <LiveTimestamp iso={tc.createdAt} prefix="Saved:" />
                            )}
                          </div>
                        </div>
                      </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {tc.lastStatus && <StatusBadge status={tc.lastStatus} />}
                    <Button
                      size="sm"
                      onClick={() =>
                        void confirmAndRunBatch(
                          [tc],
                          'parallel',
                          ALL_BROWSERS,
                          `${tc.caseCode} · 3-Browser Parallel`
                        )
                      }
                      title="Run this test case simultaneously in Chromium, Firefox, and WebKit"
                    >
                      <Layers className="h-3.5 w-3.5" />
                      3 Browsers Parallel
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void confirmAndRunBatch(
                          [tc],
                          'sequential',
                          ALL_BROWSERS,
                          `${tc.caseCode} · One by One (3 Browsers)`
                        )
                      }
                      title="Run this test case one browser after another across Chromium, Firefox, WebKit"
                    >
                      <ListOrdered className="h-3.5 w-3.5" />
                      One by One
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void onRunSingleTestCase(tc, singleBrowser, browserMode)}
                      title={`Run single test on ${singleBrowser} (${browserMode})`}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Single ({singleBrowser})
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openModal(tc)} title="Edit test case" aria-label={`Edit ${tc.caseCode}`}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-has-confirm="true"
                      className="hover:text-[#EF4444]"
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Delete Test Case ${tc.caseCode}`,
                          message: `Delete test case "${tc.title}"?`,
                          confirmLabel: 'Delete Case',
                          variant: 'danger',
                        });
                        if (!ok) return;
                        onDeleteTestCases([tc.id]);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Expanded Detailed Steps + Grounded REA Evidence + Per-Case Execution History */}
                {expanded && (
                  <div className="border-t border-[#E5E7EB] bg-[#F8FAFC]/70 px-5 py-4 space-y-4 text-xs">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="space-y-2.5 bg-white border border-[#E5E7EB] rounded-[10px] p-3.5">
                        <h3 className="font-semibold text-[#111827] flex items-center gap-1.5">
                          <ListChecks className="h-4 w-4 text-[#635BFF]" />
                          Detailed Test Case Specification &amp; Steps
                        </h3>
                        <p className="text-[#475569]">
                          <strong className="text-[#111827]">Preconditions:</strong> {tc.preconditions}
                        </p>
                        <div>
                          <strong className="text-[#111827] block mb-1">Steps:</strong>
                          <ol className="list-decimal list-inside space-y-1 text-[#334155]">
                            {tc.steps.map((step, idx) => (
                              <li key={idx} className="leading-relaxed">
                                {step}
                              </li>
                            ))}
                          </ol>
                        </div>
                        <p className="text-[#15803D]">
                          <strong>Expected Result:</strong> {tc.expectedResult}
                        </p>
                        {Object.keys(tc.testData || {}).length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="font-semibold text-[#111827]">Test Data:</span>
                            {Object.entries(tc.testData).map(([k, v]) => (
                              <code
                                key={k}
                                className="px-2 py-0.5 rounded bg-[#F1F5F9] text-[11px] text-[#334155]"
                              >
                                {k}={typeof v === 'string' ? v : JSON.stringify(v)}
                              </code>
                            ))}
                          </div>
                        )}
                        {tc.groundedElements.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <ShieldCheck className="h-3.5 w-3.5 text-[#635BFF]" />
                            <span className="font-semibold text-[#111827]">Grounded REA Elements:</span>
                            {tc.groundedElements.map((el, i) => (
                              <code
                                key={i}
                                className="px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[10px] text-[#4338CA]"
                              >
                                {el}
                              </code>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2.5 bg-white border border-[#E5E7EB] rounded-[10px] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-semibold text-[#111827] flex items-center gap-1.5">
                            <Clock className="h-4 w-4 text-[#635BFF]" />
                            Execution History ({matchingRuns.length})
                          </h3>
                          {latestRun && (
                            <button
                              type="button"
                              onClick={onOpenTestRuns}
                              className="text-[11px] text-[#635BFF] hover:underline cursor-pointer"
                            >
                              Open in Test Runs →
                            </button>
                          )}
                        </div>

                        {matchingRuns.length === 0 ? (
                          <p className="text-[#64748B] py-4 text-center">
                            No executions recorded for this test case yet. Click <strong>3 Browsers Parallel</strong>,{' '}
                            <strong>One by One</strong>, or <strong>Single</strong> to run it.
                          </p>
                        ) : (
                          <div className="divide-y divide-[#E5E7EB] max-h-60 overflow-y-auto">
                            {matchingRuns.map((run) => {
                              const stepsPassed = (run.steps || []).filter((s) => s.status === 'Passed').length;
                              return (
                                <div
                                  key={run.id}
                                  className="py-2 flex flex-wrap items-center justify-between gap-2"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <StatusBadge status={run.status} />
                                      <span className="font-medium text-[#111827]">
                                        {run.browser} · {run.executionMode}
                                      </span>
                                      <span className="text-[11px] text-[#64748B]">
                                        {stepsPassed}/{run.steps?.length || 0} steps ·{' '}
                                        {formatDuration(run.durationMs)}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-[#64748B] flex flex-wrap items-center gap-2">
                                      <LiveTimestamp iso={run.startedAt} prefix="Started:" />
                                      {run.completedAt && (
                                        <span title={formatDateTime(run.completedAt)}>
                                          · Ended {formatDateTime(run.completedAt)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => onOpenRun(run.id)}
                                    >
                                      <ExternalLink className="h-3.5 w-3.5" />
                                      View
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => onViewReport({ runId: run.id })}
                                    >
                                      <FileBarChart2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
        </div>
      </div>

      {/* Recent Execution History Across Saved Test Cases */}
      {(caseRuns.length > 0 || caseBatches.length > 0) && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#111827]">
                Test Case Execution History ({caseRuns.length} run{caseRuns.length === 1 ? '' : 's'})
              </h2>
              <p className="text-xs text-[#64748B]">
                Recent standalone, one-by-one, and 3-browser parallel runs executed from Test Cases.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={onOpenTestRuns}>
              View Full History in Test Runs
            </Button>
          </div>

          <div className="divide-y divide-[#E5E7EB]">
            {caseRuns.slice(0, 8).map((run) => (
              <div
                key={run.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onOpenRun(run.id)}
                  className="text-left min-w-0 flex-1 cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[#111827] truncate">
                      {run.testName}
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      {run.browser} ({run.executionMode}) · {formatDuration(run.durationMs)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#64748B] flex flex-wrap items-center gap-2 mt-0.5">
                    <LiveTimestamp iso={run.startedAt} prefix="Started:" />
                    {run.completedAt && (
                      <span>· Completed: {formatDateTime(run.completedAt)}</span>
                    )}
                  </div>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={run.status} />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onViewReport({ runId: run.id })}
                  >
                    <FileBarChart2 className="h-3.5 w-3.5" />
                    Report
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create / Edit Test Case Modal */}
      <Modal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title={editingCase ? `Edit Test Case ${editingCase.caseCode}` : 'Create Test Case'}
        description="Save detailed steps and expected behavior so you can run it across 3 browsers."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveModal} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Case Code" required>
              <input
                className={`${inputClass} font-mono`}
                value={caseCode}
                onChange={(e) => setCaseCode(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Category">
              <select
                className={selectClass}
                value={category}
                onChange={(e) => setCategory(e.target.value as TestCaseCategory)}
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Priority">
              <select
                className={selectClass}
                value={priority}
                onChange={(e) => setPriority(e.target.value as TestCasePriority)}
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Title" required>
              <input
                className={inputClass}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Valid login flow"
                required
              />
            </FormField>
            <FormField label="Project">
              <select
                className={selectClass}
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  const proj = projects.find((p) => p.id === e.target.value);
                  if (proj && !editingCase) setWebsiteUrl(proj.baseUrl);
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <FormField label="Folder / Subfolder" hint="Organize this test case into a folder or nested subfolder.">
            <select
              aria-label="Folder / Subfolder"
              className={selectClass}
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
            >
              <option value="">Unfiled (Root)</option>
              {folderOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.path}
                </option>
              ))}
            </select>
          </FormField>

          <FormField label="Website URL" required>
            <input
              type="url"
              className={inputClass}
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              required
            />
          </FormField>

          <FormField label="Objective">
            <input
              className={inputClass}
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="What this test case verifies"
            />
          </FormField>

          <FormField label="Preconditions">
            <input
              className={inputClass}
              value={preconditions}
              onChange={(e) => setPreconditions(e.target.value)}
              placeholder="Required starting state"
            />
          </FormField>

          <FormField label="Detailed Steps (one action per line)" required>
            <textarea
              className={`${textareaClass} min-h-[110px] font-mono text-xs`}
              value={stepsText}
              onChange={(e) => setStepsText(e.target.value)}
              required
            />
          </FormField>

          <FormField label="Expected Result">
            <input
              className={inputClass}
              value={expectedResult}
              onChange={(e) => setExpectedResult(e.target.value)}
              placeholder="Dashboard is visible without console errors"
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E5E7EB]">
            <Button variant="secondary" onClick={() => setEditModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">
              <CheckCircle2 className="h-4 w-4" />
              Save Test Case
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
