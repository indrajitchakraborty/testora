import React, { useMemo, useState } from 'react';
import {
  Boxes,
  Check,
  ChevronDown,
  ChevronRight,
  FileBarChart2,
  Globe,
  Layers,
  ListOrdered,
  Monitor,
  Pencil,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  BatchExecutionMode,
  BrowserType,
  ExecutionMode,
  GovernancePolicy,
  LlmConfig,
  SavedTestCase,
  SuiteRunStrategy,
  TestCaseFolder,
  WebBatchRun,
  WebProject,
  WebTest,
  WebTestSuite,
} from '../../types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { LiveTimestamp } from '../ui/LiveTimestamp';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { isLlmConfigured, LlmRequiredBanner } from '../shared/LlmRequiredModal';
import { savedTestCaseToRunnableWebTest } from './WebTestCasesView';
import {
  buildFolderPathMap,
  buildHierarchicalFolderOptions,
  getFolderDescendantIds,
} from './TestCaseFolderTree';
import { FormField, inputClass, selectClass, textareaClass } from '../ui/FormControls';

const ALL_BROWSERS: BrowserType[] = ['Chromium', 'Firefox', 'WebKit'];

interface WebTestSuitesViewProps {
  suites: WebTestSuite[];
  projects: WebProject[];
  tests: WebTest[];
  testCases?: SavedTestCase[];
  folders?: TestCaseFolder[];
  batchRuns: WebBatchRun[];
  defaultBrowser: BrowserType;
  defaultMode: ExecutionMode;
  searchQuery: string;
  llmConfig?: LlmConfig;
  governancePolicy?: GovernancePolicy;
  onConfigureLlm?: () => void;
  onSaveSuite: (
    draft: Omit<WebTestSuite, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => WebTestSuite;
  onDeleteSuites: (ids: string[]) => void;
  onRunSuite: (suite: WebTestSuite) => void | Promise<void>;
  onViewSuiteReport: (batchId: string) => void;
  onCreateNewTest?: () => void;
  onNotify: (title: string, variant: 'info' | 'success' | 'error' | 'warning', desc?: string) => void;
}

export const WebTestSuitesView: React.FC<WebTestSuitesViewProps> = ({
  suites,
  projects,
  testCases = [],
  folders = [],
  batchRuns,
  defaultBrowser,
  defaultMode,
  searchQuery,
  llmConfig,
  governancePolicy,
  onConfigureLlm,
  onSaveSuite,
  onDeleteSuites,
  onRunSuite,
  onViewSuiteReport,
  onCreateNewTest,
  onNotify,
}) => {
  const confirm = useConfirm();

  const [selectedSuiteIds, setSelectedSuiteIds] = useState<string[]>([]);
  const [expandedSuites, setExpandedSuites] = useState<Record<string, boolean>>({});
  const [selectedSuiteTestsMap, setSelectedSuiteTestsMap] = useState<Record<string, string[]>>({});

  // Simple Create / Edit Suite Modal (just Name & Description — no worker config!)
  const [suiteModalOpen, setSuiteModalOpen] = useState(false);
  const [editingSuite, setEditingSuite] = useState<WebTestSuite | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  // Add Multiple Test Cases Modal (ONLY shows available Test Cases from the Test Cases module!)
  const [addTestsSuiteId, setAddTestsSuiteId] = useState<string | null>(null);
  const [pickerTestIds, setPickerTestIds] = useState<string[]>([]);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerProjectId, setPickerProjectId] = useState('');
  const [pickerFolderFilter, setPickerFolderFilter] = useState<string>('__all__');

  const testCaseMap = useMemo(() => new Map(testCases.map((tc) => [tc.id, tc])), [testCases]);
  const folderPathMap = useMemo(() => buildFolderPathMap(folders), [folders]);
  const folderOptions = useMemo(() => buildHierarchicalFolderOptions(folders), [folders]);

  const allAvailableTests = useMemo<WebTest[]>(() => {
    // Strictly show ONLY available Test Cases from the Test Cases section (never old/history WebTests)
    return testCases.map(savedTestCaseToRunnableWebTest);
  }, [testCases]);

  const filteredSuites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return suites;
    return suites.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
    );
  }, [suites, searchQuery]);

  const getEffectiveStrategy = (suite: WebTestSuite): SuiteRunStrategy => {
    if (suite.runStrategy) return suite.runStrategy;
    if (suite.executionMode === 'sequential') return 'sequential';
    if (suite.browsers && suite.browsers.length > 1) return 'parallel';
    return 'parallel';
  };

  const getEffectiveBrowsers = (suite: WebTestSuite): BrowserType[] => {
    const strategy = getEffectiveStrategy(suite);
    if (strategy === 'standalone') {
      return [suite.browser || defaultBrowser];
    }
    if (suite.browsers && suite.browsers.length > 0) {
      return suite.browsers;
    }
    return ALL_BROWSERS;
  };

  const openSuiteModal = (suite?: WebTestSuite) => {
    setEditingSuite(suite || null);
    setName(suite?.name || '');
    setDescription(suite?.description || '');
    setSuiteModalOpen(true);
  };

  const handleSaveSuiteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const saved = onSaveSuite({
      id: editingSuite?.id,
      name: name.trim(),
      description: description.trim(),
      projectId: editingSuite?.projectId,
      testIds: editingSuite?.testIds || [],
      runStrategy: editingSuite?.runStrategy || 'parallel',
      browser: editingSuite?.browser || defaultBrowser,
      browsers: editingSuite?.browsers?.length ? editingSuite.browsers : ALL_BROWSERS,
      browserMode: editingSuite?.browserMode || defaultMode,
      executionMode: editingSuite?.executionMode || 'parallel',
      concurrency: 6,
      useReaAnalysis: editingSuite?.useReaAnalysis ?? true,
      lastBatchId: editingSuite?.lastBatchId,
      lastStatus: editingSuite?.lastStatus,
      lastExecutedAt: editingSuite?.lastExecutedAt,
    });
    setExpandedSuites((prev) => ({ ...prev, [saved.id]: true }));
    setSuiteModalOpen(false);
  };

  const openAddTestsModal = (suite: WebTestSuite) => {
    setAddTestsSuiteId(suite.id);
    const validIds = new Set(allAvailableTests.map((t) => t.id));
    setPickerTestIds(
      Array.from(new Set((suite.testIds || []).filter((id) => validIds.has(id))))
    );
    setPickerSearch('');
    setPickerProjectId('');
    setPickerFolderFilter('__all__');
  };

  const handleSavePickedTests = (e: React.FormEvent) => {
    e.preventDefault();
    const targetSuite = suites.find((s) => s.id === addTestsSuiteId);
    if (!targetSuite) return;
    const validIds = new Set(allAvailableTests.map((t) => t.id));
    const uniqueCleanIds = Array.from(new Set(pickerTestIds.filter((id) => validIds.has(id))));
    onSaveSuite({
      ...targetSuite,
      testIds: uniqueCleanIds,
    });
    setExpandedSuites((prev) => ({ ...prev, [targetSuite.id]: true }));
    setAddTestsSuiteId(null);
  };

  const handleUpdateSuiteField = (
    suite: WebTestSuite,
    patch: Partial<
      Pick<
        WebTestSuite,
        'runStrategy' | 'browser' | 'browsers' | 'browserMode' | 'executionMode' | 'testIds'
      >
    >
  ) => {
    const nextStrategy = patch.runStrategy ?? getEffectiveStrategy(suite);
    const nextExecutionMode: BatchExecutionMode =
      nextStrategy === 'sequential' ? 'sequential' : 'parallel';
    onSaveSuite({
      ...suite,
      ...patch,
      runStrategy: nextStrategy,
      executionMode: patch.executionMode ?? nextExecutionMode,
      concurrency: nextStrategy === 'sequential' ? 1 : 6,
      useReaAnalysis: suite.useReaAnalysis ?? true,
    });
  };

  const handleToggleBrowserInSuite = (suite: WebTestSuite, targetBrowser: BrowserType) => {
    const strategy = getEffectiveStrategy(suite);
    if (strategy === 'standalone') {
      handleUpdateSuiteField(suite, { browser: targetBrowser, browsers: [targetBrowser] });
      return;
    }
    const current = getEffectiveBrowsers(suite);
    const exists = current.includes(targetBrowser);
    if (exists && current.length === 1) {
      onNotify('Keep at least one browser selected', 'warning');
      return;
    }
    const next = exists
      ? current.filter((b) => b !== targetBrowser)
      : ALL_BROWSERS.filter((b) => b === targetBrowser || current.includes(b));
    handleUpdateSuiteField(suite, {
      browsers: next,
      browser: next[0] || defaultBrowser,
    });
  };

  const handleSingleDeleteSuite = async (suite: WebTestSuite) => {
    const ok = await confirm({
      title: 'Delete Test Suite',
      message: `Delete test suite "${suite.name}"? Your individual saved tests will remain.`,
      details: `${suite.testIds.length} test(s) linked`,
      confirmLabel: 'Delete Suite',
      variant: 'danger',
    });
    if (!ok) return;
    setSelectedSuiteIds((prev) => prev.filter((id) => id !== suite.id));
    onDeleteSuites([suite.id]);
  };

  const handleMultiDeleteSuites = async () => {
    if (selectedSuiteIds.length === 0) return;
    const ok = await confirm({
      title: `Delete ${selectedSuiteIds.length} Test Suite(s)`,
      message: `Permanently delete ${selectedSuiteIds.length} selected test suite(s)?`,
      details: suites
        .filter((s) => selectedSuiteIds.includes(s.id))
        .map((s) => s.name)
        .join(', '),
      confirmLabel: `Delete (${selectedSuiteIds.length})`,
      variant: 'danger',
    });
    if (!ok) return;
    onDeleteSuites(selectedSuiteIds);
    setSelectedSuiteIds([]);
  };

  const handleConfirmRunSuite = async (suite: WebTestSuite) => {
    const suiteTests = suite.testIds
      .map((id) => allAvailableTests.find((t) => t.id === id))
      .filter((t): t is WebTest => Boolean(t));
    if (suiteTests.length === 0) {
      onNotify('Add tests to suite first', 'warning', 'Click "+ Add Tests" under the suite before running.');
      return;
    }
    const strategy = getEffectiveStrategy(suite);
    const activeBrowsers = getEffectiveBrowsers(suite);
    const chosenMode = suite.browserMode || defaultMode;
    const totalRuns = suiteTests.length * activeBrowsers.length;
    const strategyLabel =
      strategy === 'standalone'
        ? `Standalone on ${activeBrowsers[0]}`
        : strategy === 'parallel'
          ? `Parallel (${activeBrowsers.join(' + ')} together)`
          : `Sequential (${activeBrowsers.join(' → ')} one by one)`;

    const ok = await confirm({
      title: `Run Test Suite "${suite.name}"`,
      message: `Run ${suiteTests.length} test(s) across ${activeBrowsers.length} browser(s) (${totalRuns} total run${totalRuns === 1 ? '' : 's'}) in ${strategyLabel} · ${chosenMode} mode, and generate a combined HTML & PDF report?`,
      details: `Tests: ${suiteTests.map((t) => t.name).join(', ')}`,
      confirmLabel: `Run Suite (${totalRuns})`,
      variant: 'primary',
    });
    if (!ok) return;
    await onRunSuite({
      ...suite,
      runStrategy: strategy,
      browser: activeBrowsers[0] || defaultBrowser,
      browsers: activeBrowsers,
      browserMode: chosenMode,
      executionMode: strategy === 'sequential' ? 'sequential' : 'parallel',
      concurrency: strategy === 'sequential' ? 1 : Math.min(totalRuns, 6),
    });
  };

  const pickerFilteredTests = allAvailableTests.filter((t) => {
    const tc = testCaseMap.get(t.id);
    if (pickerFolderFilter === '__unfiled__') {
      if (tc?.folderId) return false;
    } else if (pickerFolderFilter !== '__all__') {
      const allowedFolderIds = getFolderDescendantIds(pickerFolderFilter, folders);
      if (!tc?.folderId || !allowedFolderIds.has(tc.folderId)) return false;
    }
    const matchesProject = !pickerProjectId || t.projectId === pickerProjectId;
    const matchesSearch =
      !pickerSearch.trim() ||
      t.name.toLowerCase().includes(pickerSearch.toLowerCase()) ||
      t.websiteUrl.toLowerCase().includes(pickerSearch.toLowerCase());
    return matchesProject && matchesSearch;
  });

  const activeAddTestsSuite = suites.find((s) => s.id === addTestsSuiteId) || null;

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">Test Suites</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Create a suite, add multiple tests under it, choose Standalone, Parallel (all 3 browsers together), or Sequential execution, and generate combined reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedSuiteIds.length > 0 && (
            <Button size="sm" variant="danger" data-has-confirm="true" onClick={() => void handleMultiDeleteSuites()}>
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected ({selectedSuiteIds.length})
            </Button>
          )}
          <Button onClick={() => openSuiteModal()}>
            <Plus className="h-4 w-4" />
            Create Test Suite
          </Button>
        </div>
      </div>

      {governancePolicy?.mode !== 'local-only' &&
        llmConfig &&
        onConfigureLlm &&
        !isLlmConfigured(llmConfig) &&
        allAvailableTests.some((t) => t.instructions?.trim()) && (
          <LlmRequiredBanner
            message="LLM is not configured in Settings. Suites containing prompt-based web tests cannot run until you configure an AI provider and model."
            onConfigureLlm={onConfigureLlm}
          />
        )}

      {/* Multi-Select Toolbar */}
      {filteredSuites.length > 0 && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
            <input
              type="checkbox"
              checked={
                filteredSuites.length > 0 &&
                filteredSuites.every((s) => selectedSuiteIds.includes(s.id))
              }
              onChange={(e) =>
                setSelectedSuiteIds(e.target.checked ? filteredSuites.map((s) => s.id) : [])
              }
              className="h-4 w-4 accent-[#635BFF] cursor-pointer"
            />
            <span>
              Select All ({filteredSuites.length} suite{filteredSuites.length === 1 ? '' : 's'})
            </span>
          </label>
          {selectedSuiteIds.length > 0 && (
            <div className="flex items-center gap-3 text-xs">
              <span className="text-[#64748B]">{selectedSuiteIds.length} selected</span>
              <button
                type="button"
                onClick={() => setSelectedSuiteIds([])}
                className="text-[#635BFF] hover:underline cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}

      {/* Suites List */}
      {filteredSuites.length === 0 ? (
        <EmptyState
          icon={Boxes}
          message={
            suites.length === 0
              ? 'No test suites created yet. Create a test suite, add multiple tests under it, and run across 1 or all 3 browsers.'
              : 'No test suites match your search.'
          }
          actionLabel={suites.length === 0 ? 'Create Test Suite' : undefined}
          onAction={suites.length === 0 ? () => openSuiteModal() : undefined}
        />
      ) : (
        <div className="space-y-4">
          {filteredSuites.map((suite) => {
            const suiteTests = Array.from(new Set(suite.testIds))
              .map((id) => allAvailableTests.find((t) => t.id === id))
              .filter((t): t is WebTest => Boolean(t));
            const linkedBatch = suite.lastBatchId
              ? batchRuns.find((b) => b.id === suite.lastBatchId)
              : undefined;
            const isExpanded = expandedSuites[suite.id] ?? true;
            const isSelected = selectedSuiteIds.includes(suite.id);
            const checkedInSuite = selectedSuiteTestsMap[suite.id] || [];

            const strategy = getEffectiveStrategy(suite);
            const activeBrowsers = getEffectiveBrowsers(suite);
            const totalPlannedRuns = suiteTests.length * activeBrowsers.length;

            return (
              <div
                key={suite.id}
                className={`bg-white border rounded-[12px] overflow-hidden transition-colors ${
                  isSelected ? 'border-[#635BFF]' : 'border-[#E5E7EB]'
                }`}
              >
                {/* Suite Header */}
                <div className="p-4 sm:px-5 flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      aria-label={`Select suite ${suite.name}`}
                      checked={isSelected}
                      onChange={(e) =>
                        setSelectedSuiteIds((prev) =>
                          e.target.checked
                            ? [...prev, suite.id]
                            : prev.filter((id) => id !== suite.id)
                        )
                      }
                      className="mt-1 h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSuites((prev) => ({ ...prev, [suite.id]: !isExpanded }))
                          }
                          className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#111827] hover:text-[#635BFF] cursor-pointer text-left"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 text-[#64748B] shrink-0" />
                          ) : (
                            <ChevronRight className="h-4 w-4 text-[#64748B] shrink-0" />
                          )}
                          <span>{suite.name}</span>
                        </button>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#635BFF]/10 text-[#635BFF]">
                          {suiteTests.length} test{suiteTests.length === 1 ? '' : 's'}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F1F5F9] text-[#334155]">
                          {strategy === 'standalone' ? (
                            <>
                              <Monitor className="h-3 w-3 text-[#635BFF]" />
                              Standalone · {activeBrowsers[0]}
                            </>
                          ) : strategy === 'parallel' ? (
                            <>
                              <Layers className="h-3 w-3 text-[#635BFF]" />
                              Parallel · {activeBrowsers.join(', ')}
                            </>
                          ) : (
                            <>
                              <ListOrdered className="h-3 w-3 text-[#3B82F6]" />
                              Sequential · {activeBrowsers.join(', ')}
                            </>
                          )}
                        </span>
                        {suite.lastStatus && <StatusBadge status={suite.lastStatus} />}
                      </div>

                      {suite.description && (
                        <p className="text-xs text-[#64748B]">{suite.description}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
                        <LiveTimestamp iso={suite.createdAt} prefix="Created:" />
                        <LiveTimestamp iso={suite.updatedAt} prefix="Updated:" />
                        <LiveTimestamp iso={suite.lastExecutedAt} prefix="Last Run:" />
                      </div>
                    </div>
                  </div>

                  {/* Suite Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openAddTestsModal(suite)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Tests
                    </Button>
                    <Button
                      size="sm"
                      data-has-confirm="true"
                      disabled={suiteTests.length === 0}
                      onClick={() => void handleConfirmRunSuite(suite)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Run Suite{totalPlannedRuns > 0 ? ` (${totalPlannedRuns})` : ''}
                    </Button>
                    {linkedBatch && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onViewSuiteReport(linkedBatch.id)}
                      >
                        <FileBarChart2 className="h-3.5 w-3.5" />
                        Report
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => openSuiteModal(suite)}
                      aria-label="Edit Suite"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-has-confirm="true"
                      className="hover:text-[#EF4444]"
                      onClick={() => void handleSingleDeleteSuite(suite)}
                      aria-label="Delete Suite"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Friendly Browser & Run Strategy Bar right under Suite */}
                <div className="px-4 sm:px-5 py-3 border-t border-[#E5E7EB] bg-[#F8FAFC]/80 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {/* Run Strategy Selector */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-[#111827]">Run Mode:</span>
                      <div className="inline-flex items-center bg-white border border-[#E5E7EB] rounded-[9px] p-0.5">
                        {(
                          [
                            { id: 'parallel', label: 'Parallel (Together)', icon: Layers },
                            { id: 'sequential', label: 'Sequential (One by One)', icon: ListOrdered },
                            { id: 'standalone', label: 'Standalone (1 Browser)', icon: Monitor },
                          ] as const
                        ).map((opt) => {
                          const Icon = opt.icon;
                          const active = strategy === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                handleUpdateSuiteField(suite, {
                                  runStrategy: opt.id,
                                  executionMode: opt.id === 'sequential' ? 'sequential' : 'parallel',
                                  browsers:
                                    opt.id === 'standalone'
                                      ? [suite.browser || activeBrowsers[0] || defaultBrowser]
                                      : suite.browsers && suite.browsers.length > 0
                                        ? suite.browsers
                                        : ALL_BROWSERS,
                                })
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] text-xs font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#635BFF] text-white shadow-2xs'
                                  : 'text-[#64748B] hover:text-[#111827]'
                              }`}
                            >
                              <Icon className="h-3.5 w-3.5" />
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Window Mode */}
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[#111827]">Window:</span>
                      <select
                        className="h-8 px-2.5 rounded-[8px] border border-[#E5E7EB] bg-white text-xs text-[#111827] cursor-pointer focus:outline-none focus:border-[#635BFF]"
                        value={suite.browserMode || defaultMode}
                        onChange={(e) =>
                          handleUpdateSuiteField(suite, {
                            browserMode: e.target.value as ExecutionMode,
                          })
                        }
                      >
                        <option value="Headless">Headless (Fast Background)</option>
                        <option value="Headed">Headed (Visible Browser)</option>
                      </select>
                    </div>
                  </div>

                  {/* Browser Picker Row */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#111827]">
                        <Globe className="h-3.5 w-3.5 text-[#635BFF]" />
                        {strategy === 'standalone' ? 'Choose Browser:' : 'Browsers:'}
                      </span>

                      {ALL_BROWSERS.map((b) => {
                        const checked = activeBrowsers.includes(b);
                        return (
                          <button
                            key={b}
                            type="button"
                            onClick={() => handleToggleBrowserInSuite(suite, b)}
                            className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[8px] border text-xs font-medium transition-all cursor-pointer ${
                              checked
                                ? 'bg-[#635BFF]/10 border-[#635BFF] text-[#635BFF]'
                                : 'bg-white border-[#E5E7EB] text-[#64748B] hover:text-[#111827]'
                            }`}
                          >
                            {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
                            <span>{b}</span>
                          </button>
                        );
                      })}

                      {strategy !== 'standalone' && activeBrowsers.length < 3 && (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateSuiteField(suite, { browsers: ALL_BROWSERS })
                          }
                          className="text-xs font-medium text-[#635BFF] hover:underline cursor-pointer ml-1"
                        >
                          Select All 3 Browsers
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      {suiteTests.length > 0 && (
                        <span className="text-[11px] text-[#64748B]">
                          {suiteTests.length} test{suiteTests.length === 1 ? '' : 's'} ×{' '}
                          {activeBrowsers.length} browser{activeBrowsers.length === 1 ? '' : 's'} ={' '}
                          <strong className="text-[#111827]">
                            {totalPlannedRuns} run{totalPlannedRuns === 1 ? '' : 's'}
                          </strong>
                        </span>
                      )}

                      {checkedInSuite.length > 0 && (
                        <Button
                          size="sm"
                          variant="danger"
                          data-has-confirm="true"
                          onClick={async () => {
                            const ok = await confirm({
                              title: `Remove ${checkedInSuite.length} Test(s) from Suite`,
                              message: `Remove ${checkedInSuite.length} selected test(s) from "${suite.name}"?`,
                              confirmLabel: `Remove (${checkedInSuite.length})`,
                              variant: 'danger',
                            });
                            if (!ok) return;
                            const removeSet = new Set(checkedInSuite);
                            handleUpdateSuiteField(suite, {
                              testIds: suite.testIds.filter((id) => !removeSet.has(id)),
                            });
                            setSelectedSuiteTestsMap((prev) => ({ ...prev, [suite.id]: [] }));
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove Selected ({checkedInSuite.length})
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Tests Under Suite */}
                {isExpanded && (
                  <div className="border-t border-[#E5E7EB] bg-white">
                    {suiteTests.length === 0 ? (
                      <div className="px-5 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#64748B]">
                        <span>
                          No tests added to this suite yet. Click <strong>Add Tests</strong> to add multiple tests and run them across {activeBrowsers.join(', ')}.
                        </span>
                        <Button size="sm" variant="secondary" onClick={() => openAddTestsModal(suite)}>
                          <Plus className="h-3.5 w-3.5" />
                          Add Tests
                        </Button>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-[#E5E7EB] text-[11px] font-medium uppercase tracking-wider text-[#64748B] bg-[#F8FAFC]/50">
                              <th className="px-4 py-2 w-10">
                                <input
                                  type="checkbox"
                                  aria-label={`Select all tests in ${suite.name}`}
                                  checked={
                                    suiteTests.length > 0 &&
                                    suiteTests.every((t) => checkedInSuite.includes(t.id))
                                  }
                                  onChange={(e) =>
                                    setSelectedSuiteTestsMap((prev) => ({
                                      ...prev,
                                      [suite.id]: e.target.checked
                                        ? suiteTests.map((t) => t.id)
                                        : [],
                                    }))
                                  }
                                  className="h-3.5 w-3.5 accent-[#635BFF] cursor-pointer"
                                />
                              </th>
                              <th className="px-3 py-2 w-10">#</th>
                              <th className="px-3 py-2">Test Name</th>
                              <th className="px-3 py-2">Target URL</th>
                              <th className="px-3 py-2">Assertions</th>
                              <th className="px-3 py-2">Last Status</th>
                              <th className="px-3 py-2">Last Executed</th>
                              <th className="px-4 py-2 text-right">Remove</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E7EB] text-[13px]">
                            {suiteTests.map((t, index) => {
                              const assertionCount = (t.assertions || []).filter((a) => a.enabled).length;
                              return (
                                <tr key={t.id} className="hover:bg-[#F8FAFC]">
                                  <td className="px-4 py-2.5">
                                    <input
                                      type="checkbox"
                                      aria-label={`Select ${t.name} in suite`}
                                      checked={checkedInSuite.includes(t.id)}
                                      onChange={(e) =>
                                        setSelectedSuiteTestsMap((prev) => {
                                          const current = prev[suite.id] || [];
                                          return {
                                            ...prev,
                                            [suite.id]: e.target.checked
                                              ? [...current, t.id]
                                              : current.filter((id) => id !== t.id),
                                          };
                                        })
                                      }
                                      className="h-3.5 w-3.5 accent-[#635BFF] cursor-pointer"
                                    />
                                  </td>
                                  <td className="px-3 py-2.5 font-mono text-xs text-[#94A3B8]">
                                    {index + 1}
                                  </td>
                                  <td className="px-3 py-2.5 font-medium text-[#111827]">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span>{t.name}</span>
                                      {(() => {
                                        const tc = testCaseMap.get(t.id);
                                        const folderLabel = tc?.folderId
                                          ? folderPathMap.get(tc.folderId)
                                          : null;
                                        return (
                                          <span className="px-1.5 py-0.5 rounded bg-[#EEF2FF] text-[#4338CA] text-[10px] font-semibold">
                                            {folderLabel || 'Test Case'}
                                          </span>
                                        );
                                      })()}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2.5 font-mono text-xs text-[#64748B] max-w-xs truncate">
                                    {t.websiteUrl}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    {assertionCount > 0 ? (
                                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#635BFF]">
                                        <ShieldCheck className="h-3.5 w-3.5" />
                                        {assertionCount}
                                      </span>
                                    ) : (
                                      <span className="text-xs text-[#94A3B8]">Inline</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    {t.lastStatus ? (
                                      <StatusBadge status={t.lastStatus} />
                                    ) : (
                                      <span className="text-xs text-[#94A3B8]">Not run</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <LiveTimestamp iso={t.lastExecutedAt || t.updatedAt} />
                                  </td>
                                  <td className="px-4 py-2.5 text-right">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      data-has-confirm="true"
                                      className="hover:text-[#EF4444]"
                                      onClick={async () => {
                                        const ok = await confirm({
                                          title: 'Remove Test from Suite',
                                          message: `Remove "${t.name}" from suite "${suite.name}"?`,
                                          confirmLabel: 'Remove',
                                          variant: 'danger',
                                        });
                                        if (!ok) return;
                                        handleUpdateSuiteField(suite, {
                                          testIds: suite.testIds.filter((id) => id !== t.id),
                                        });
                                      }}
                                      aria-label={`Remove ${t.name} from suite`}
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </Button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Simple Create / Edit Test Suite Modal — No Workers Required! */}
      <Modal
        open={suiteModalOpen}
        onClose={() => setSuiteModalOpen(false)}
        title={editingSuite ? 'Edit Test Suite' : 'Create Test Suite'}
        description="Give your suite a name. After creating it, you can add tests and choose browsers right under the suite."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveSuiteSubmit} className="space-y-4">
          <FormField label="Suite Name" required>
            <input
              className={inputClass}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Checkout Regression Suite"
              autoFocus
              required
            />
          </FormField>

          <FormField label="Description" hint="Optional">
            <textarea
              className={textareaClass}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary of what this test suite covers"
            />
          </FormField>

          <div className="flex items-center justify-end gap-2.5 pt-4 mt-2 border-t border-[#E5E7EB]">
            <Button variant="secondary" onClick={() => setSuiteModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">
              {editingSuite ? 'Save Changes' : 'Create Test Suite'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Multiple Tests Under Suite Modal */}
      <Modal
        open={Boolean(activeAddTestsSuite)}
        onClose={() => setAddTestsSuiteId(null)}
        title={
          activeAddTestsSuite
            ? `Add Tests to "${activeAddTestsSuite.name}"`
            : 'Add Tests to Suite'
        }
        description="Select one or more tests to add to this suite."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSavePickedTests} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                className={`${inputClass} pl-8`}
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Search test cases..."
              />
            </div>

            <select
              className={selectClass}
              value={pickerFolderFilter}
              onChange={(e) => setPickerFolderFilter(e.target.value)}
            >
              <option value="__all__">All Folders ({testCases.length})</option>
              <option value="__unfiled__">Unfiled</option>
              {folderOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.path}
                </option>
              ))}
            </select>

            <select
              className={selectClass}
              value={pickerProjectId}
              onChange={(e) => setPickerProjectId(e.target.value)}
            >
              <option value="">All Web Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
            <span className="font-medium text-[#111827]">
              Showing {pickerFilteredTests.length} of {allAvailableTests.length} available Test Case(s) ·{' '}
              <span className="text-[#635BFF]">{pickerTestIds.length} selected</span>
            </span>

            {pickerFilteredTests.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const allSelected = pickerFilteredTests.every((t) =>
                    pickerTestIds.includes(t.id)
                  );
                  if (allSelected) {
                    const removeSet = new Set(pickerFilteredTests.map((t) => t.id));
                    setPickerTestIds((prev) => prev.filter((id) => !removeSet.has(id)));
                  } else {
                    setPickerTestIds((prev) =>
                      Array.from(new Set([...prev, ...pickerFilteredTests.map((t) => t.id)]))
                    );
                  }
                }}
                className="text-[#635BFF] hover:underline cursor-pointer font-medium"
              >
                {pickerFilteredTests.every((t) => pickerTestIds.includes(t.id))
                  ? 'Unselect All'
                  : 'Select All Visible'}
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto border border-[#E5E7EB] rounded-[10px] divide-y divide-[#E5E7EB]">
            {pickerFilteredTests.length === 0 ? (
              <div className="px-4 py-8 text-center space-y-2.5">
                <p className="text-xs text-[#64748B]">
                  {allAvailableTests.length === 0
                    ? 'No test cases saved in Test Cases yet. Generate and save test cases with REA first.'
                    : 'No test cases match your search or folder filter.'}
                </p>
                {allAvailableTests.length === 0 && onCreateNewTest && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setAddTestsSuiteId(null);
                      onCreateNewTest();
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Generate Test Cases with REA
                  </Button>
                )}
              </div>
            ) : (
              pickerFilteredTests.map((t) => {
                const checked = pickerTestIds.includes(t.id);
                const proj = projects.find((p) => p.id === t.projectId);
                const tc = testCaseMap.get(t.id);
                const folderLabel = tc?.folderId ? folderPathMap.get(tc.folderId) : null;
                return (
                  <label
                    key={t.id}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-[#F8FAFC] ${
                      checked ? 'bg-[#635BFF]/5' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setPickerTestIds((prev) =>
                            e.target.checked
                              ? Array.from(new Set([...prev, t.id]))
                              : prev.filter((id) => id !== t.id)
                          )
                        }
                        className="h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-medium text-[#111827] truncate">{t.name}</p>
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-[#EEF2FF] text-[#4338CA]">
                            {folderLabel || 'Unfiled'}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-[#64748B] truncate">
                          {proj ? `${proj.name} · ` : ''}
                          {t.websiteUrl}
                        </p>
                      </div>
                    </div>
                    {t.lastStatus && <StatusBadge status={t.lastStatus} />}
                  </label>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-4 mt-2 border-t border-[#E5E7EB]">
            <Button variant="secondary" onClick={() => setAddTestsSuiteId(null)}>
              Cancel
            </Button>
            <Button type="submit">
              Save Suite Tests ({pickerTestIds.length})
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
