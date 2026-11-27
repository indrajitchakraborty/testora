import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileBarChart2,
  Globe,
  Layers,
  ListOrdered,
  PlayCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { SavedTestCase, WebBatchRun, WebRun, WebTest } from '../../types';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { LiveTimestamp } from '../ui/LiveTimestamp';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { formatDateTime, formatDuration } from '../../utils/helpers';

interface WebTestRunsViewProps {
  runs: WebRun[];
  batchRuns: WebBatchRun[];
  tests: WebTest[];
  testCases: SavedTestCase[];
  searchQuery: string;
  batchConcurrency: number;
  selectedBatchRunIds: string[];
  setSelectedBatchRunIds: React.Dispatch<React.SetStateAction<string[]>>;
  selectedHistoryWebRunIds: string[];
  setSelectedHistoryWebRunIds: React.Dispatch<React.SetStateAction<string[]>>;
  onOpenRun: (runId: string) => void;
  onOpenBatch: (batchId: string) => void;
  onViewReport: (opts: { runId?: string; batchId?: string }) => void;
  onRunAgain: (testId: string) => void;
  onRunAllParallel: () => void;
  onRunAllSequential: () => void;
  onDeleteRuns: (ids: string[]) => Promise<void>;
  onDeleteBatches: (ids: string[]) => Promise<void>;
  onOpenTestBuilder: () => void;
  onOpenProjects: () => void;
  hasProjects: boolean;
}

type RunFilter = 'all' | 'passed' | 'failed' | 'parallel' | 'test-cases';

export const WebTestRunsView: React.FC<WebTestRunsViewProps> = ({
  runs,
  batchRuns,
  tests,
  testCases,
  searchQuery,
  selectedBatchRunIds,
  setSelectedBatchRunIds,
  selectedHistoryWebRunIds,
  setSelectedHistoryWebRunIds,
  onOpenRun,
  onOpenBatch,
  onViewReport,
  onRunAgain,
  onRunAllParallel,
  onRunAllSequential,
  onDeleteRuns,
  onDeleteBatches,
  onOpenTestBuilder,
  onOpenProjects,
  hasProjects,
}) => {
  const confirm = useConfirm();
  const [filter, setFilter] = useState<RunFilter>('all');
  const [localSearch, setLocalSearch] = useState('');

  const testCaseIds = useMemo(() => new Set(testCases.map((tc) => tc.id)), [testCases]);
  const runnableIds = useMemo(
    () => new Set([...tests.map((t) => t.id), ...testCases.map((tc) => tc.id)]),
    [tests, testCases]
  );

  const effectiveQuery = (localSearch || searchQuery).trim().toLowerCase();

  const filteredBatches = useMemo(() => {
    return (batchRuns || []).filter((b) => {
      if (filter === 'passed' && b.status !== 'Passed') return false;
      if (filter === 'failed' && b.status !== 'Failed') return false;
      if (filter === 'parallel' && b.mode !== 'parallel') return false;
      if (filter === 'test-cases' && !b.items.some((i) => testCaseIds.has(i.testId))) return false;
      if (!effectiveQuery) return true;
      return (
        b.name.toLowerCase().includes(effectiveQuery) ||
        b.items.some(
          (i) =>
            i.testName.toLowerCase().includes(effectiveQuery) ||
            i.browser.toLowerCase().includes(effectiveQuery) ||
            i.websiteUrl.toLowerCase().includes(effectiveQuery)
        )
      );
    });
  }, [batchRuns, filter, effectiveQuery, testCaseIds]);

  const filteredRuns = useMemo(() => {
    return (runs || []).filter((r) => {
      if (filter === 'passed' && r.status !== 'Passed') return false;
      if (filter === 'failed' && r.status !== 'Failed') return false;
      if (filter === 'parallel' && r.executionStrategy !== 'Parallel' && !r.batchId) return false;
      if (filter === 'test-cases' && !testCaseIds.has(r.testId)) return false;
      if (!effectiveQuery) return true;
      return (
        r.testName.toLowerCase().includes(effectiveQuery) ||
        r.projectName.toLowerCase().includes(effectiveQuery) ||
        r.browser.toLowerCase().includes(effectiveQuery) ||
        (r.targetUrl || '').toLowerCase().includes(effectiveQuery)
      );
    });
  }, [runs, filter, effectiveQuery, testCaseIds]);

  const passedCount = runs.filter((r) => r.status === 'Passed').length;
  const failedCount = runs.filter((r) => r.status === 'Failed').length;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">Web Test Runs &amp; History</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Complete execution audit log across standalone, 3-browser parallel, sequential, suite, and REA test case runs with live timestamps.
          </p>
        </div>
        {tests.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={onRunAllParallel}>
              <Layers className="h-3.5 w-3.5" />
              Run All Parallel
            </Button>
            <Button size="sm" variant="secondary" onClick={onRunAllSequential}>
              <ListOrdered className="h-3.5 w-3.5" />
              Run All One by One
            </Button>
          </div>
        )}
      </div>

      {/* Summary Cards + Search/Filter */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3">
          <p className="text-[11px] font-medium text-[#64748B]">Total Runs</p>
          <p className="text-xl font-semibold text-[#111827] mt-0.5">{runs.length}</p>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3">
          <p className="text-[11px] font-medium text-[#64748B]">Passed</p>
          <p className="text-xl font-semibold text-[#16A34A] mt-0.5">{passedCount}</p>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3">
          <p className="text-[11px] font-medium text-[#64748B]">Failed</p>
          <p className="text-xl font-semibold text-[#EF4444] mt-0.5">{failedCount}</p>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3">
          <p className="text-[11px] font-medium text-[#64748B]">Parallel / Suite Batches</p>
          <p className="text-xl font-semibold text-[#635BFF] mt-0.5">{batchRuns.length}</p>
        </div>
      </div>

      <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-3.5 w-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="Filter runs by test, URL, project, or browser..."
            className="w-full h-8 pl-8 pr-3 rounded-[8px] border border-[#E5E7EB] text-xs text-[#111827] focus:outline-none focus:border-[#635BFF]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', 'All Runs'],
              ['passed', 'Passed'],
              ['failed', 'Failed'],
              ['parallel', 'Parallel / Suite'],
              ['test-cases', 'Test Case Runs'],
            ] as Array<[RunFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-2.5 py-1 rounded-[8px] text-xs font-medium border transition-colors cursor-pointer ${
                filter === id
                  ? 'bg-[#635BFF]/10 border-[#635BFF]/40 text-[#635BFF]'
                  : 'bg-[#F8FAFC] border-[#E5E7EB] text-[#64748B] hover:text-[#111827]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Parallel & Sequential Suite / Multi-Browser Batches */}
      {filteredBatches.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <input
                type="checkbox"
                aria-label="Select all suite runs"
                checked={
                  filteredBatches.length > 0 &&
                  filteredBatches.every((b) => selectedBatchRunIds.includes(b.id))
                }
                onChange={(e) =>
                  setSelectedBatchRunIds(
                    e.target.checked ? filteredBatches.map((b) => b.id) : []
                  )
                }
                className="h-4 w-4 accent-[#635BFF] cursor-pointer"
              />
              <h2 className="text-sm font-semibold text-[#111827]">
                Parallel &amp; Sequential Batch / Suite Runs ({filteredBatches.length})
              </h2>
            </div>
            {selectedBatchRunIds.length > 0 && (
              <Button
                size="sm"
                variant="danger"
                data-has-confirm="true"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Delete ${selectedBatchRunIds.length} Suite Run(s)`,
                    message: `Delete ${selectedBatchRunIds.length} selected batch run(s) and their combined reports?`,
                    confirmLabel: `Delete (${selectedBatchRunIds.length})`,
                    variant: 'danger',
                  });
                  if (!ok) return;
                  await onDeleteBatches(selectedBatchRunIds);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected ({selectedBatchRunIds.length})
              </Button>
            )}
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
            {filteredBatches.map((batch) => {
              const browsers = Array.from(new Set(batch.items.map((i) => i.browser)));
              const containsTestCases = batch.items.some((i) => testCaseIds.has(i.testId));
              return (
                <div
                  key={batch.id}
                  className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#F8FAFC]"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      aria-label={`Select suite run ${batch.name}`}
                      checked={selectedBatchRunIds.includes(batch.id)}
                      onChange={(e) =>
                        setSelectedBatchRunIds((prev) =>
                          e.target.checked
                            ? [...prev, batch.id]
                            : prev.filter((id) => id !== batch.id)
                        )
                      }
                      className="h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0 mt-1"
                    />
                    <button
                      type="button"
                      onClick={() => onOpenBatch(batch.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer space-y-1"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-[#111827] truncate">
                          {batch.name}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#635BFF]/10 text-[#635BFF]">
                          {batch.mode === 'parallel'
                            ? `Parallel (${batch.concurrency} workers)`
                            : 'Sequential (One by One)'}
                        </span>
                        {containsTestCases && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#EEF2FF] text-[#4338CA]">
                            <ShieldCheck className="h-3 w-3" />
                            Test Cases
                          </span>
                        )}
                        {batch.browserMode && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F1F5F9] text-[#475569]">
                            {batch.browserMode === 'Headless' ? (
                              <EyeOff className="h-3 w-3" />
                            ) : (
                              <Eye className="h-3 w-3 text-[#635BFF]" />
                            )}
                            {batch.browserMode}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>
                          Browsers: <strong className="text-[#111827]">{browsers.join(', ') || '—'}</strong>
                        </span>
                        <span>
                          Passed: <strong className="text-[#16A34A]">{batch.passedTests}</strong> / Failed:{' '}
                          <strong className="text-[#EF4444]">{batch.failedTests}</strong> / Total:{' '}
                          {batch.totalTests}
                        </span>
                        <span className="font-mono">{formatDuration(batch.durationMs)}</span>
                        <LiveTimestamp iso={batch.startedAt} prefix="Started:" />
                        {batch.completedAt && (
                          <LiveTimestamp iso={batch.completedAt} prefix="Completed:" />
                        )}
                      </div>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <StatusBadge status={batch.status} />
                    <Button size="sm" variant="secondary" onClick={() => onOpenBatch(batch.id)}>
                      <ExternalLink className="h-3.5 w-3.5" />
                      Details
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onViewReport({ batchId: batch.id })}
                    >
                      <FileBarChart2 className="h-3.5 w-3.5" />
                      Report
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      data-has-confirm="true"
                      className="hover:text-[#EF4444]"
                      onClick={async () => {
                        const ok = await confirm({
                          title: 'Delete Suite Run',
                          message: `Delete batch run "${batch.name}" and its combined report?`,
                          confirmLabel: 'Delete',
                          variant: 'danger',
                        });
                        if (!ok) return;
                        await onDeleteBatches([batch.id]);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Individual & Cross-Browser Runs History */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {filteredRuns.length > 0 && (
              <input
                type="checkbox"
                aria-label="Select all individual web runs"
                checked={
                  filteredRuns.length > 0 &&
                  filteredRuns.every((r) => selectedHistoryWebRunIds.includes(r.id))
                }
                onChange={(e) =>
                  setSelectedHistoryWebRunIds(
                    e.target.checked ? filteredRuns.map((r) => r.id) : []
                  )
                }
                className="h-4 w-4 accent-[#635BFF] cursor-pointer"
              />
            )}
            <h2 className="text-sm font-semibold text-[#111827]">
              Individual &amp; Cross-Browser Execution History ({filteredRuns.length})
            </h2>
          </div>
          {selectedHistoryWebRunIds.length > 0 && (
            <Button
              size="sm"
              variant="danger"
              data-has-confirm="true"
              onClick={async () => {
                const ok = await confirm({
                  title: `Delete ${selectedHistoryWebRunIds.length} Web Run(s)`,
                  message: `Delete ${selectedHistoryWebRunIds.length} selected web test run(s) and their reports?`,
                  confirmLabel: `Delete (${selectedHistoryWebRunIds.length})`,
                  variant: 'danger',
                });
                if (!ok) return;
                await onDeleteRuns(selectedHistoryWebRunIds);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Selected ({selectedHistoryWebRunIds.length})
            </Button>
          )}
        </div>

        {filteredRuns.length === 0 ? (
          <EmptyState
            icon={PlayCircle}
            message={
              runs.length === 0
                ? 'No web test runs recorded yet.'
                : 'No runs match the current search or filter.'
            }
            actionLabel={tests.length > 0 ? 'Open Test Builder' : hasProjects ? 'Create Web Test' : 'Create Project'}
            onAction={tests.length > 0 || hasProjects ? onOpenTestBuilder : onOpenProjects}
          />
        ) : (
          <div className="bg-white border border-[#E5E7EB] rounded-[12px] divide-y divide-[#E5E7EB]">
            {filteredRuns.map((run) => {
              const stepsTotal = run.steps?.length || 0;
              const stepsPassed = (run.steps || []).filter((s) => s.status === 'Passed').length;
              const assertionsTotal = run.assertions?.length || 0;
              const assertionsPassed = (run.assertions || []).filter((a) => a.passed).length;
              const isFromTestCase = testCaseIds.has(run.testId);
              const canRerun = runnableIds.has(run.testId);

              return (
                <div
                  key={run.id}
                  className="px-4 py-3.5 flex flex-wrap items-start justify-between gap-3 hover:bg-[#F8FAFC]"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      aria-label={`Select run ${run.testName}`}
                      checked={selectedHistoryWebRunIds.includes(run.id)}
                      onChange={(e) =>
                        setSelectedHistoryWebRunIds((prev) =>
                          e.target.checked
                            ? [...prev, run.id]
                            : prev.filter((id) => id !== run.id)
                        )
                      }
                      className="h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0 mt-1"
                    />
                    <button
                      type="button"
                      onClick={() => onOpenRun(run.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-[#111827] truncate">
                          {run.testName}
                        </span>
                        {isFromTestCase && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#EEF2FF] text-[#4338CA]">
                            <ShieldCheck className="h-3 w-3" />
                            Test Case
                          </span>
                        )}
                        {run.batchId && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F1F5F9] text-[#475569]">
                            Suite{run.workerIndex ? ` · Worker #${run.workerIndex}` : ''}
                          </span>
                        )}
                        {run.reaAnalysis?.connected && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F0FDF4] text-[#15803D]">
                            <Cpu className="h-3 w-3" />
                            REA
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1">
                          <Globe className="h-3 w-3 text-[#635BFF]" />
                          <span className="font-mono truncate max-w-[260px]">{run.targetUrl}</span>
                        </span>
                        <span>Project: {run.projectName}</span>
                        <span>
                          {run.browser} · {run.executionMode} ·{' '}
                          {run.engine === 'playwright-mcp' ? 'MCP' : 'CLI'}
                        </span>
                      </div>

                      <div className="text-[11px] text-[#475569] flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3 text-[#16A34A]" />
                          Steps: {stepsPassed}/{stepsTotal}
                        </span>
                        {assertionsTotal > 0 && (
                          <span>
                            Assertions: {assertionsPassed}/{assertionsTotal}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="h-3 w-3 text-[#64748B]" />
                          {formatDuration(run.durationMs)}
                        </span>
                        <LiveTimestamp iso={run.startedAt} prefix="Started:" />
                        {run.completedAt && (
                          <span
                            className="text-[11px] text-[#64748B]"
                            title={formatDateTime(run.completedAt)}
                          >
                            Completed: {formatDateTime(run.completedAt)}
                          </span>
                        )}
                      </div>

                      {run.errors && run.errors.length > 0 && (
                        <p className="flex items-start gap-1.5 text-[11px] text-[#DC2626] truncate max-w-2xl">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span className="truncate">{run.errors[0]}</span>
                        </p>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <StatusBadge status={run.status} />
                    <Button size="sm" variant="secondary" onClick={() => onOpenRun(run.id)}>
                      <ExternalLink className="h-3.5 w-3.5" />
                      Inspect
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onViewReport({ runId: run.id })}
                    >
                      <FileBarChart2 className="h-3.5 w-3.5" />
                      Report
                    </Button>
                    {canRerun && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onRunAgain(run.testId)}
                        title="Run again"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      data-has-confirm="true"
                      className="hover:text-[#EF4444]"
                      onClick={async () => {
                        const ok = await confirm({
                          title: 'Delete Web Run',
                          message: `Delete run "${run.testName}" (${run.browser}) and its report?`,
                          confirmLabel: 'Delete',
                          variant: 'danger',
                        });
                        if (!ok) return;
                        await onDeleteRuns([run.id]);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
