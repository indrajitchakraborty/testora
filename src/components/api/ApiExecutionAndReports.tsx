import React, { useState } from 'react';
import {
  PlayCircle,
  RotateCcw,
  Download,
  FileBarChart2,
  CheckCircle2,
  XCircle,
  Trash2,
} from 'lucide-react';
import { ApiRun } from '../../types';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { LiveTimestamp } from '../ui/LiveTimestamp';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { downloadJson, formatBytes, formatDuration } from '../../utils/helpers';

/* -------------------------------------------------------------------------- */
/*                             API TEST EXECUTION                             */
/* -------------------------------------------------------------------------- */

interface ApiExecutionViewProps {
  run: ApiRun | null;
  onRunAgain: (testId: string) => void;
  onViewReports: () => void;
}

export const ApiExecutionView: React.FC<ApiExecutionViewProps> = ({
  run,
  onRunAgain,
  onViewReports,
}) => {
  const [responseTab, setResponseTab] = useState<'body' | 'headers'>('body');

  if (!run) {
    return (
      <EmptyState
        icon={PlayCircle}
        message="No API execution selected. Run an API test to inspect request, response, and assertions."
      />
    );
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-base font-semibold text-[#111827]">{run.testName}</h1>
            <StatusBadge status={run.status} />
          </div>
          <p className="text-xs text-[#64748B] mt-0.5 flex flex-wrap items-center gap-1.5">
            <span>
              {run.projectName}
              {run.environmentName ? ` · ${run.environmentName}` : ''}
            </span>
            <span>·</span>
            <LiveTimestamp iso={run.startedAt} />
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={onViewReports}>
            <FileBarChart2 className="h-3.5 w-3.5" />
            Reports
          </Button>
          <Button size="sm" onClick={() => onRunAgain(run.testId)}>
            <RotateCcw className="h-3.5 w-3.5" />
            Run Again
          </Button>
        </div>
      </div>

      {/* Request & Response Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Request Panel */}
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            Request Panel
          </h2>
          <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] px-3 py-2 text-xs font-mono">
            <span className="font-semibold text-[#3B82F6]">{run.request.method}</span>
            <span className="text-[#111827] truncate">{run.request.url}</span>
          </div>

          <div>
            <p className="text-xs font-medium text-[#111827] mb-1">Headers</p>
            <pre className="text-xs font-mono text-[#64748B] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-32 overflow-auto">
              {Object.keys(run.request.headers).length > 0
                ? JSON.stringify(run.request.headers, null, 2)
                : 'No custom headers'}
            </pre>
          </div>

          <div>
            <p className="text-xs font-medium text-[#111827] mb-1">Request Body</p>
            <pre className="text-xs font-mono text-[#64748B] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-40 overflow-auto">
              {run.request.body || 'Empty body'}
            </pre>
          </div>
        </div>

        {/* Response Panel */}
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Response Panel
            </h2>
            <div className="flex items-center gap-3 text-xs font-mono">
              <span
                className={
                  run.response.statusCode >= 200 && run.response.statusCode < 300
                    ? 'text-[#16A34A] font-semibold'
                    : 'text-[#EF4444] font-semibold'
                }
              >
                {run.response.statusCode || 'ERR'} {run.response.statusText}
              </span>
              <span className="text-[#64748B]">{formatDuration(run.response.durationMs)}</span>
              <span className="text-[#64748B]">{formatBytes(run.response.sizeBytes)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 border-b border-[#E5E7EB]">
            <button
              type="button"
              onClick={() => setResponseTab('body')}
              className={`px-2.5 py-1.5 text-xs font-medium border-b-2 cursor-pointer ${
                responseTab === 'body'
                  ? 'border-[#3B82F6] text-[#3B82F6]'
                  : 'border-transparent text-[#64748B]'
              }`}
            >
              Response Body
            </button>
            <button
              type="button"
              onClick={() => setResponseTab('headers')}
              className={`px-2.5 py-1.5 text-xs font-medium border-b-2 cursor-pointer ${
                responseTab === 'headers'
                  ? 'border-[#3B82F6] text-[#3B82F6]'
                  : 'border-transparent text-[#64748B]'
              }`}
            >
              Response Headers ({Object.keys(run.response.headers).length})
            </button>
          </div>

          <pre className="text-xs font-mono text-[#111827] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-64 overflow-auto whitespace-pre-wrap">
            {responseTab === 'body'
              ? run.response.body || run.error || 'Empty response'
              : JSON.stringify(run.response.headers, null, 2)}
          </pre>
        </div>
      </div>

      {/* Validation & Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            Validation Panel
          </h2>
          <div className="divide-y divide-[#E5E7EB]">
            {run.assertions.map((a) => (
              <div key={a.id} className="py-2.5 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  {a.passed ? (
                    <CheckCircle2 className="h-4 w-4 text-[#16A34A] mt-0.5 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-[#EF4444] mt-0.5 shrink-0" />
                  )}
                  <div>
                    <p className="text-xs font-medium text-[#111827]">{a.label}</p>
                    <p className="text-[11px] font-mono text-[#64748B]">
                      Expected: {a.expected} · Actual: {a.actual}
                    </p>
                  </div>
                </div>
                <StatusBadge status={a.passed ? 'Passed' : 'Failed'} />
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            Execution Logs
          </h2>
          <pre className="text-xs font-mono text-[#64748B] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-48 overflow-auto whitespace-pre-wrap">
            {run.logs.join('\n')}
          </pre>
          {run.error && <p className="text-xs font-mono text-[#EF4444]">{run.error}</p>}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                                API REPORTS                                 */
/* -------------------------------------------------------------------------- */

interface ApiReportsViewProps {
  runs: ApiRun[];
  onOpenRun: (runId: string) => void;
  onDeleteRuns?: (runIds: string[]) => void;
}

export const ApiReportsView: React.FC<ApiReportsViewProps> = ({ runs, onOpenRun, onDeleteRuns }) => {
  const confirm = useConfirm();
  const [selectedRunIds, setSelectedRunIds] = useState<string[]>([]);

  if (runs.length === 0) {
    return (
      <div className="space-y-4 animate-fade-in">
        <h1 className="text-xl font-semibold text-[#111827]">API Reports</h1>
        <EmptyState
          icon={FileBarChart2}
          message="No API reports yet. Execute an API test to inspect response analytics."
        />
      </div>
    );
  }

  const totalRequests = runs.length;
  const passedRequests = runs.filter((r) => r.status === 'Passed').length;
  const failedRequests = runs.filter((r) => r.status === 'Failed').length;
  const avgResponseMs = Math.round(
    runs.reduce((acc, r) => acc + (r.response.durationMs || 0), 0) / totalRequests
  );

  const statusDistribution = runs.reduce<Record<string, number>>((acc, r) => {
    const code = r.response.statusCode ? `${r.response.statusCode}` : 'Network Error';
    acc[code] = (acc[code] || 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">API Reports</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Latency, HTTP status distribution, and assertion outcomes across API runs.
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => downloadJson('testora-api-reports.json', runs)}
        >
          <Download className="h-3.5 w-3.5" />
          Download Report
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
          <p className="text-xs text-[#64748B]">Total Requests</p>
          <p className="text-2xl font-semibold text-[#111827] mt-1">{totalRequests}</p>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
          <p className="text-xs text-[#64748B]">Passed Requests</p>
          <p className="text-2xl font-semibold text-[#16A34A] mt-1">{passedRequests}</p>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
          <p className="text-xs text-[#64748B]">Failed Requests</p>
          <p className="text-2xl font-semibold text-[#EF4444] mt-1">{failedRequests}</p>
        </div>
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
          <p className="text-xs text-[#64748B]">Avg Response Time</p>
          <p className="text-2xl font-semibold text-[#111827] mt-1">
            {formatDuration(avgResponseMs)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
          <h2 className="text-sm font-semibold text-[#111827]">Status Code Distribution</h2>
          <div className="space-y-2">
            {Object.entries(statusDistribution).map(([code, count]) => (
              <div key={code} className="flex items-center justify-between text-xs">
                <span className="font-mono font-medium text-[#111827]">{code}</span>
                <span className="text-[#64748B]">{count} requests</span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {onDeleteRuns && (
                <input
                  type="checkbox"
                  aria-label="Select all API reports"
                  checked={runs.length > 0 && runs.every((r) => selectedRunIds.includes(r.id))}
                  onChange={(e) =>
                    setSelectedRunIds(e.target.checked ? runs.map((r) => r.id) : [])
                  }
                  className="h-4 w-4 accent-[#635BFF] cursor-pointer"
                />
              )}
              <h2 className="text-sm font-semibold text-[#111827]">Execution History</h2>
            </div>
            {onDeleteRuns && selectedRunIds.length > 0 && (
              <Button
                size="sm"
                variant="danger"
                data-has-confirm="true"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Delete ${selectedRunIds.length} API Report(s)`,
                    message: `Delete ${selectedRunIds.length} selected API execution report(s)?`,
                    confirmLabel: `Delete (${selectedRunIds.length})`,
                    variant: 'danger',
                  });
                  if (!ok) return;
                  onDeleteRuns(selectedRunIds);
                  setSelectedRunIds([]);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected ({selectedRunIds.length})
              </Button>
            )}
          </div>
          <div className="divide-y divide-[#E5E7EB]">
            {runs.map((run) => {
              const passedAssertions = run.assertions.filter((a) => a.passed).length;
              return (
                <div
                  key={run.id}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC]"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {onDeleteRuns && (
                      <input
                        type="checkbox"
                        aria-label={`Select report ${run.testName}`}
                        checked={selectedRunIds.includes(run.id)}
                        onChange={(e) =>
                          setSelectedRunIds((prev) =>
                            e.target.checked
                              ? [...prev, run.id]
                              : prev.filter((id) => id !== run.id)
                          )
                        }
                        className="h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenRun(run.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="text-[13px] font-medium text-[#111827] truncate">
                        <span className="font-mono text-xs text-[#3B82F6] mr-1.5">
                          {run.request.method}
                        </span>
                        {run.testName}
                      </p>
                      <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-1.5">
                        <span>
                          {passedAssertions}/{run.assertions.length} assertions passed ·{' '}
                          {formatDuration(run.response.durationMs)}
                        </span>
                        <span>·</span>
                        <LiveTimestamp iso={run.startedAt} />
                      </p>
                    </button>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge status={run.status} />
                    {onDeleteRuns && (
                      <Button
                        size="sm"
                        variant="ghost"
                        data-has-confirm="true"
                        className="hover:text-[#EF4444]"
                        onClick={async () => {
                          const ok = await confirm({
                            title: 'Delete API Report',
                            message: `Delete report for "${run.testName}"?`,
                            confirmLabel: 'Delete',
                            variant: 'danger',
                          });
                          if (!ok) return;
                          setSelectedRunIds((prev) => prev.filter((id) => id !== run.id));
                          onDeleteRuns([run.id]);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
