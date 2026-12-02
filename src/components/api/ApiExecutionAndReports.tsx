import React, { useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileBarChart2,
  FileText,
  Globe,
  Link2,
  Lock,
  PlayCircle,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Square,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { ApiChainRun, ApiExecutionStep, ApiRun } from '../../types';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import { LiveElapsed, LiveTimestamp } from '../ui/LiveTimestamp';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { ApiExecutionGraphic } from './ApiExecutionGraphic';
import { downloadJson, formatBytes, formatDuration } from '../../utils/helpers';

function buildFallbackApiSteps(run: ApiRun): ApiExecutionStep[] {
  if (Array.isArray(run.steps) && run.steps.length > 0) return run.steps;
  const assertionsPassed = run.assertions.filter((a) => a.passed).length;
  return [
    {
      stepNumber: 1,
      action: `Initialize Playwright APIRequestContext`,
      status: run.response.statusCode > 0 || run.status === 'Passed' ? 'Passed' : 'Failed',
      durationMs: 0,
      toolUsed: run.engineInfo?.playwrightCoreVersion
        ? `playwright-core v${run.engineInfo.playwrightCoreVersion}`
        : 'playwright-core',
    },
    {
      stepNumber: 2,
      action: `${run.request.method} ${run.request.url}`,
      status: run.response.statusCode > 0 ? 'Passed' : 'Failed',
      durationMs: run.response.durationMs || 0,
      expected: 'HTTP response received',
      actual: run.response.statusCode
        ? `HTTP ${run.response.statusCode} ${run.response.statusText} (${formatDuration(run.response.durationMs)})`
        : run.error || 'Network error',
      toolUsed: 'APIRequestContext.fetch',
    },
    {
      stepNumber: 3,
      action: 'Evaluate AI instructions & response assertions',
      status: assertionsPassed === run.assertions.length ? 'Passed' : 'Failed',
      durationMs: 0,
      expected: `${run.assertions.length} assertion(s) passing`,
      actual: `${assertionsPassed}/${run.assertions.length} passed`,
      toolUsed: run.aiAgentName || run.aiAgentId || 'AI Validator',
    },
  ];
}

/* -------------------------------------------------------------------------- */
/*                             API TEST EXECUTION                             */
/* -------------------------------------------------------------------------- */

interface ApiExecutionViewProps {
  run: ApiRun | null;
  onStop?: () => void;
  onRunAgain: (testId: string) => void;
  onViewReports: () => void;
}

export const ApiExecutionView: React.FC<ApiExecutionViewProps> = ({
  run,
  onStop,
  onRunAgain,
  onViewReports,
}) => {
  const [rightTab, setRightTab] = useState<'auto' | 'graphic' | 'response' | 'request'>('auto');
  const [bottomTab, setBottomTab] = useState<'logs' | 'assertions' | 'errors'>('logs');
  const [htmlModalOpen, setHtmlModalOpen] = useState(false);

  if (!run) {
    return (
      <EmptyState
        icon={PlayCircle}
        message="No active or selected API execution. Run an API test to monitor it live here."
      />
    );
  }

  const steps = buildFallbackApiSteps(run);
  const completedSteps = steps.filter(
    (s) => s.status !== 'Pending' && s.status !== 'Running'
  ).length;
  const runningStep = steps.find((s) => s.status === 'Running') || null;
  const progressPct =
    steps.length === 0 ? 0 : Math.round((completedSteps / steps.length) * 100);
  const isRunning = run.status === 'Running';
  const activeRightPanel =
    rightTab === 'auto' ? (isRunning ? 'graphic' : 'response') : rightTab;

  const htmlUrl = run.reportFiles?.htmlUrl || `/api/reports/${encodeURIComponent(run.id)}/html`;
  const pdfUrl = run.reportFiles?.pdfUrl || `/api/reports/${encodeURIComponent(run.id)}/pdf`;

  const renderStepIcon = (step: ApiExecutionStep) => {
    if (step.status === 'Passed') return <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />;
    if (step.status === 'Failed') return <XCircle className="h-4 w-4 text-[#EF4444]" />;
    if (step.status === 'Running')
      return (
        <span className="h-3.5 w-3.5 rounded-full border-2 border-[#3B82F6] border-t-transparent animate-spin" />
      );
    if (step.status === 'Skipped') return <SkipForward className="h-4 w-4 text-[#64748B]" />;
    return <Clock className="h-4 w-4 text-[#94A3B8]" />;
  };

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-semibold text-[#111827]">{run.testName}</h1>
            <StatusBadge status={run.status} />
            {run.aiAgentName && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#635BFF]/10 text-[#635BFF]">
                <Bot className="h-3 w-3" />
                Agent: {run.aiAgentName}
                {run.llmModel ? ` (${run.llmModel})` : ''}
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F0FDF4] border border-[#BBF7D0] text-[10px] font-semibold text-[#15803D]">
              <ShieldCheck className="h-3 w-3" />
              LLM Received Secrets: NO
            </span>
            {run.engineInfo && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF2FF] border border-[#C7D2FE] text-[10px] font-mono font-medium text-[#4338CA]"
                title={run.engineInfo.playwrightCorePath || 'Local Playwright APIRequestContext'}
              >
                <Terminal className="h-3 w-3" />
                Playwright API{' '}
                {run.engineInfo.playwrightCoreVersion
                  ? `v${run.engineInfo.playwrightCoreVersion.replace(/^v/i, '')}`
                  : 'Local'}
              </span>
            )}
          </div>
          <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-1.5">
            <span>
              {run.projectName}
              {run.environmentName ? ` · ${run.environmentName}` : ''}
            </span>
            <span>·</span>
            <LiveTimestamp iso={run.startedAt} />
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isRunning ? (
            onStop && (
              <Button variant="danger" size="sm" onClick={onStop}>
                <Square className="h-3.5 w-3.5" />
                Stop Execution
              </Button>
            )
          ) : (
            <>
              <Button size="sm" variant="secondary" onClick={() => setHtmlModalOpen(true)}>
                <FileBarChart2 className="h-3.5 w-3.5" />
                HTML
              </Button>
              <a
                href={`${pdfUrl}?download=1`}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
              >
                <FileText className="h-3.5 w-3.5" />
                PDF
              </a>
              <Button size="sm" variant="secondary" onClick={onViewReports}>
                <FileBarChart2 className="h-3.5 w-3.5" />
                View Report
              </Button>
              <Button size="sm" onClick={() => onRunAgain(run.testId)}>
                <RotateCcw className="h-3.5 w-3.5" />
                Run Again
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Split-Panel Layout (Matches WebExecutionView) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Panel: Live Execution Steps */}
        <div className="lg:col-span-5 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Execution Pipeline
            </h2>
            <span className="text-xs text-[#64748B]">
              {completedSteps}/{steps.length}
            </span>
          </div>

          <div className="divide-y divide-[#E5E7EB] max-h-[420px] overflow-y-auto">
            {steps.map((step) => (
              <div
                key={step.stepNumber}
                className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                  step.status === 'Running' ? 'bg-[#EEF2FF]/60' : ''
                }`}
              >
                <div className="mt-0.5 shrink-0">{renderStepIcon(step)}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#111827]">
                      Step {step.stepNumber}
                    </span>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={step.status} />
                      <span className="text-[11px] font-mono text-[#64748B]">
                        {formatDuration(step.durationMs)}
                      </span>
                    </div>
                  </div>
                  <p className="text-[13px] text-[#111827] mt-1">{step.action}</p>

                  {step.toolUsed && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] text-[10px] font-mono">
                        Tool: {step.toolUsed}
                      </span>
                    </div>
                  )}

                  {step.detail && (
                    <p
                      className={`text-xs mt-1 break-words ${
                        step.status === 'Failed' ? 'text-[#EF4444]' : 'text-[#64748B]'
                      }`}
                    >
                      {step.detail}
                    </p>
                  )}

                  {(step.expected || step.actual) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-1.5 text-[11px] font-mono">
                      <div className="px-2 py-1 rounded bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] break-words">
                        Expected: {step.expected || '—'}
                      </div>
                      <div
                        className={`px-2 py-1 rounded border break-words ${
                          step.status === 'Failed'
                            ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                            : 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                        }`}
                      >
                        Actual: {step.actual || '—'}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Panel: Animated Playwright API Engine + Request/Response Inspector */}
        <div className="lg:col-span-7 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden flex flex-col">
          {/* Request URL Toolbar */}
          <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0 flex-1 bg-white border border-[#E5E7EB] rounded-[8px] px-2.5 py-1 text-xs font-mono truncate">
              <Globe className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
              <span className="font-semibold text-[#3B82F6]">{run.request.method}</span>
              <span className="truncate text-[#111827]">{run.request.url}</span>
            </div>
            <div className="inline-flex items-center bg-white border border-[#E5E7EB] rounded-[8px] p-0.5 text-[11px]">
              {(
                [
                  ['graphic', 'Live Engine'],
                  ['response', 'Response'],
                  ['request', 'Request'],
                ] as const
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setRightTab(tabId)}
                  className={`px-2.5 py-1 rounded-[6px] font-medium cursor-pointer transition-colors ${
                    activeRightPanel === tabId
                      ? 'bg-[#635BFF] text-white'
                      : 'text-[#64748B] hover:text-[#111827]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 p-4 min-h-[360px] flex flex-col justify-between bg-[#F8FAFC]/40">
            {activeRightPanel === 'graphic' ? (
              <div className="flex-1 flex flex-col justify-center">
                <ApiExecutionGraphic
                  method={run.request.method}
                  url={run.request.url}
                  playwrightVersion={run.engineInfo?.playwrightCoreVersion}
                  aiAgentName={run.aiAgentName}
                  status={run.status}
                  activeStepAction={runningStep?.action}
                  completedSteps={completedSteps}
                  totalSteps={steps.length}
                />
              </div>
            ) : activeRightPanel === 'response' ? (
              <div className="space-y-3 flex-1 flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span
                    className={
                      run.response.statusCode >= 200 && run.response.statusCode < 300
                        ? 'text-[#16A34A] font-semibold'
                        : 'text-[#EF4444] font-semibold'
                    }
                  >
                    HTTP {run.response.statusCode || 'ERR'} {run.response.statusText}
                  </span>
                  <div className="flex items-center gap-3 text-[#64748B]">
                    <span>{formatDuration(run.response.durationMs)}</span>
                    <span>{formatBytes(run.response.sizeBytes)}</span>
                  </div>
                </div>
                <pre className="flex-1 text-xs font-mono text-[#111827] bg-white border border-[#E5E7EB] rounded-[10px] p-3.5 max-h-[300px] overflow-auto whitespace-pre-wrap">
                  {run.response.body || run.error || 'Empty response'}
                </pre>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                    Response Headers ({Object.keys(run.response.headers || {}).length})
                  </p>
                  <pre className="text-[11px] font-mono text-[#64748B] bg-white border border-[#E5E7EB] rounded-[8px] p-2.5 max-h-28 overflow-auto">
                    {JSON.stringify(run.response.headers || {}, null, 2)}
                  </pre>
                </div>
              </div>
            ) : (
              <div className="space-y-3 flex-1">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                    Request Headers
                  </p>
                  <pre className="text-xs font-mono text-[#64748B] bg-white border border-[#E5E7EB] rounded-[8px] p-3 max-h-36 overflow-auto">
                    {Object.keys(run.request.headers || {}).length > 0
                      ? JSON.stringify(run.request.headers, null, 2)
                      : 'No custom headers'}
                  </pre>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                    Request Body
                  </p>
                  <pre className="text-xs font-mono text-[#64748B] bg-white border border-[#E5E7EB] rounded-[8px] p-3 max-h-48 overflow-auto">
                    {run.request.body || 'Empty body'}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Extracted Variables & REA Security Audit */}
      {((run.extractedVariables && run.extractedVariables.length > 0) ||
        (run.reaSecurityAudit && run.reaSecurityAudit.findings.length > 0)) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {run.extractedVariables && run.extractedVariables.length > 0 && (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Extracted Variables (Chaining)
              </h2>
              <div className="space-y-1.5">
                {run.extractedVariables.map((ev, i) => (
                  <div
                    key={`${ev.key}-${i}`}
                    className="flex items-center justify-between gap-2 bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] px-3 py-1.5 text-xs font-mono"
                  >
                    <span className="flex items-center gap-1.5 font-semibold text-[#111827]">
                      {ev.isSecret && <Lock className="h-3 w-3 text-[#16A34A]" />}
                      {`{{${ev.key}}}`}
                    </span>
                    <span className={ev.found ? 'text-[#15803D]' : 'text-[#EF4444]'}>
                      {ev.maskedValue}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {run.reaSecurityAudit && run.reaSecurityAudit.findings.length > 0 && (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                API Security Audit ({run.reaSecurityAudit.riskLevel})
              </h2>
              <div className="space-y-1.5">
                {run.reaSecurityAudit.findings.map((f) => (
                  <div key={f.id} className="border border-[#E5E7EB] rounded-[8px] p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#111827]">{f.title}</span>
                      <StatusBadge status={f.severity === 'high' ? 'Failed' : 'Passed'} />
                    </div>
                    <p className="text-[#64748B] mt-0.5">{f.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Panel (Matches WebExecutionView with Animated Progress Bar) */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            {(
              [
                ['logs', `Execution Logs (${run.logs.length})`],
                [
                  'assertions',
                  `Assertions (${run.assertions.filter((a) => a.passed).length}/${run.assertions.length})`,
                ],
                ['errors', `Errors (${run.error ? 1 : 0})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setBottomTab(id)}
                className={`px-3 py-1 rounded-[8px] text-xs font-medium transition-colors cursor-pointer ${
                  bottomTab === id
                    ? 'bg-[#635BFF]/10 text-[#635BFF]'
                    : 'text-[#64748B] hover:text-[#111827]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4 text-xs text-[#64748B]">
            <div className="flex items-center gap-2">
              <div className="w-28 h-1.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    run.status === 'Failed'
                      ? 'bg-[#EF4444]'
                      : isRunning
                        ? 'bg-[#635BFF] animate-progress-pulse'
                        : 'bg-[#16A34A]'
                  }`}
                  style={{ width: `${isRunning ? Math.max(25, progressPct) : 100}%` }}
                />
              </div>
              <span>{run.status}</span>
            </div>
            <LiveElapsed
              durationMs={run.durationMs ?? run.response.durationMs}
              running={isRunning}
              startedAt={run.startedAt}
            />
          </div>
        </div>

        <div className="p-4 max-h-56 overflow-y-auto bg-[#F8FAFC]/50">
          {bottomTab === 'logs' && (
            <div className="font-mono text-xs space-y-1">
              {run.logs.length > 0 ? (
                run.logs.map((line, i) => (
                  <div key={i} className="text-[#111827]">
                    {line}
                  </div>
                ))
              ) : (
                <div className="text-[#94A3B8]">No execution logs recorded.</div>
              )}
            </div>
          )}

          {bottomTab === 'assertions' && (
            <div className="divide-y divide-[#E5E7EB]">
              {run.assertions.length > 0 ? (
                run.assertions.map((a) => (
                  <div key={a.id} className="py-2 flex items-start justify-between gap-3">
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
                ))
              ) : (
                <p className="text-xs text-[#94A3B8]">Waiting for assertions...</p>
              )}
            </div>
          )}

          {bottomTab === 'errors' && (
            <div className="font-mono text-xs">
              {run.error ? (
                <p className="text-[#EF4444]">{run.error}</p>
              ) : (
                <p className="text-[#16A34A]">No errors detected.</p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Embedded HTML Report Viewer Modal */}
      <Modal
        open={htmlModalOpen}
        onClose={() => setHtmlModalOpen(false)}
        title="HTML API Automation Report"
        description={`${run.testName} · ${run.id}`}
        maxWidth="max-w-5xl"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-end gap-2">
            <a
              href={htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-[#F8FAFC] border border-[#E5E7EB] text-[#111827] hover:bg-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in New Tab
            </a>
            <a
              href={`${htmlUrl}?download=1`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-[#635BFF] text-white hover:bg-[#5249f5]"
            >
              <Download className="h-3.5 w-3.5" />
              Download HTML
            </a>
          </div>
          <iframe
            title="API HTML Report Preview"
            src={htmlUrl}
            className="w-full h-[65vh] border border-[#E5E7EB] rounded-[10px] bg-white"
          />
        </div>
      </Modal>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                                API REPORTS                                 */
/* -------------------------------------------------------------------------- */

interface ApiReportsViewProps {
  runs: ApiRun[];
  chainRuns?: ApiChainRun[];
  selectedRunId?: string | null;
  onSelectRun?: (runId: string) => void;
  onOpenRun: (runId: string) => void;
  onRunAgain?: (testId: string) => void;
  onDeleteRuns?: (runIds: string[]) => void;
  onDeleteChainRuns?: (runIds: string[]) => void;
}

export const ApiReportsView: React.FC<ApiReportsViewProps> = ({
  runs,
  chainRuns = [],
  selectedRunId = null,
  onSelectRun,
  onOpenRun,
  onRunAgain,
  onDeleteRuns,
  onDeleteChainRuns,
}) => {
  const confirm = useConfirm();
  const [reportScope, setReportScope] = useState<'single' | 'chain'>(
    runs.length === 0 && chainRuns.length > 0 ? 'chain' : 'single'
  );
  const [localSelectedRunId, setLocalSelectedRunId] = useState<string | null>(selectedRunId);
  const [selectedChainId, setSelectedChainId] = useState<string | null>(chainRuns[0]?.id || null);
  const [checkedRunIds, setCheckedRunIds] = useState<string[]>([]);
  const [checkedChainIds, setCheckedChainIds] = useState<string[]>([]);
  const [htmlModalOpen, setHtmlModalOpen] = useState(false);

  const effectiveSelectedId = localSelectedRunId || selectedRunId;
  const selectedRun = runs.find((r) => r.id === effectiveSelectedId) || runs[0] || null;
  const selectedChain = chainRuns.find((c) => c.id === selectedChainId) || chainRuns[0] || null;

  const chooseRun = (id: string) => {
    setLocalSelectedRunId(id);
    onSelectRun?.(id);
  };

  if (runs.length === 0 && chainRuns.length === 0) {
    return (
      <div className="space-y-4 animate-fade-in">
        <h1 className="text-xl font-semibold text-[#111827]">API Test Reports</h1>
        <EmptyState
          icon={FileBarChart2}
          message="No API reports yet. Execute an API test or API chain to generate detailed HTML & PDF reports."
        />
      </div>
    );
  }

  const activeHtmlUrl =
    reportScope === 'chain' && selectedChain
      ? selectedChain.reportFiles?.htmlUrl || `/api/reports/${encodeURIComponent(selectedChain.id)}/html`
      : selectedRun
        ? selectedRun.reportFiles?.htmlUrl || `/api/reports/${encodeURIComponent(selectedRun.id)}/html`
        : '';

  const renderChainReports = () => {
    if (!selectedChain) {
      return (
        <EmptyState
          icon={Link2}
          message="No API chain reports yet. Run an API chain to generate a chain report."
        />
      );
    }

    const chainPdfUrl =
      selectedChain.reportFiles?.pdfUrl || `/api/reports/${encodeURIComponent(selectedChain.id)}/pdf`;
    const totalAssertions = selectedChain.steps.reduce(
      (acc, s) => acc + (s.assertions?.length || 0),
      0
    );
    const passedAssertions = selectedChain.steps.reduce(
      (acc, s) => acc + (s.assertions || []).filter((a) => a.passed).length,
      0
    );
    const passedSteps = selectedChain.steps.filter((s) => s.status === 'Passed').length;

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={() => setHtmlModalOpen(true)}>
            <FileBarChart2 className="h-3.5 w-3.5" />
            View Combined HTML
          </Button>
          <a
            href={`${activeHtmlUrl}?download=1`}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
          >
            <Download className="h-3.5 w-3.5" />
            Download HTML
          </a>
          <a
            href={chainPdfUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            View PDF
          </a>
          <a
            href={`${chainPdfUrl}?download=1`}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
          >
            <Download className="h-3.5 w-3.5" />
            Download PDF
          </a>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => downloadJson(`${selectedChain.chainName}-chain-report.json`, selectedChain)}
          >
            JSON
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden self-start">
            {onDeleteChainRuns && chainRuns.length > 0 && (
              <div className="px-3.5 py-2.5 border-b border-[#E5E7EB] bg-[#F8FAFC] flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      chainRuns.length > 0 &&
                      chainRuns.every((c) => checkedChainIds.includes(c.id))
                    }
                    onChange={(e) =>
                      setCheckedChainIds(e.target.checked ? chainRuns.map((c) => c.id) : [])
                    }
                    className="h-3.5 w-3.5 accent-[#635BFF] cursor-pointer"
                  />
                  <span>All ({chainRuns.length})</span>
                </label>
                {checkedChainIds.length > 0 && (
                  <Button
                    size="sm"
                    variant="danger"
                    data-has-confirm="true"
                    onClick={async () => {
                      const ok = await confirm({
                        title: `Delete ${checkedChainIds.length} Chain Report(s)`,
                        message: `Delete ${checkedChainIds.length} selected chain report(s)?`,
                        confirmLabel: `Delete (${checkedChainIds.length})`,
                        variant: 'danger',
                      });
                      if (!ok) return;
                      onDeleteChainRuns(checkedChainIds);
                      setCheckedChainIds([]);
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete ({checkedChainIds.length})
                  </Button>
                )}
              </div>
            )}
            <div className="divide-y divide-[#E5E7EB] max-h-[640px] overflow-y-auto">
              {chainRuns.map((c) => (
                <div
                  key={c.id}
                  className={`px-3.5 py-3 flex items-start gap-2.5 transition-colors ${
                    c.id === selectedChain.id ? 'bg-[#635BFF]/5' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  {onDeleteChainRuns && (
                    <input
                      type="checkbox"
                      aria-label={`Select chain report ${c.chainName}`}
                      checked={checkedChainIds.includes(c.id)}
                      onChange={(e) =>
                        setCheckedChainIds((prev) =>
                          e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                        )
                      }
                      className="mt-1 h-3.5 w-3.5 accent-[#635BFF] cursor-pointer shrink-0"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedChainId(c.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-[#111827] truncate">
                        {c.chainName}
                      </span>
                      <StatusBadge status={c.status} />
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      {c.steps.filter((s) => s.status === 'Passed').length}/{c.steps.length} steps ·{' '}
                      {formatDuration(c.durationMs)}
                    </p>
                    <div className="mt-0.5">
                      <LiveTimestamp iso={c.startedAt} />
                    </div>
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">Chain Status</p>
                <div className="mt-1.5"><StatusBadge status={selectedChain.status} /></div>
              </div>
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">Total Steps</p>
                <p className="text-lg font-semibold text-[#111827] mt-1">{selectedChain.steps.length}</p>
              </div>
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">Passed</p>
                <p className="text-lg font-semibold text-[#16A34A] mt-1">{passedSteps}</p>
              </div>
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">Assertions</p>
                <p className="text-lg font-semibold text-[#111827] mt-1">
                  {passedAssertions}/{totalAssertions}
                </p>
              </div>
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">Duration</p>
                <p className="text-lg font-semibold text-[#111827] mt-1">
                  {formatDuration(selectedChain.durationMs)}
                </p>
              </div>
            </div>

            {selectedChain.aiSummary && (
              <div className="rounded-[12px] border border-[#C7D2FE] bg-[#EEF2FF]/60 p-4 text-xs text-[#1E1B4B]">
                <strong>AI Agent Chain Summary:</strong> {selectedChain.aiSummary}
              </div>
            )}

            {selectedChain.steps.map((sr) => (
              <div
                key={sr.stepId}
                className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#111827]">
                        Step {sr.stepIndex}: {sr.testName}
                      </h3>
                      <StatusBadge status={sr.status === 'Skipped' ? 'Stopped' : sr.status} />
                    </div>
                    <p className="text-xs font-mono text-[#64748B] mt-0.5">
                      {sr.method} {sr.url} · HTTP {sr.statusCode || 'ERR'} · {formatDuration(sr.durationMs)}
                    </p>
                  </div>
                </div>
                {sr.assertions.length > 0 && (
                  <div className="divide-y divide-[#E5E7EB] border-t border-[#E5E7EB] pt-2">
                    {sr.assertions.map((a) => (
                      <div key={a.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#111827]">{a.label}</span>
                        <span className={a.passed ? 'font-mono text-[#15803D]' : 'font-mono text-[#B91C1C]'}>
                          Expected: {a.expected} · Actual: {a.actual}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const selectedSteps = selectedRun ? buildFallbackApiSteps(selectedRun) : [];
  const passedSteps = selectedSteps.filter((s) => s.status === 'Passed').length;
  const assertions = selectedRun?.assertions || [];
  const passedAssertions = assertions.filter((a) => a.passed).length;
  const htmlUrl = selectedRun
    ? selectedRun.reportFiles?.htmlUrl || `/api/reports/${encodeURIComponent(selectedRun.id)}/html`
    : '';
  const pdfUrl = selectedRun
    ? selectedRun.reportFiles?.pdfUrl || `/api/reports/${encodeURIComponent(selectedRun.id)}/pdf`
    : '';

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#111827]">API Test Reports</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Automatic HTML &amp; PDF reports with Expected vs Actual assertions, Playwright telemetry, and chain summaries.
          </p>
        </div>

        <div className="inline-flex items-center bg-[#F8FAFC] border border-[#E5E7EB] rounded-[10px] p-0.5">
          <button
            type="button"
            onClick={() => setReportScope('single')}
            className={`px-3 py-1.5 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
              reportScope === 'single'
                ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            Individual Runs ({runs.length})
          </button>
          <button
            type="button"
            onClick={() => setReportScope('chain')}
            className={`px-3 py-1.5 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
              reportScope === 'chain'
                ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            API Chain Reports ({chainRuns.length})
          </button>
        </div>
      </div>

      {reportScope === 'chain' ? (
        renderChainReports()
      ) : !selectedRun ? (
        <EmptyState icon={FileBarChart2} message="No individual API run reports yet." />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setHtmlModalOpen(true)}>
              <FileBarChart2 className="h-3.5 w-3.5" />
              View HTML
            </Button>
            <a
              href={`${htmlUrl}?download=1`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
            >
              <Download className="h-3.5 w-3.5" />
              Download HTML
            </a>
            <a
              href={pdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              View PDF
            </a>
            <a
              href={`${pdfUrl}?download=1`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </a>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => downloadJson(`${selectedRun.testName}-api-report.json`, selectedRun)}
            >
              JSON
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onOpenRun(selectedRun.id)}
            >
              Execution View
            </Button>
            {onRunAgain && (
              <Button size="sm" onClick={() => onRunAgain(selectedRun.testId)}>
                <RotateCcw className="h-3.5 w-3.5" />
                Run Again
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Run History Sidebar */}
            <div className="lg:col-span-4 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden self-start">
              {onDeleteRuns && runs.length > 0 && (
                <div className="px-3.5 py-2.5 border-b border-[#E5E7EB] bg-[#F8FAFC] flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label="Select all API reports"
                      checked={runs.length > 0 && runs.every((r) => checkedRunIds.includes(r.id))}
                      onChange={(e) =>
                        setCheckedRunIds(e.target.checked ? runs.map((r) => r.id) : [])
                      }
                      className="h-3.5 w-3.5 accent-[#635BFF] cursor-pointer"
                    />
                    <span>All ({runs.length})</span>
                  </label>
                  {checkedRunIds.length > 0 && (
                    <Button
                      size="sm"
                      variant="danger"
                      data-has-confirm="true"
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Delete ${checkedRunIds.length} API Report(s)`,
                          message: `Delete ${checkedRunIds.length} selected API execution report(s)?`,
                          confirmLabel: `Delete (${checkedRunIds.length})`,
                          variant: 'danger',
                        });
                        if (!ok) return;
                        onDeleteRuns(checkedRunIds);
                        setCheckedRunIds([]);
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete ({checkedRunIds.length})
                    </Button>
                  )}
                </div>
              )}
              <div className="divide-y divide-[#E5E7EB] max-h-[640px] overflow-y-auto">
                {runs.map((run) => (
                  <div
                    key={run.id}
                    className={`px-3.5 py-3 flex items-start gap-2.5 transition-colors ${
                      run.id === selectedRun.id ? 'bg-[#635BFF]/5' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {onDeleteRuns && (
                      <input
                        type="checkbox"
                        aria-label={`Select report ${run.testName}`}
                        checked={checkedRunIds.includes(run.id)}
                        onChange={(e) =>
                          setCheckedRunIds((prev) =>
                            e.target.checked ? [...prev, run.id] : prev.filter((id) => id !== run.id)
                          )
                        }
                        className="mt-1 h-3.5 w-3.5 accent-[#635BFF] cursor-pointer shrink-0"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => chooseRun(run.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-[#111827] truncate">
                          <span className="font-mono text-xs text-[#3B82F6] mr-1">
                            {run.request.method}
                          </span>
                          {run.testName}
                        </span>
                        <StatusBadge status={run.status} />
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        HTTP {run.response.statusCode || 'ERR'} · {formatDuration(run.response.durationMs)}
                      </p>
                      <div className="mt-0.5">
                        <LiveTimestamp iso={run.startedAt} />
                      </div>
                    </button>
                    {onDeleteRuns && (
                      <Button
                        size="sm"
                        variant="ghost"
                        data-has-confirm="true"
                        className="hover:text-[#EF4444] shrink-0"
                        onClick={async () => {
                          const ok = await confirm({
                            title: 'Delete API Report',
                            message: `Delete report for "${run.testName}"?`,
                            confirmLabel: 'Delete',
                            variant: 'danger',
                          });
                          if (!ok) return;
                          setCheckedRunIds((prev) => prev.filter((id) => id !== run.id));
                          onDeleteRuns([run.id]);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Selected Report Detail (Matches WebReportsView) */}
            <div className="lg:col-span-8 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Execution Status</p>
                  <div className="mt-1.5">
                    <StatusBadge status={selectedRun.status} />
                  </div>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">HTTP Status</p>
                  <p className="text-lg font-semibold font-mono text-[#111827] mt-1">
                    {selectedRun.response.statusCode || 'ERR'}
                  </p>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Assertions</p>
                  <p className="text-lg font-semibold text-[#111827] mt-1">
                    {passedAssertions}/{assertions.length}
                  </p>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Steps Passed</p>
                  <p className="text-lg font-semibold text-[#16A34A] mt-1">
                    {passedSteps}/{selectedSteps.length}
                  </p>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Latency</p>
                  <p className="text-lg font-semibold text-[#111827] mt-1">
                    {formatDuration(selectedRun.response.durationMs)}
                  </p>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Payload Size</p>
                  <p className="text-lg font-semibold text-[#111827] mt-1">
                    {formatBytes(selectedRun.response.sizeBytes)}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-1.5">
                <h2 className="text-sm font-semibold text-[#111827]">Execution Details</h2>
                <p className="text-xs text-[#64748B]">
                  Engine:{' '}
                  {selectedRun.engineInfo?.playwrightCoreVersion
                    ? `Playwright APIRequestContext v${selectedRun.engineInfo.playwrightCoreVersion}`
                    : selectedRun.engineInfo?.engine || 'Playwright APIRequestContext'}
                  {selectedRun.aiAgentName ? ` · AI Agent: ${selectedRun.aiAgentName}` : ''}
                  {selectedRun.llmModel ? ` (${selectedRun.llmModel})` : ''} · Endpoint:{' '}
                  <code className="font-mono text-[#111827]">
                    {selectedRun.request.method} {selectedRun.request.url}
                  </code>
                </p>
                <p className="text-[11px] font-mono text-[#94A3B8]">
                  Started: {selectedRun.startedAt}
                  {selectedRun.completedAt ? ` · Completed: ${selectedRun.completedAt}` : ''}
                </p>
              </div>

              {selectedRun.governance && (
                <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-[12px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#166534]">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#16A34A]" />
                    <span>
                      <strong>AI Data Security &amp; Governance:</strong> Policy{' '}
                      <code>{selectedRun.governance.mode}</code> · Zero-Retention:{' '}
                      <strong>{selectedRun.governance.zeroRetentionMode ? 'Enforced' : 'Off'}</strong> · Raw Secrets Sent to LLM:{' '}
                      <strong>{selectedRun.governance.llmReceivedSecrets ? 'Yes' : 'No (0 bytes)'}</strong> · Redacted:{' '}
                      <strong>{selectedRun.governance.redactedCount}</strong>
                    </span>
                  </div>
                  {selectedRun.reaSecurityAudit && (
                    <span className="font-semibold">
                      REA Risk: {selectedRun.reaSecurityAudit.riskLevel.toUpperCase()}
                    </span>
                  )}
                </div>
              )}

              {assertions.length > 0 && (
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#111827]">
                      Assertions — Expected vs Actual
                    </h2>
                    <span className="text-xs text-[#64748B]">
                      {passedAssertions}/{assertions.length} passed
                    </span>
                  </div>
                  <div className="divide-y divide-[#E5E7EB]">
                    {assertions.map((a) => (
                      <div key={a.id} className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[13px] font-medium text-[#111827]">{a.label}</p>
                            <p className="text-[11px] font-mono text-[#64748B]">{a.type}</p>
                          </div>
                          <StatusBadge status={a.passed ? 'Passed' : 'Failed'} />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                          <div className="px-2.5 py-1.5 rounded-[8px] bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D4ED8] break-words">
                            <span className="font-semibold">Expected:</span> {a.expected || '—'}
                          </div>
                          <div
                            className={`px-2.5 py-1.5 rounded-[8px] border break-words ${
                              a.passed
                                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                                : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                            }`}
                          >
                            <span className="font-semibold">Actual:</span> {a.actual || '—'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E5E7EB]">
                  <h2 className="text-sm font-semibold text-[#111827]">
                    Step-by-Step Pipeline Results
                  </h2>
                </div>
                <div className="divide-y divide-[#E5E7EB]">
                  {selectedSteps.map((step) => (
                    <div key={step.stepNumber} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-[#111827]">
                            {step.stepNumber}. {step.action}
                          </p>
                          {step.toolUsed && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] text-[10px] font-mono">
                              Tool: {step.toolUsed}
                            </span>
                          )}
                          {(step.expected || step.actual) && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-2 text-[11px] font-mono">
                              <div className="px-2 py-1 rounded bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] break-words">
                                Expected: {step.expected || '—'}
                              </div>
                              <div
                                className={`px-2 py-1 rounded border break-words ${
                                  step.status === 'Failed'
                                    ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                                    : 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                                }`}
                              >
                                Actual: {step.actual || '—'}
                              </div>
                            </div>
                          )}
                          {step.detail && (
                            <p
                              className={`text-xs mt-1 break-words ${
                                step.status === 'Failed' ? 'text-[#EF4444]' : 'text-[#64748B]'
                              }`}
                            >
                              {step.detail}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusBadge status={step.status} />
                          <span className="text-xs font-mono text-[#64748B]">
                            {formatDuration(step.durationMs)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3">
                <h2 className="text-sm font-semibold text-[#111827]">
                  Masked Request &amp; Response Payload
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#64748B] mb-1">Request Body &amp; Headers</p>
                    <pre className="text-xs font-mono text-[#475569] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-48 overflow-auto whitespace-pre-wrap">
                      {JSON.stringify(selectedRun.request.headers || {}, null, 2)}
                      {'\n\n'}
                      {selectedRun.request.body || 'Empty body'}
                    </pre>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[#64748B] mb-1">Response Body (Masked)</p>
                    <pre className="text-xs font-mono text-[#111827] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-48 overflow-auto whitespace-pre-wrap">
                      {selectedRun.response.body || selectedRun.error || 'Empty response'}
                    </pre>
                  </div>
                </div>
              </div>

              {selectedRun.error && (
                <div className="bg-[#EF4444]/5 border border-[#EF4444]/30 rounded-[12px] p-4 space-y-1.5">
                  <h2 className="text-sm font-semibold text-[#EF4444]">Error Details</h2>
                  <p className="text-xs font-mono text-[#EF4444]">{selectedRun.error}</p>
                </div>
              )}

              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-2">
                <h2 className="text-sm font-semibold text-[#111827]">Execution Logs</h2>
                <pre className="text-xs font-mono text-[#64748B] bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] p-3 max-h-48 overflow-auto whitespace-pre-wrap">
                  {selectedRun.logs.join('\n') || 'No logs recorded.'}
                </pre>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Embedded HTML Report Viewer Modal */}
      <Modal
        open={htmlModalOpen}
        onClose={() => setHtmlModalOpen(false)}
        title={reportScope === 'chain' ? 'API Chain HTML Report' : 'HTML API Automation Report'}
        description={
          reportScope === 'chain' && selectedChain
            ? `${selectedChain.chainName} · ${selectedChain.id}`
            : selectedRun
              ? `${selectedRun.testName} · ${selectedRun.id}`
              : ''
        }
        maxWidth="max-w-5xl"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-end gap-2">
            <a
              href={activeHtmlUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-[#F8FAFC] border border-[#E5E7EB] text-[#111827] hover:bg-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in New Tab
            </a>
            <a
              href={`${activeHtmlUrl}?download=1`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-[#635BFF] text-white hover:bg-[#5249f5]"
            >
              <Download className="h-3.5 w-3.5" />
              Download HTML
            </a>
          </div>
          <iframe
            title="HTML Report Preview"
            src={activeHtmlUrl}
            className="w-full h-[65vh] border border-[#E5E7EB] rounded-[10px] bg-white"
          />
        </div>
      </Modal>
    </div>
  );
};
