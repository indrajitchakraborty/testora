import React, { useState } from 'react';
import {
  Square,
  Globe,
  RotateCcw,
  Download,
  Camera,
  FileBarChart2,
  PlayCircle,
  CheckCircle2,
  XCircle,
  Clock,
  SkipForward,
  FileText,
  ExternalLink,
  Wrench,
  Terminal,
  Bot,
  ShieldCheck,
  Layers,
  ListOrdered,
  Eye,
  ArrowLeft,
  EyeOff,
  Trash2,
  Cpu,
} from 'lucide-react';
import {
  BatchExecutionMode,
  WebAssertionResult,
  WebBatchRun,
  WebBatchRunItem,
  WebExecutionStep,
  WebRun,
} from '../../types';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import { LiveElapsed, LiveTimestamp } from '../ui/LiveTimestamp';
import { useConfirm } from '../ui/InteractionFeedbackProvider';
import { HeadlessExecutionGraphic } from './HeadlessExecutionGraphic';
import { downloadJson, formatBytes, formatDuration, formatRelativeDate } from '../../utils/helpers';

const LivePreviewImage: React.FC<{
  src: string;
  alt: string;
  className?: string;
}> = ({ src, alt, className = '' }) => {
  const [displaySrc, setDisplaySrc] = useState(src);

  React.useEffect(() => {
    if (!src) return;
    if (src.startsWith('data:')) {
      setDisplaySrc(src);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setDisplaySrc(src);
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  return <img src={displaySrc} alt={alt} className={className} decoding="async" />;
};

/* -------------------------------------------------------------------------- */
/*                         WEB TEST EXECUTION WORKSPACE                       */
/* -------------------------------------------------------------------------- */

interface WebExecutionViewProps {
  run: WebRun | null;
  onStop: () => void;
  onRunAgain: (testId: string) => void;
  onViewReport: () => void;
  onBackToParallel?: () => void;
  parallelCount?: number;
}

export const WebExecutionView: React.FC<WebExecutionViewProps> = ({
  run,
  onStop,
  onRunAgain,
  onViewReport,
  onBackToParallel,
  parallelCount = 0,
}) => {
  const [bottomTab, setBottomTab] = useState<'logs' | 'console' | 'errors'>('logs');
  const [selectedStepNum, setSelectedStepNum] = useState<number | null>(null);

  if (!run) {
    return (
      <EmptyState
        icon={PlayCircle}
        message="No active or selected web execution. Run a web test to monitor it here."
      />
    );
  }

  const completedSteps = run.steps.filter((s) => s.status !== 'Pending' && s.status !== 'Running').length;
  const progressPct =
    run.steps.length === 0 ? 0 : Math.round((completedSteps / run.steps.length) * 100);

  const runningStep = run.steps.find((s) => s.status === 'Running') || null;
  const selectedStep =
    (selectedStepNum != null ? run.steps.find((s) => s.stepNumber === selectedStepNum) : null) ||
    [...run.steps].reverse().find((s) => s.screenshotDataUrl || s.screenshotUrl) ||
    null;

  const isHeadless = run.executionMode === 'Headless';
  const activePreviewUrl = isHeadless
    ? null
    : run.status === 'Running' && run.previewFrameId
      ? `/api/execute-web/preview/${encodeURIComponent(run.id)}?frame=${run.previewFrameId}`
      : selectedStep?.screenshotDataUrl ||
        selectedStep?.screenshotUrl ||
        run.latestScreenshotUrl ||
        run.screenshotDataUrl ||
        null;

  const renderStepIcon = (step: WebExecutionStep) => {
    if (step.status === 'Passed') return <CheckCircle2 className="h-4 w-4 text-[#16A34A]" />;
    if (step.status === 'Failed') return <XCircle className="h-4 w-4 text-[#EF4444]" />;
    if (step.status === 'Running')
      return <span className="h-3.5 w-3.5 rounded-full border-2 border-[#3B82F6] border-t-transparent animate-spin" />;
    if (step.status === 'Skipped') return <SkipForward className="h-4 w-4 text-[#64748B]" />;
    return <Clock className="h-4 w-4 text-[#94A3B8]" />;
  };

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          {onBackToParallel && (
            <button
              type="button"
              onClick={onBackToParallel}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#635BFF] hover:underline cursor-pointer mb-1"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Parallel Browsers{parallelCount > 1 ? ` (${parallelCount})` : ''}
            </button>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-base font-semibold text-[#111827]">{run.testName}</h1>
            <StatusBadge status={run.status} />
            {run.aiAgentName && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#635BFF]/10 text-[#635BFF]">
                <Bot className="h-3 w-3" />
                Agent: {run.aiAgentName}
                {run.llmModel ? ` (${run.llmModel})` : ''}
              </span>
            )}
            {run.skillUsed && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#3B82F6]/10 text-[#3B82F6]">
                <Terminal className="h-3 w-3" />
                Skill: {run.skillUsed}
              </span>
            )}
            {run.engine === 'playwright-mcp' && run.discoveredMcpTools && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#635BFF]/10 text-[#635BFF]">
                <Wrench className="h-3 w-3" />
                {run.discoveredMcpTools.length} MCP tools
              </span>
            )}
          </div>
          {run.aiAgentFallbackReason && (
            <p className="text-[11px] text-[#B45309]">
              Agent fallback notice: {run.aiAgentFallbackReason}
            </p>
          )}
          <p className="text-xs text-[#64748B]">
            {run.projectName} · {run.engine === 'playwright-mcp' ? 'Playwright MCP' : 'Playwright CLI'} ·{' '}
            {run.browser} ({run.executionMode})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {run.status === 'Running' ? (
            <Button variant="danger" size="sm" onClick={onStop}>
              <Square className="h-3.5 w-3.5" />
              Stop Execution
            </Button>
          ) : (
            <>
              {run.reportFiles?.htmlReady && (
                <a
                  href={`${run.reportFiles.htmlUrl}?download=1`}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
                >
                  <Download className="h-3.5 w-3.5" />
                  HTML
                </a>
              )}
              {run.reportFiles?.pdfReady && (
                <a
                  href={`${run.reportFiles.pdfUrl}?download=1`}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  PDF
                </a>
              )}
              <Button variant="secondary" size="sm" onClick={onViewReport}>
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

      {/* Split-Panel Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Panel: Execution Steps */}
        <div className="lg:col-span-5 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Execution Steps
            </h2>
            <span className="text-xs text-[#64748B]">
              {completedSteps}/{run.steps.length}
            </span>
          </div>

          <div className="divide-y divide-[#E5E7EB] max-h-[420px] overflow-y-auto">
            {run.steps.map((step) => {
              const isSelected = selectedStep?.stepNumber === step.stepNumber;
              const hasShot = Boolean(step.screenshotDataUrl || step.screenshotUrl);
              return (
                <div
                  key={step.stepNumber}
                  onClick={() => hasShot && setSelectedStepNum(step.stepNumber)}
                  className={`px-4 py-3 flex items-start gap-3 transition-colors ${
                    hasShot ? 'cursor-pointer hover:bg-[#F8FAFC]' : ''
                  } ${isSelected ? 'bg-[#635BFF]/5' : ''}`}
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

                    {(step.skillUsed || step.toolUsed || (step.attempts && step.attempts > 1)) && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {step.skillUsed && (
                          <span className="px-1.5 py-0.5 rounded bg-[#3B82F6]/10 text-[#3B82F6] text-[10px] font-mono">
                            Skill: {step.skillUsed}
                          </span>
                        )}
                        {step.toolUsed && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] text-[10px] font-mono">
                            Tool: {step.toolUsed}
                          </span>
                        )}
                        {step.attempts && step.attempts > 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F59E0B]/10 text-[#B45309] text-[10px] font-mono">
                            Attempts: {step.attempts}
                          </span>
                        )}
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
              );
            })}
          </div>
        </div>

        {/* Right Panel: Browser Preview */}
        <div className="lg:col-span-7 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden flex flex-col">
          {/* Browser Toolbar */}
          <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E5E7EB] flex items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#E5E7EB]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#E5E7EB]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#E5E7EB]" />
            </div>
            <div className="flex-1 flex items-center gap-2 bg-white border border-[#E5E7EB] rounded-[8px] px-2.5 py-1 text-xs text-[#64748B] truncate">
              <Globe className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" />
              <span className="truncate font-mono">{run.targetUrl}</span>
            </div>
          </div>

          {/* Preview Body */}
          <div className="flex-1 p-4 min-h-[360px] flex flex-col justify-between bg-[#F8FAFC]/40">
            {isHeadless ? (
              <div className="flex-1 flex flex-col justify-center">
                <HeadlessExecutionGraphic
                  browser={run.browser}
                  engine={run.engine}
                  status={run.status}
                  activeStepAction={runningStep?.action || selectedStep?.action}
                  completedSteps={completedSteps}
                  totalSteps={run.steps.length}
                />
              </div>
            ) : activePreviewUrl ? (
              <div className="space-y-3">
                <div className="relative rounded-[10px] border border-[#E5E7EB] bg-white overflow-hidden shadow-2xs">
                  {run.status === 'Running' && run.executionMode === 'Headed' && (
                    <span className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#111827]/80 text-white text-[10px] font-semibold tracking-wide">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E] animate-pulse" />
                      LIVE
                    </span>
                  )}
                  <LivePreviewImage
                    src={activePreviewUrl}
                    alt={`Step ${selectedStep?.stepNumber || ''} preview of ${run.targetUrl}`}
                    className="w-full h-auto max-h-[320px] object-contain bg-white"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] bg-white border border-[#E5E7EB] rounded-[10px] px-3.5 py-2">
                  <span className="inline-flex items-center gap-1.5 text-[#111827] font-medium truncate">
                    <Camera className="h-3.5 w-3.5 text-[#635BFF] shrink-0" />
                    {selectedStep
                      ? `Step ${selectedStep.stepNumber}: ${selectedStep.action}`
                      : run.pageSnapshot?.title || run.targetUrl}
                  </span>
                  <span className="font-mono">
                    {run.status === 'Running' && run.executionMode === 'Headed'
                      ? 'Live frame'
                      : `HTTP ${run.pageSnapshot?.statusCode || 200}`} ·{' '}
                    {formatRelativeDate(selectedStep?.completedAt || run.completedAt || run.startedAt)}
                  </span>
                </div>
              </div>
            ) : run.status === 'Running' ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center gap-3">
                <div className="h-9 w-9 rounded-full border-2 border-[#635BFF] border-t-transparent animate-spin" />
                <div>
                  <p className="text-sm font-medium text-[#111827]">Launching browser session...</p>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Connecting to {run.targetUrl}
                  </p>
                </div>
              </div>
            ) : run.pageSnapshot ? (
              <div className="space-y-4">
                <div className="bg-white border border-[#E5E7EB] rounded-[10px] p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#111827]">
                      {run.pageSnapshot.title || 'Target Document'}
                    </span>
                    <StatusBadge
                      status={run.pageSnapshot.statusCode >= 400 || run.pageSnapshot.statusCode === 0 ? 'Failed' : 'Passed'}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-[#64748B]">
                    HTTP {run.pageSnapshot.statusCode} · {run.pageSnapshot.contentType || 'text/html'} ·{' '}
                    {formatBytes(run.pageSnapshot.htmlBytes)}
                  </p>
                  {run.pageSnapshot.textPreview && (
                    <div className="mt-2 pt-2 border-t border-[#E5E7EB] text-xs text-[#64748B] leading-relaxed max-h-40 overflow-y-auto">
                      {run.pageSnapshot.textPreview}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-[#64748B]">
                No browser preview snapshot captured for this run.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Assertions Panel (Expected vs Actual) */}
      {(run.assertions || []).length > 0 && (
        <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E5E7EB] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#635BFF]" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Test Assertions — Expected vs Actual
              </h2>
            </div>
            <span className="text-xs font-medium text-[#111827]">
              {(run.assertions || []).filter((a) => a.passed).length}/{(run.assertions || []).length} passed
            </span>
          </div>
          <div className="divide-y divide-[#E5E7EB]">
            {(run.assertions || []).map((a: WebAssertionResult) => (
              <div key={a.id} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  {a.passed ? (
                    <CheckCircle2 className="h-4 w-4 text-[#16A34A] mt-0.5 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-[#EF4444] mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-[#111827]">{a.label}</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] text-[10px] font-mono">
                        {a.type}
                      </span>
                      {a.target && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F8FAFC] border border-[#E5E7EB] text-[#64748B] text-[10px] font-mono">
                          target: {a.target}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono">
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
                    {a.error && <p className="text-xs text-[#EF4444]">{a.error}</p>}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={a.passed ? 'Passed' : 'Failed'} />
                  <span className="text-[11px] font-mono text-[#64748B]">
                    {formatDuration(a.durationMs)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* REA Analysis, Site Inspection, AI Plan & Recovery Investigation */}
      {(run.reaAnalysis || run.inspectionSummary || run.aiPlanSummary || (run.recoveryHistory && run.recoveryHistory.length > 0)) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {(run.reaAnalysis || run.inspectionSummary || run.aiPlanSummary) && (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bot className="h-4 w-4 text-[#635BFF]" />
                  <h2 className="text-sm font-semibold text-[#111827]">
                    REA Inspection &amp; AI Plan
                  </h2>
                </div>
                {run.reaAnalysis && (
                  <StatusBadge status={run.reaAnalysis.connected ? 'Connected' : 'Disconnected'} />
                )}
              </div>

              {run.aiPlanSummary && (
                <p className="text-xs text-[#334155] rounded-[8px] bg-[#F8FAFC] border border-[#E5E7EB] px-3 py-2">
                  {run.aiPlanSummary}
                </p>
              )}

              {run.inspectionSummary && (
                <p className="text-xs text-[#64748B]">
                  Inspected: <strong className="text-[#111827]">{run.inspectionSummary.inputsCount ?? 0}</strong> input(s) ·{' '}
                  <strong className="text-[#111827]">{run.inspectionSummary.buttonsCount ?? 0}</strong> button(s) ·{' '}
                  <strong className="text-[#111827]">{run.inspectionSummary.linksCount ?? 0}</strong> link(s)
                  {run.inspectionSummary.statusCode ? ` · HTTP ${run.inspectionSummary.statusCode}` : ''}
                </p>
              )}

              {run.reaAnalysis && (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-[#475569]">
                    {run.reaAnalysis.connected
                      ? `REA CDP tools: ${(run.reaAnalysis.toolsUsed || []).join(', ')}${
                          run.reaAnalysis.evidenceIds?.length
                            ? ` · Evidence: ${run.reaAnalysis.evidenceIds.join(', ')}`
                            : ''
                        } · A11y nodes: ${run.reaAnalysis.accessibilityNodeCount ?? 'n/a'} · Network: ${
                          run.reaAnalysis.networkRequestCount ?? 0
                        }`
                      : `REA unavailable during run (${run.reaAnalysis.error || 'disconnected'}); continued cleanly with Playwright.`}
                  </p>
                  {run.reaAnalysis.securityAudit && (
                    <div className="rounded-[8px] border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-2 text-[11px] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#111827]">
                          REA Passive Security Audit ({run.reaAnalysis.securityAudit.findings.length} finding(s))
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            run.reaAnalysis.securityAudit.riskLevel === 'high'
                              ? 'bg-[#FEE2E2] text-[#B91C1C]'
                              : run.reaAnalysis.securityAudit.riskLevel === 'medium'
                                ? 'bg-[#FEF3C7] text-[#92400E]'
                                : 'bg-[#DCFCE7] text-[#15803D]'
                          }`}
                        >
                          {run.reaAnalysis.securityAudit.riskLevel}
                        </span>
                      </div>
                      {run.reaAnalysis.securityAudit.findings.slice(0, 3).map((f) => (
                        <p key={f.id} className="text-[#475569]">
                          • <strong>{f.title}</strong> ({f.source})
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {run.governance && (
                <div className="rounded-[8px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[11px] text-[#166534] space-y-0.5">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>AI Data Security &amp; Governance Audit</span>
                  </div>
                  <p>
                    Mode: <strong>{run.governance.mode}</strong> · Zero-Retention / No LLM Memory:{' '}
                    <strong>{run.governance.zeroRetentionMode ? 'Enforced' : 'Off'}</strong> · Raw Secrets Sent to LLM:{' '}
                    <strong>{run.governance.llmReceivedSecrets ? 'Yes' : 'No (0 bytes)'}</strong> · Redacted:{' '}
                    <strong>{run.governance.redactedCount}</strong>
                  </p>
                </div>
              )}
            </div>
          )}

          {run.recoveryHistory && run.recoveryHistory.length > 0 && (
            <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wrench className="h-4 w-4 text-[#F59E0B]" />
                  <h2 className="text-sm font-semibold text-[#111827]">
                    Failure Investigation &amp; Recovery ({run.recoveryHistory.length})
                  </h2>
                </div>
              </div>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {run.recoveryHistory.map((rec, idx) => (
                  <div
                    key={idx}
                    className="rounded-[8px] border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#111827]">
                        Step {rec.stepNumber} (Attempt #{rec.attempt})
                      </span>
                      <StatusBadge status={rec.recovered ? 'Passed' : 'Failed'} />
                    </div>
                    <p className="text-[#EF4444] break-words">{rec.issue}</p>
                    <p className="text-[#64748B]">{rec.investigation}</p>
                    <p className="text-[#111827] font-medium">{rec.recoveryAction}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Panel */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            {(
              [
                ['logs', `Execution Logs (${run.logs.length})`],
                ['console', `Console (${run.console.length})`],
                ['errors', `Errors (${run.errors.length})`],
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
                      : run.status === 'Running'
                        ? 'bg-[#635BFF] animate-progress-pulse'
                        : 'bg-[#16A34A]'
                  }`}
                  style={{ width: `${run.status === 'Running' ? Math.max(25, progressPct) : 100}%` }}
                />
              </div>
              <span>{run.status === 'Running' ? 'Running' : run.status}</span>
            </div>
            <span className="font-mono">{formatDuration(run.durationMs)}</span>
          </div>
        </div>

        <div className="p-4 max-h-48 overflow-y-auto font-mono text-xs bg-[#F8FAFC]/50 space-y-1">
          {bottomTab === 'logs' &&
            (run.logs.length > 0 ? (
              run.logs.map((line, i) => (
                <div key={i} className="text-[#111827]">
                  {line}
                </div>
              ))
            ) : (
              <div className="text-[#94A3B8]">No execution logs recorded.</div>
            ))}
          {bottomTab === 'console' &&
            (run.console.length > 0 ? (
              run.console.map((line, i) => (
                <div key={i} className="text-[#64748B]">
                  {line}
                </div>
              ))
            ) : (
              <div className="text-[#94A3B8]">No console messages captured.</div>
            ))}
          {bottomTab === 'errors' &&
            (run.errors.length > 0 ? (
              run.errors.map((line, i) => (
                <div key={i} className="text-[#EF4444]">
                  {line}
                </div>
              ))
            ) : (
              <div className="text-[#16A34A]">No errors detected.</div>
            ))}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                      PARALLEL / SEQUENTIAL SUITE MONITOR                   */
/* -------------------------------------------------------------------------- */

interface WebParallelExecutionViewProps {
  runs: WebRun[];
  onStopRun: (runId: string) => void;
  onStopAll: (runIds: string[]) => void;
  onSelectRun: (runId: string) => void;
  onRunAgain: (testId: string) => void;
  onViewReport: (runId: string) => void;
}

export const WebParallelExecutionView: React.FC<WebParallelExecutionViewProps> = ({
  runs,
  onStopRun,
  onStopAll,
  onSelectRun,
  onRunAgain,
  onViewReport,
}) => {
  const runningIds = runs.filter((r) => r.status === 'Running').map((r) => r.id);
  const passedCount = runs.filter((r) => r.status === 'Passed').length;
  const failedCount = runs.filter((r) => r.status === 'Failed').length;
  const stoppedCount = runs.filter((r) => r.status === 'Stopped').length;
  const completedCount = passedCount + failedCount + stoppedCount;
  const primaryRun = runs[0];

  const renderStepMiniIcon = (step: WebExecutionStep) => {
    if (step.status === 'Passed') return <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A] shrink-0" />;
    if (step.status === 'Failed') return <XCircle className="h-3.5 w-3.5 text-[#EF4444] shrink-0" />;
    if (step.status === 'Running')
      return <span className="h-3 w-3 rounded-full border-2 border-[#3B82F6] border-t-transparent animate-spin shrink-0" />;
    if (step.status === 'Skipped') return <SkipForward className="h-3.5 w-3.5 text-[#94A3B8] shrink-0" />;
    return <Clock className="h-3.5 w-3.5 text-[#94A3B8] shrink-0" />;
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-base font-semibold text-[#111827]">
              {primaryRun?.testName || 'Parallel Browser Execution'}
            </h1>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#635BFF]/10 text-[#635BFF]">
              <Layers className="h-3 w-3" />
              Parallel · {runs.length} Browsers
            </span>
            {primaryRun && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F1F5F9] text-[#475569]">
                {primaryRun.executionMode === 'Headless' ? (
                  <EyeOff className="h-3 w-3" />
                ) : (
                  <Eye className="h-3 w-3 text-[#635BFF]" />
                )}
                {primaryRun.executionMode}
              </span>
            )}
          </div>
          <p className="text-xs text-[#64748B]">
            {completedCount}/{runs.length} completed · Passed: {passedCount} · Failed: {failedCount}
            {runningIds.length > 0 ? ` · Running: ${runningIds.length}` : ''}
            {stoppedCount > 0 ? ` · Stopped: ${stoppedCount}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {runningIds.length > 0 ? (
            <Button variant="danger" size="sm" onClick={() => onStopAll(runningIds)}>
              <Square className="h-3.5 w-3.5" />
              Stop All ({runningIds.length})
            </Button>
          ) : (
            primaryRun && (
              <Button size="sm" onClick={() => onRunAgain(primaryRun.testId)}>
                <RotateCcw className="h-3.5 w-3.5" />
                Run All Again
              </Button>
            )
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
        {runs.map((run) => {
          const completedSteps = run.steps.filter(
            (step) => step.status !== 'Pending' && step.status !== 'Running'
          ).length;
          const progressPct =
            run.steps.length === 0 ? 0 : Math.round((completedSteps / run.steps.length) * 100);
          const isHeaded = run.executionMode === 'Headed';
          const liveFrame =
            isHeaded && run.status === 'Running' && run.previewFrameId
              ? `/api/execute-web/preview/${encodeURIComponent(run.id)}?frame=${run.previewFrameId}`
              : isHeaded
                ? run.latestScreenshotUrl || run.screenshotDataUrl || null
                : null;
          const passedAssertions = (run.assertions || []).filter((a) => a.passed).length;

          return (
            <section
              key={run.id}
              className="min-w-0 overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white flex flex-col justify-between"
            >
              <div>
                <header className="flex items-start justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-[#111827]">{run.browser}</p>
                      <span className="text-[11px] text-[#64748B] font-mono">
                        {formatDuration(run.durationMs)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-[#64748B]">
                      {run.executionMode} · {completedSteps}/{run.steps.length} steps
                      {(run.assertions || []).length > 0
                        ? ` · ${passedAssertions}/${run.assertions!.length} assertions`
                        : ''}
                      {run.reaAnalysis?.connected ? ' · REA ✓' : ''}
                      {(run.recoveryHistory?.length || 0) > 0
                        ? ` · ${run.recoveryHistory!.length} recovery`
                        : ''}
                    </p>
                  </div>
                  <StatusBadge status={run.status} />
                </header>

                {/* Progress Bar */}
                <div className="w-full h-1 bg-[#F1F5F9] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      run.status === 'Failed'
                        ? 'bg-[#EF4444]'
                        : run.status === 'Stopped'
                          ? 'bg-[#F59E0B]'
                          : run.status === 'Running'
                            ? 'bg-[#635BFF] animate-progress-pulse'
                            : 'bg-[#16A34A]'
                    }`}
                    style={{ width: `${run.status === 'Running' ? Math.max(15, progressPct) : 100}%` }}
                  />
                </div>

                {/* Live Browser Preview (Headed) or Graphics Animation (Headless) */}
                <div className="relative flex min-h-[190px] items-center justify-center bg-[#F8FAFC] p-2.5 border-b border-[#E5E7EB]">
                  {!isHeaded ? (
                    <HeadlessExecutionGraphic
                      compact
                      browser={run.browser}
                      engine={run.engine}
                      status={run.status}
                      activeStepAction={
                        run.steps.find((s) => s.status === 'Running')?.action ||
                        [...run.steps].reverse().find((s) => s.status !== 'Pending')?.action
                      }
                      completedSteps={completedSteps}
                      totalSteps={run.steps.length}
                    />
                  ) : liveFrame ? (
                    <div className="relative w-full">
                      {run.status === 'Running' && (
                        <span className="absolute top-2 right-2 z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#111827]/80 text-white text-[10px] font-semibold">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E] animate-pulse" />
                          LIVE
                        </span>
                      )}
                      <LivePreviewImage
                        src={liveFrame}
                        alt={`${run.browser} live browser session`}
                        className="max-h-[220px] w-full rounded-[8px] border border-[#E5E7EB] bg-white object-contain"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center gap-2 px-3">
                      {run.status === 'Running' ? (
                        <>
                          <div className="h-7 w-7 rounded-full border-2 border-[#635BFF] border-t-transparent animate-spin" />
                          <p className="text-xs text-[#64748B]">
                            Launching {run.browser} session...
                          </p>
                        </>
                      ) : (
                        <p className="text-xs text-[#64748B]">No preview captured.</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Live Steps Feed */}
                <div className="divide-y divide-[#E5E7EB] max-h-40 overflow-y-auto">
                  {run.steps.map((step) => (
                    <div
                      key={step.stepNumber}
                      className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {renderStepMiniIcon(step)}
                        <span className="truncate text-[#111827]" title={step.action}>
                          {step.stepNumber}. {step.action}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-[#64748B] shrink-0">
                        {formatDuration(step.durationMs)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 p-3.5 border-t border-[#E5E7EB] bg-[#F8FAFC]/40">
                <p className="truncate text-[11px] font-mono text-[#64748B]" title={run.targetUrl}>
                  {run.targetUrl}
                </p>
                {run.errors[0] && (
                  <p className="line-clamp-2 text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded-[8px] px-2.5 py-1.5">
                    {run.errors[0]}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {run.status === 'Running' && (
                    <Button size="sm" variant="danger" onClick={() => onStopRun(run.id)}>
                      <Square className="h-3.5 w-3.5" />
                      Stop
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => onSelectRun(run.id)}>
                    <Eye className="h-3.5 w-3.5" />
                    Logs & Details
                  </Button>
                  {run.status !== 'Running' && (
                    <Button size="sm" variant="secondary" onClick={() => onViewReport(run.id)}>
                      <FileBarChart2 className="h-3.5 w-3.5" />
                      Report
                    </Button>
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};

interface WebBatchExecutionViewProps {
  batch: WebBatchRun | null;
  runs: WebRun[];
  onStopBatch: (batchId: string) => void;
  onStopItemRun: (runId: string) => void;
  onInspectRun: (runId: string) => void;
  onViewSuiteReport: (batchId: string) => void;
  onRerunBatch: (
    testIds: string[],
    mode: BatchExecutionMode,
    concurrency: number,
    name?: string,
    browsers?: WebRun['browser'][],
    browserMode?: WebRun['executionMode']
  ) => void;
}

export const WebBatchExecutionView: React.FC<WebBatchExecutionViewProps> = ({
  batch,
  runs,
  onStopBatch,
  onStopItemRun,
  onInspectRun,
  onViewSuiteReport,
  onRerunBatch,
}) => {
  if (!batch) {
    return (
      <EmptyState
        icon={Layers}
        message="No suite or parallel execution selected. Select tests on the Web Tests screen and click Run Parallel or Run One by One."
      />
    );
  }

  const finishedCount = batch.passedTests + batch.failedTests + batch.stoppedTests;
  const progressPct =
    batch.totalTests === 0 ? 0 : Math.round((finishedCount / batch.totalTests) * 100);
  const timeSavedMs = Math.max(0, (batch.cumulativeDurationMs || 0) - (batch.durationMs || 0));
  const failedTestIds = Array.from(
    new Set(batch.items.filter((i) => i.status === 'Failed').map((i) => i.testId))
  );
  const uniqueBatchTestIds = Array.from(new Set(batch.items.map((i) => i.testId)));
  const uniqueBatchBrowsers = Array.from(new Set(batch.items.map((i) => i.browser)));

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-base font-semibold text-[#111827]">{batch.name}</h1>
            <StatusBadge status={batch.status} />
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#635BFF]/10 text-[#635BFF]">
              {batch.mode === 'parallel' ? (
                <>
                  <Layers className="h-3 w-3" />
                  Parallel ({batch.concurrency} workers)
                </>
              ) : (
                <>
                  <ListOrdered className="h-3 w-3" />
                  Sequential (One by One)
                </>
              )}
            </span>
          </div>
          <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-1.5">
            <span>
              {finishedCount}/{batch.totalTests} completed · Passed: {batch.passedTests} · Failed:{' '}
              {batch.failedTests} · Running: {batch.runningTests} · Queued: {batch.queuedTests} · Wall:{' '}
              <LiveElapsed
                startedAt={batch.startedAt}
                durationMs={batch.durationMs}
                running={batch.status === 'Running'}
              />
              {batch.mode === 'parallel' && timeSavedMs > 0
                ? ` · Saved ${formatDuration(timeSavedMs)}`
                : ''}
            </span>
            <span>·</span>
            <LiveTimestamp iso={batch.startedAt} prefix="Started:" />
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {batch.status === 'Running' ? (
            <Button variant="danger" size="sm" onClick={() => onStopBatch(batch.id)}>
              <Square className="h-3.5 w-3.5" />
              Stop Suite
            </Button>
          ) : (
            <>
              {batch.reportFiles?.htmlReady && (
                <a
                  href={`${batch.reportFiles.htmlUrl}?download=1`}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Suite HTML
                </a>
              )}
              {batch.reportFiles?.pdfReady && (
                <a
                  href={`${batch.reportFiles.pdfUrl}?download=1`}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Suite PDF
                </a>
              )}
              <Button variant="secondary" size="sm" onClick={() => onViewSuiteReport(batch.id)}>
                <FileBarChart2 className="h-3.5 w-3.5" />
                View Suite Report
              </Button>
              {failedTestIds.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    onRerunBatch(
                      failedTestIds,
                      batch.mode,
                      batch.concurrency,
                      `${batch.name} (Retry Failed)`,
                      uniqueBatchBrowsers,
                      batch.browserMode
                    )
                  }
                >
                  Retry Failed ({failedTestIds.length})
                </Button>
              )}
              <Button
                size="sm"
                onClick={() =>
                  onRerunBatch(
                    uniqueBatchTestIds,
                    batch.mode,
                    batch.concurrency,
                    batch.name,
                    uniqueBatchBrowsers,
                    batch.browserMode
                  )
                }
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Re-run Suite
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Overall Progress Bar */}
      <div className="bg-white border border-[#E5E7EB] rounded-[12px] px-4 py-3 space-y-2">
        <div className="flex items-center justify-between text-xs text-[#64748B]">
          <span>Suite Progress</span>
          <span className="font-mono font-medium text-[#111827]">{progressPct}%</span>
        </div>
        <div className="w-full h-2 rounded-full bg-[#F1F5F9] overflow-hidden">
          <div
            className={`h-full transition-all duration-200 ${
              batch.failedTests > 0
                ? 'bg-[#EF4444]'
                : batch.status === 'Running'
                  ? 'bg-[#635BFF] animate-progress-pulse'
                  : 'bg-[#16A34A]'
            }`}
            style={{ width: `${batch.status === 'Running' ? Math.max(8, progressPct) : 100}%` }}
          />
        </div>
      </div>

      {/* Per-Test Worker Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {batch.items.map((item: WebBatchRunItem, idx) => {
          const linkedRun = item.runId ? runs.find((r) => r.id === item.runId) : undefined;
          const effectiveMode =
            linkedRun?.executionMode || item.executionMode || batch.browserMode || 'Headless';
          const isHeadless = effectiveMode === 'Headless';
          const previewSrc = isHeadless
            ? null
            : linkedRun?.status === 'Running' &&
                linkedRun?.executionMode === 'Headed' &&
                linkedRun?.previewFrameId
              ? `/api/execute-web/preview/${encodeURIComponent(linkedRun.id)}?frame=${linkedRun.previewFrameId}`
              : linkedRun?.latestScreenshotUrl ||
                linkedRun?.screenshotDataUrl ||
                item.latestScreenshotUrl ||
                null;
          const activeBatchStep = linkedRun
            ? linkedRun.steps.find((s) => s.status === 'Running')?.action ||
              [...linkedRun.steps].reverse().find((s) => s.status !== 'Pending')?.action
            : undefined;
          return (
            <div
              key={`${item.testId}-${idx}`}
              className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#111827] truncate">
                        {item.testName}
                      </span>
                      {item.workerIndex && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] text-[10px] font-mono">
                          Worker #{item.workerIndex}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#64748B] truncate mt-0.5">
                      {item.projectName} · {item.browser} · {item.websiteUrl}
                    </p>
                  </div>
                  <StatusBadge status={item.status} />
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                  <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] px-2.5 py-1.5">
                    <span className="text-[10px] text-[#64748B] block">Steps</span>
                    <span className="font-semibold text-[#111827]">
                      {item.stepsPassed}/{item.stepsTotal}
                    </span>
                  </div>
                  <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] px-2.5 py-1.5">
                    <span className="text-[10px] text-[#64748B] block">Assertions</span>
                    <span className="font-semibold text-[#111827]">
                      {item.assertionsPassed}/{item.assertionsTotal}
                    </span>
                  </div>
                  <div className="bg-[#F8FAFC] border border-[#E5E7EB] rounded-[8px] px-2.5 py-1.5">
                    <span className="text-[10px] text-[#64748B] block">Duration</span>
                    <span className="font-mono font-semibold text-[#111827]">
                      {formatDuration(item.durationMs)}
                    </span>
                  </div>
                </div>

                {isHeadless ? (
                  <HeadlessExecutionGraphic
                    compact
                    browser={item.browser}
                    engine={item.engine}
                    status={item.status}
                    activeStepAction={activeBatchStep}
                    completedSteps={item.stepsPassed}
                    totalSteps={item.stepsTotal}
                  />
                ) : (
                  previewSrc && (
                    <div className="rounded-[8px] border border-[#E5E7EB] overflow-hidden bg-[#F8FAFC]">
                      <LivePreviewImage
                        src={previewSrc}
                        alt={`${item.testName} preview`}
                        className="w-full h-36 object-contain bg-white"
                      />
                    </div>
                  )
                )}

                {item.error && (
                  <p className="text-xs text-[#EF4444] bg-[#FEF2F2] border border-[#FECACA] rounded-[8px] px-2.5 py-1.5 break-words">
                    {item.error}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
                {item.status === 'Running' && item.runId && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => onStopItemRun(item.runId!)}
                  >
                    <Square className="h-3 w-3" />
                    Stop
                  </Button>
                )}
                {item.runId && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onInspectRun(item.runId!)}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Inspect Run
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                              WEB TEST REPORTS                              */
/* -------------------------------------------------------------------------- */

interface WebReportsViewProps {
  runs: WebRun[];
  batchRuns?: WebBatchRun[];
  selectedRunId: string | null;
  selectedBatchId?: string | null;
  onSelectRun: (runId: string) => void;
  onSelectBatch?: (batchId: string) => void;
  onRunAgain: (testId: string) => void;
  onRetryFailed: (run: WebRun) => void;
  onRerunBatch?: (
    testIds: string[],
    mode: BatchExecutionMode,
    concurrency: number,
    name?: string,
    browsers?: WebRun['browser'][],
    browserMode?: WebRun['executionMode']
  ) => void;
  onDeleteRuns?: (runIds: string[]) => void;
  onDeleteBatches?: (batchIds: string[]) => void;
}

export const WebReportsView: React.FC<WebReportsViewProps> = ({
  runs,
  batchRuns = [],
  selectedRunId,
  selectedBatchId = null,
  onSelectRun,
  onSelectBatch,
  onRunAgain,
  onRetryFailed,
  onRerunBatch,
  onDeleteRuns,
  onDeleteBatches,
}) => {
  const confirm = useConfirm();
  const [reportScope, setReportScope] = useState<'single' | 'suite'>(
    selectedBatchId && batchRuns.length > 0 ? 'suite' : 'single'
  );
  const [screenshotModalOpen, setScreenshotModalOpen] = useState(false);
  const [htmlModalOpen, setHtmlModalOpen] = useState(false);
  const [checkedRunIds, setCheckedRunIds] = useState<string[]>([]);
  const [checkedBatchIds, setCheckedBatchIds] = useState<string[]>([]);

  const selectedRun = runs.find((r) => r.id === selectedRunId) || runs[0] || null;
  const selectedBatch = batchRuns.find((b) => b.id === selectedBatchId) || batchRuns[0] || null;

  if (reportScope === 'suite' && batchRuns.length === 0 && runs.length > 0) {
    // fallback gracefully if no batch runs exist
  }

  if (!selectedRun && !selectedBatch) {
    return (
      <div className="space-y-4 animate-fade-in">
        <h1 className="text-xl font-semibold text-[#111827]">Web Test Reports</h1>
        <EmptyState
          icon={FileBarChart2}
          message="No web test reports yet. Execute a web test or parallel suite to generate a detailed report."
        />
      </div>
    );
  }

  const activeHtmlUrl =
    reportScope === 'suite' && selectedBatch
      ? selectedBatch.reportFiles?.htmlUrl ||
        `/api/batch-reports/${encodeURIComponent(selectedBatch.id)}/html`
      : selectedRun
        ? selectedRun.reportFiles?.htmlUrl || `/api/reports/${encodeURIComponent(selectedRun.id)}/html`
        : '';

  const renderSuiteReports = () => {
    if (!selectedBatch) {
      return (
        <EmptyState
          icon={Layers}
          message="No parallel or sequential suite reports yet. Run multiple tests together to generate a combined suite report."
        />
      );
    }
    const batchPdfUrl =
      selectedBatch.reportFiles?.pdfUrl ||
      `/api/batch-reports/${encodeURIComponent(selectedBatch.id)}/pdf`;
    const timeSavedMs = Math.max(
      0,
      (selectedBatch.cumulativeDurationMs || 0) - (selectedBatch.durationMs || 0)
    );
    const linkedRuns = selectedBatch.items
      .map((item) => ({
        item,
        run: item.runId ? runs.find((r) => r.id === item.runId) : undefined,
      }));
    const failedTestIds = Array.from(
      new Set(
        selectedBatch.items
          .filter((i) => i.status === 'Failed')
          .map((i) => i.testId)
      )
    );
    const uniqueBatchTestIds = Array.from(new Set(selectedBatch.items.map((i) => i.testId)));
    const uniqueBatchBrowsers = Array.from(new Set(selectedBatch.items.map((i) => i.browser)));

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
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
              href={batchPdfUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              View PDF
            </a>
            <a
              href={`${batchPdfUrl}?download=1`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-xs font-medium bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F8FAFC]"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </a>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => downloadJson(`${selectedBatch.name}-suite-report.json`, { batch: selectedBatch, runs: linkedRuns.map((x) => x.run).filter(Boolean) })}
            >
              JSON
            </Button>
          </div>
          {onRerunBatch && (
            <div className="flex items-center gap-2">
              {failedTestIds.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    onRerunBatch(
                      failedTestIds,
                      selectedBatch.mode,
                      selectedBatch.concurrency,
                      `${selectedBatch.name} (Retry Failed)`,
                      uniqueBatchBrowsers,
                      selectedBatch.browserMode
                    )
                  }
                >
                  Retry Failed ({failedTestIds.length})
                </Button>
              )}
              <Button
                size="sm"
                onClick={() =>
                  onRerunBatch(
                    uniqueBatchTestIds,
                    selectedBatch.mode,
                    selectedBatch.concurrency,
                    selectedBatch.name,
                    uniqueBatchBrowsers,
                    selectedBatch.browserMode
                  )
                }
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Re-run Suite
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden self-start">
            {onDeleteBatches && batchRuns.length > 0 && (
              <div className="px-3.5 py-2.5 border-b border-[#E5E7EB] bg-[#F8FAFC] flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={
                      batchRuns.length > 0 &&
                      batchRuns.every((b) => checkedBatchIds.includes(b.id))
                    }
                    onChange={(e) =>
                      setCheckedBatchIds(e.target.checked ? batchRuns.map((b) => b.id) : [])
                    }
                    className="h-3.5 w-3.5 accent-[#635BFF] cursor-pointer"
                  />
                  <span>All ({batchRuns.length})</span>
                </label>
                {checkedBatchIds.length > 0 && (
                  <Button
                    size="sm"
                    variant="danger"
                    data-has-confirm="true"
                    onClick={async () => {
                      const ok = await confirm({
                        title: `Delete ${checkedBatchIds.length} Suite Report(s)`,
                        message: `Delete ${checkedBatchIds.length} selected suite report(s) from disk & history?`,
                        confirmLabel: `Delete (${checkedBatchIds.length})`,
                        variant: 'danger',
                      });
                      if (!ok) return;
                      onDeleteBatches(checkedBatchIds);
                      setCheckedBatchIds([]);
                    }}
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete ({checkedBatchIds.length})
                  </Button>
                )}
              </div>
            )}
            <div className="divide-y divide-[#E5E7EB] max-h-[640px] overflow-y-auto">
              {batchRuns.map((b) => (
                <div
                  key={b.id}
                  className={`px-3.5 py-3 flex items-start gap-2.5 transition-colors ${
                    b.id === selectedBatch.id ? 'bg-[#635BFF]/5' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  {onDeleteBatches && (
                    <input
                      type="checkbox"
                      aria-label={`Select suite report ${b.name}`}
                      checked={checkedBatchIds.includes(b.id)}
                      onChange={(e) =>
                        setCheckedBatchIds((prev) =>
                          e.target.checked
                            ? [...prev, b.id]
                            : prev.filter((id) => id !== b.id)
                        )
                      }
                      className="mt-1 h-3.5 w-3.5 accent-[#635BFF] cursor-pointer shrink-0"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectBatch && onSelectBatch(b.id)}
                    className="flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-[#111827] truncate">{b.name}</span>
                      <StatusBadge status={b.status} />
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      {b.mode === 'parallel' ? `Parallel (${b.concurrency}x)` : 'One by One'} ·{' '}
                      {b.passedTests}/{b.totalTests} passed · <LiveElapsed durationMs={b.durationMs} running={b.status === 'Running'} startedAt={b.startedAt} />
                    </p>
                    <div className="mt-0.5">
                      <LiveTimestamp iso={b.startedAt} />
                    </div>
                  </button>
                  {onDeleteBatches && (
                    <Button
                      size="sm"
                      variant="ghost"
                      data-has-confirm="true"
                      className="hover:text-[#EF4444] shrink-0"
                      onClick={async () => {
                        const ok = await confirm({
                          title: 'Delete Suite Report',
                          message: `Delete suite report "${b.name}"?`,
                          confirmLabel: 'Delete',
                          variant: 'danger',
                        });
                        if (!ok) return;
                        setCheckedBatchIds((prev) => prev.filter((id) => id !== b.id));
                        onDeleteBatches([b.id]);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            {selectedBatch.reaSummary && (
              <div className="bg-[#F5F3FF] border border-[#DDD6FE] rounded-[12px] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4C1D95]">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-[#6D28D9]" />
                  <span>
                    <strong>REA Suite Intelligence:</strong> {selectedBatch.reaSummary.runsWithRea}/{selectedBatch.totalTests} runs inspected ·{' '}
                    {selectedBatch.reaSummary.evidenceIds.length} evidence artifact(s) ·{' '}
                    {selectedBatch.reaSummary.endpointCandidatesCount} endpoint candidate(s)
                  </span>
                </div>
                <LiveTimestamp iso={selectedBatch.completedAt || selectedBatch.startedAt} prefix="Recorded:" />
              </div>
            )}
            {selectedBatch.governance && (
              <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-[12px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#166534]">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#16A34A]" />
                  <span>
                    <strong>AI Data Governance:</strong> Policy <code>{selectedBatch.governance.mode}</code> · Zero-Retention:{' '}
                    <strong>{selectedBatch.governance.zeroRetentionMode ? 'Enforced' : 'Off'}</strong> · Raw Secrets Sent to LLM:{' '}
                    <strong>No</strong> · Redacted: <strong>{selectedBatch.governance.redactedCount}</strong>
                  </span>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">Suite Status</p>
                <div className="mt-1.5"><StatusBadge status={selectedBatch.status} /></div>
              </div>
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">Total Tests</p>
                <p className="text-lg font-semibold text-[#111827] mt-1">{selectedBatch.totalTests}</p>
              </div>
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">Passed</p>
                <p className="text-lg font-semibold text-[#16A34A] mt-1">{selectedBatch.passedTests}</p>
              </div>
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">Failed</p>
                <p className="text-lg font-semibold text-[#EF4444] mt-1">{selectedBatch.failedTests}</p>
              </div>
              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                <p className="text-[11px] text-[#64748B]">
                  {selectedBatch.mode === 'parallel' && timeSavedMs > 0 ? 'Wall / Saved' : 'Duration'}
                </p>
                <p className="text-lg font-semibold text-[#111827] mt-1">
                  {formatDuration(selectedBatch.durationMs)}
                </p>
                {selectedBatch.mode === 'parallel' && timeSavedMs > 0 && (
                  <p className="text-[10px] text-[#16A34A]">Saved {formatDuration(timeSavedMs)}</p>
                )}
              </div>
            </div>

            {linkedRuns.map(({ item, run }, i) => {
              const assertions = run?.assertions || [];
              return (
                <div
                  key={`${item.testId}-${i}`}
                  className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#111827]">{item.testName}</h3>
                        <StatusBadge status={item.status} />
                        {item.workerIndex && (
                          <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] text-[10px] font-mono">
                            Worker #{item.workerIndex}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        {item.browser} · {item.stepsPassed}/{item.stepsTotal} steps ·{' '}
                        {item.assertionsPassed}/{item.assertionsTotal} assertions ·{' '}
                        {formatDuration(item.durationMs)}
                      </p>
                    </div>
                    {item.runId && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          onSelectRun(item.runId!);
                          setReportScope('single');
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Open Full Report
                      </Button>
                    )}
                  </div>

                  {assertions.length > 0 && (
                    <div className="border-t border-[#E5E7EB] pt-2.5 space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        Assertions (Expected vs Actual)
                      </p>
                      {assertions.map((a) => (
                        <div
                          key={a.id}
                          className="p-2.5 rounded-[8px] bg-[#F8FAFC] border border-[#E5E7EB] space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-[#111827]">{a.label}</span>
                            <StatusBadge status={a.passed ? 'Passed' : 'Failed'} />
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono">
                            <div className="px-2 py-1 rounded bg-[#EFF6FF] text-[#1D4ED8] break-words">
                              Expected: {a.expected || '—'}
                            </div>
                            <div
                              className={`px-2 py-1 rounded break-words ${
                                a.passed
                                  ? 'bg-[#F0FDF4] text-[#15803D]'
                                  : 'bg-[#FEF2F2] text-[#B91C1C]'
                              }`}
                            >
                              Actual: {a.actual || '—'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {item.error && (
                    <p className="text-xs font-mono text-[#EF4444] bg-[#FEF2F2] border border-[#FECACA] rounded-[8px] px-2.5 py-1.5">
                      {item.error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const passedSteps = selectedRun ? selectedRun.steps.filter((s) => s.status === 'Passed').length : 0;
  const failedSteps = selectedRun ? selectedRun.steps.filter((s) => s.status === 'Failed').length : 0;
  const assertions = selectedRun?.assertions || [];
  const passedAssertions = assertions.filter((a) => a.passed).length;
  const stepScreenshots = selectedRun
    ? selectedRun.steps.filter((s) => s.screenshotDataUrl || s.screenshotUrl)
    : [];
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
          <h1 className="text-xl font-semibold text-[#111827]">Web Test Reports</h1>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Automatic HTML & PDF reports with Expected vs Actual assertions, per-step screenshots, and parallel suite summaries.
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
            onClick={() => setReportScope('suite')}
            className={`px-3 py-1.5 rounded-[8px] text-xs font-medium cursor-pointer transition-colors ${
              reportScope === 'suite'
                ? 'bg-white text-[#111827] shadow-2xs border border-[#E5E7EB]'
                : 'text-[#64748B] hover:text-[#111827]'
            }`}
          >
            Parallel / Suite Reports ({batchRuns.length})
          </button>
        </div>
      </div>

      {reportScope === 'suite' ? (
        renderSuiteReports()
      ) : !selectedRun ? (
        <EmptyState
          icon={FileBarChart2}
          message="No individual run reports yet."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setScreenshotModalOpen(true)}>
              <Camera className="h-3.5 w-3.5" />
              Screenshots ({stepScreenshots.length})
            </Button>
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
              onClick={() => downloadJson(`${selectedRun.testName}-report.json`, selectedRun)}
            >
              JSON
            </Button>
            {failedSteps > 0 && (
              <Button size="sm" variant="secondary" onClick={() => onRetryFailed(selectedRun)}>
                Retry Failed
              </Button>
            )}
            <Button size="sm" onClick={() => onRunAgain(selectedRun.testId)}>
              <RotateCcw className="h-3.5 w-3.5" />
              Run Again
            </Button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Run History List */}
            <div className="lg:col-span-4 bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden self-start">
              {onDeleteRuns && runs.length > 0 && (
                <div className="px-3.5 py-2.5 border-b border-[#E5E7EB] bg-[#F8FAFC] flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer">
                    <input
                      type="checkbox"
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
                          title: `Delete ${checkedRunIds.length} Run Report(s)`,
                          message: `Delete ${checkedRunIds.length} selected individual run report(s)?`,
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
                        aria-label={`Select run report ${run.testName}`}
                        checked={checkedRunIds.includes(run.id)}
                        onChange={(e) =>
                          setCheckedRunIds((prev) =>
                            e.target.checked
                              ? [...prev, run.id]
                              : prev.filter((id) => id !== run.id)
                          )
                        }
                        className="mt-1 h-3.5 w-3.5 accent-[#635BFF] cursor-pointer shrink-0"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectRun(run.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-[#111827] truncate">
                          {run.testName}
                        </span>
                        <StatusBadge status={run.status} />
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        {run.engine === 'playwright-mcp' ? 'MCP' : 'CLI'} · {run.browser} ·{' '}
                        {formatDuration(run.durationMs)}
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
                            title: 'Delete Run Report',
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

            {/* Selected Report Detail */}
            <div className="lg:col-span-8 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Execution Status</p>
                  <div className="mt-1.5">
                    <StatusBadge status={selectedRun.status} />
                  </div>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Total Steps</p>
                  <p className="text-lg font-semibold text-[#111827] mt-1">{selectedRun.steps.length}</p>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Passed Steps</p>
                  <p className="text-lg font-semibold text-[#16A34A] mt-1">{passedSteps}</p>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Failed Steps</p>
                  <p className="text-lg font-semibold text-[#EF4444] mt-1">{failedSteps}</p>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Assertions</p>
                  <p className="text-lg font-semibold text-[#111827] mt-1">
                    {passedAssertions}/{assertions.length}
                  </p>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-3.5">
                  <p className="text-[11px] text-[#64748B]">Duration</p>
                  <p className="text-lg font-semibold text-[#111827] mt-1">
                    {formatDuration(selectedRun.durationMs)}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4 space-y-1.5">
                <h2 className="text-sm font-semibold text-[#111827]">Execution Details</h2>
                <p className="text-xs text-[#64748B]">
                  Engine: {selectedRun.engine === 'playwright-mcp' ? 'Playwright MCP' : 'Playwright CLI'}
                  {selectedRun.skillUsed ? ` · Skill: ${selectedRun.skillUsed}` : ''}
                  {selectedRun.mcpServerName ? ` · Server: ${selectedRun.mcpServerName}` : ''} · Browser:{' '}
                  {selectedRun.browser} ({selectedRun.executionMode}) · URL: {selectedRun.targetUrl}
                </p>
                <p className="text-[11px] font-mono text-[#94A3B8]">
                  Started: {selectedRun.startedAt}
                  {selectedRun.completedAt ? ` · Completed: ${selectedRun.completedAt}` : ''}
                </p>
              </div>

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
                            <p className="text-[11px] font-mono text-[#64748B]">
                              {a.type}
                              {a.target ? ` · target: ${a.target}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge status={a.passed ? 'Passed' : 'Failed'} />
                            <span className="text-xs font-mono text-[#64748B]">
                              {formatDuration(a.durationMs)}
                            </span>
                          </div>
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
                        {a.error && <p className="text-xs text-[#EF4444]">{a.error}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-white border border-[#E5E7EB] rounded-[12px] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E5E7EB]">
                  <h2 className="text-sm font-semibold text-[#111827]">Step-by-Step Results & Screenshots</h2>
                </div>
                <div className="divide-y divide-[#E5E7EB]">
                  {selectedRun.steps.map((step) => {
                    const shotSrc = step.screenshotDataUrl || step.screenshotUrl;
                    return (
                      <div key={step.stepNumber} className="p-4 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-[#111827]">
                              {step.stepNumber}. {step.action}
                            </p>
                            {(step.startedAt || step.skillUsed || step.toolUsed) && (
                              <div className="flex flex-wrap gap-1.5 mt-1">
                                {step.skillUsed && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#3B82F6]/10 text-[#3B82F6] text-[10px] font-mono">
                                    Skill: {step.skillUsed}
                                  </span>
                                )}
                                {step.toolUsed && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] text-[10px] font-mono">
                                    Tool: {step.toolUsed}
                                  </span>
                                )}
                                {step.startedAt && (
                                  <span className="text-[10px] font-mono text-[#94A3B8]">
                                    {new Date(step.startedAt).toLocaleTimeString()}
                                  </span>
                                )}
                              </div>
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

                        {shotSrc && (
                          <div className="rounded-[8px] border border-[#E5E7EB] overflow-hidden bg-[#F8FAFC]">
                            <img
                              src={shotSrc}
                              alt={`Step ${step.stepNumber} screenshot`}
                              className="w-full h-auto max-h-56 object-contain bg-white"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {selectedRun.errors.length > 0 && (
                <div className="bg-[#EF4444]/5 border border-[#EF4444]/30 rounded-[12px] p-4 space-y-1.5">
                  <h2 className="text-sm font-semibold text-[#EF4444]">Error Details</h2>
                  {selectedRun.errors.map((err, i) => (
                    <p key={i} className="text-xs font-mono text-[#EF4444]">
                      {err}
                    </p>
                  ))}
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

      {/* Step Screenshots Gallery Modal */}
      {selectedRun && (
        <Modal
          open={screenshotModalOpen}
          onClose={() => setScreenshotModalOpen(false)}
          title="Step-by-Step Screenshots"
          description={`${selectedRun.testName} · ${stepScreenshots.length} captured screenshot(s)`}
          maxWidth="max-w-4xl"
        >
          {stepScreenshots.length > 0 ? (
            <div className="space-y-4">
              {stepScreenshots.map((step) => (
                <div
                  key={step.stepNumber}
                  className="border border-[#E5E7EB] rounded-[10px] overflow-hidden bg-white"
                >
                  <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E5E7EB] flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#111827]">
                      Step {step.stepNumber}: {step.action}
                    </span>
                    <StatusBadge status={step.status} />
                  </div>
                  <img
                    src={step.screenshotDataUrl || step.screenshotUrl}
                    alt={`Step ${step.stepNumber}`}
                    className="w-full h-auto max-h-[380px] object-contain bg-white"
                  />
                </div>
              ))}
            </div>
          ) : selectedRun.screenshotDataUrl ? (
            <img
              src={selectedRun.screenshotDataUrl}
              alt={`Screenshot of ${selectedRun.targetUrl}`}
              className="w-full h-auto rounded-[10px] border border-[#E5E7EB]"
            />
          ) : (
            <p className="text-xs text-[#64748B]">No screenshots captured for this run.</p>
          )}
        </Modal>
      )}

      {/* Embedded HTML Report Viewer Modal */}
      <Modal
        open={htmlModalOpen}
        onClose={() => setHtmlModalOpen(false)}
        title={reportScope === 'suite' ? 'Combined Suite HTML Report' : 'HTML Automation Report'}
        description={
          reportScope === 'suite' && selectedBatch
            ? `${selectedBatch.name} · ${selectedBatch.id}`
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
