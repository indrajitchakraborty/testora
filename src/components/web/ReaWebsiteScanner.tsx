import React from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Globe,
  Layers,
  Loader2,
  Network,
  Radar,
  ShieldCheck,
  Sparkles,
  Terminal,
  XCircle,
} from 'lucide-react';
import { ReaStatusInfo, WebsiteInspectionSummary } from '../../types';

export type ReaScanPhase = 'idle' | 'scanning' | 'generating' | 'done' | 'error';

interface ReaWebsiteScannerProps {
  url: string;
  phase: ReaScanPhase;
  elapsedMs: number;
  reaStatus: ReaStatusInfo | null;
  inspection: WebsiteInspectionSummary | null;
  casesCount?: number;
  errorMsg?: string | null;
}

export const ReaWebsiteScanner: React.FC<ReaWebsiteScannerProps> = ({
  url,
  phase,
  elapsedMs,
  reaStatus,
  inspection,
  casesCount = 0,
  errorMsg,
}) => {
  if (phase === 'idle') return null;

  const isScanning = phase === 'scanning';
  const isGenerating = phase === 'generating';
  const isDone = phase === 'done';
  const isError = phase === 'error';
  const activeWork = isScanning || isGenerating;

  const dom = inspection?.dom;
  const rea = inspection?.reaAnalysis;
  const endpointCount = rea?.bundleAnalysis?.endpointCandidates?.length ?? 0;
  const webMcpCount = Array.isArray(rea?.webMcpTools) ? rea.webMcpTools.length : 0;
  const a11yCount = rea?.pageInspection?.accessibilityNodeCount ?? 0;
  const netCount = rea?.pageInspection?.networkRequestCount ?? 0;

  const steps = [
    {
      id: 'browser',
      label: 'Launch Chromium & Attach REA CDP Probe',
      detail: inspection
        ? `Target attached · HTTP ${inspection.statusCode || 200} (${inspection.durationMs}ms)`
        : 'Opening target page & initializing CDP debug session...',
      state: isError && !inspection ? 'error' : isScanning && !inspection ? 'active' : 'done',
      icon: Globe,
    },
    {
      id: 'dom',
      label: 'Scan DOM Controls, Forms & Accessibility Tree',
      detail: dom
        ? `${dom.forms.length} form(s) · ${dom.inputs.length} input(s) · ${dom.buttons.length} button(s) · ${a11yCount} a11y node(s)`
        : 'Running REA inspect_web_page & live DOM extraction...',
      state: isError && !inspection?.reachable
        ? 'error'
        : isScanning && !dom
          ? 'active'
          : dom
            ? 'done'
            : 'pending',
      icon: Layers,
    },
    {
      id: 'bundle',
      label: 'Analyze Bundles, Network Endpoints & WebMCP',
      detail: inspection
        ? rea?.connected
          ? `${rea.toolsUsed.length} REA tools · ${endpointCount} endpoint(s) · ${netCount} net req(s) · ${webMcpCount} WebMCP`
          : 'Playwright DOM evidence captured'
        : 'Running analyze_web_bundle & discover_webmcp_tools...',
      state: isError && !inspection?.reachable
        ? 'error'
        : isScanning && !inspection
          ? 'active'
          : inspection
            ? 'done'
            : 'pending',
      icon: Network,
    },
    {
      id: 'synth',
      label: 'Synthesize Grounded Test Cases with AI',
      detail: isDone
        ? `Generated ${casesCount} grounded test case(s) mapped to real selectors`
        : isGenerating
          ? 'LLM converting REA evidence + prompt into executable test cases...'
          : 'Waiting for REA scan completion...',
      state: isError && inspection?.reachable
        ? 'error'
        : isDone
          ? 'done'
          : isGenerating
            ? 'active'
            : 'pending',
      icon: Sparkles,
    },
  ] as const;

  return (
    <div
      data-rea-scanner="true"
      data-rea-phase={phase}
      className="relative overflow-hidden rounded-[14px] border border-[#312E81]/30 bg-gradient-to-br from-[#0B1120] via-[#111827] to-[#1E1B4B] text-white shadow-lg animate-fade-in"
    >
      {/* Blueprint Grid Background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(129,140,248,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(129,140,248,0.22) 1px, transparent 1px)',
          backgroundSize: '26px 26px',
        }}
      />

      {/* Top Scanner Telemetry Bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-black/25 px-4 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]/85" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]/85" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#22C55E]/85" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#635BFF]/25 border border-[#818CF8]/40 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#E0E7FF]">
            <Radar className={`h-3.5 w-3.5 text-[#38BDF8] ${activeWork ? 'animate-spin' : ''}`} />
            {isScanning
              ? 'REA LIVE WEBSITE SCANNER'
              : isGenerating
                ? 'REA SCAN COMPLETE · SYNTHESIZING CASES'
                : isError
                  ? 'REA SCAN INTERRUPTED'
                  : 'REA SCAN & CASE GENERATION COMPLETE'}
          </span>
          <span className="hidden sm:inline-block truncate max-w-[260px] text-[11px] font-mono text-slate-300 bg-white/5 px-2.5 py-0.5 rounded-md border border-white/10">
            {url}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300">
          {reaStatus?.version && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 text-[#C7D2FE]">
              <Cpu className="h-3 w-3 text-[#38BDF8]" />
              REA {reaStatus.version}
            </span>
          )}
          <span className="px-2 py-0.5 rounded bg-white/10 text-slate-200">
            {(elapsedMs / 1000).toFixed(1)}s
          </span>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        {/* Left: Simulated Browser Viewport / Real Screenshot + Laser Scan Sweep */}
        <div className="lg:col-span-6 relative rounded-[12px] border border-white/15 bg-[#090D1A]/90 overflow-hidden min-h-[235px] flex flex-col">
          {/* Simulated URL strip */}
          <div className="flex items-center gap-2 px-3 py-1.5 bg-white/5 border-b border-white/10 text-[10px] font-mono text-slate-300">
            <ShieldCheck className="h-3 w-3 text-[#34D399] shrink-0" />
            <span className="truncate">{inspection?.finalUrl || url}</span>
            {activeWork && (
              <span className="ml-auto inline-flex items-center gap-1 text-[#38BDF8] shrink-0">
                <Activity className="h-3 w-3 animate-pulse" />
                {isScanning ? 'PROBING DOM & CDP' : 'MAPPING SELECTORS'}
              </span>
            )}
          </div>

          <div className="relative flex-1 flex items-center justify-center p-3 overflow-hidden">
            {/* Real captured snapshot if available, else crisp animated page wireframe */}
            {inspection?.screenshotUrl ? (
              <img
                src={inspection.screenshotUrl}
                alt="REA inspected website snapshot"
                className={`max-h-[185px] w-full object-contain rounded-[6px] border border-white/10 ${
                  isGenerating ? 'opacity-80' : 'opacity-100'
                }`}
              />
            ) : (
              <div className="w-full max-w-md space-y-2.5 opacity-75">
                {/* Simulated wireframe skeleton representing target website */}
                <div className="flex items-center justify-between gap-2">
                  <div className="h-3 w-20 rounded bg-[#635BFF]/40" />
                  <div className="flex gap-1.5">
                    <div className="h-2.5 w-10 rounded bg-white/15" />
                    <div className="h-2.5 w-10 rounded bg-white/15" />
                    <div className="h-2.5 w-12 rounded bg-[#38BDF8]/30" />
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3 space-y-2">
                  <div className="h-3.5 w-2/3 rounded bg-white/20" />
                  <div className="h-2 w-1/2 rounded bg-white/10" />
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="h-6 rounded border border-[#38BDF8]/30 bg-[#38BDF8]/10" />
                    <div className="h-6 rounded border border-[#818CF8]/30 bg-[#635BFF]/10" />
                  </div>
                  <div className="h-7 w-28 rounded bg-[#635BFF]/50 border border-[#A5B4FC]/40" />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="h-10 rounded bg-white/[0.05] border border-white/10" />
                  <div className="h-10 rounded bg-white/[0.05] border border-white/10" />
                  <div className="h-10 rounded bg-white/[0.05] border border-white/10" />
                </div>
              </div>
            )}

            {/* Concentric Radar Rings + Orbiting REA Core when actively scanning/generating */}
            {activeWork && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative flex items-center justify-center h-28 w-28">
                  <span className="absolute inset-0 rounded-full border border-[#38BDF8]/40 animate-rea-radar" />
                  <span
                    className="absolute inset-0 rounded-full border border-[#818CF8]/40 animate-rea-radar"
                    style={{ animationDelay: '0.8s' }}
                  />
                  <svg
                    viewBox="0 0 100 100"
                    className="absolute inset-0 h-full w-full animate-headless-orbit"
                    aria-hidden="true"
                  >
                    <circle
                      cx="50"
                      cy="50"
                      r="44"
                      fill="none"
                      stroke="#38BDF8"
                      strokeOpacity="0.55"
                      strokeWidth="1.75"
                      strokeDasharray="10 7"
                    />
                  </svg>
                  <svg
                    viewBox="0 0 100 100"
                    className="absolute inset-0 h-full w-full animate-headless-orbit-reverse"
                    aria-hidden="true"
                  >
                    <circle
                      cx="50"
                      cy="50"
                      r="32"
                      fill="none"
                      stroke="#A5B4FC"
                      strokeOpacity="0.65"
                      strokeWidth="1.5"
                      strokeDasharray="16 10"
                    />
                  </svg>
                  <div className="h-11 w-11 rounded-full bg-[#0F172A]/90 border border-[#38BDF8]/60 flex items-center justify-center shadow-[0_0_24px_rgba(56,189,248,0.45)]">
                    <Cpu className="h-5 w-5 text-[#38BDF8] animate-pulse" />
                  </div>
                </div>
              </div>
            )}

            {/* Sweeping Laser Scan Beam while actively scanning/generating */}
            {activeWork && (
              <div
                className="pointer-events-none absolute inset-x-0 top-0 h-14 animate-rea-beam"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(56,189,248,0) 0%, rgba(56,189,248,0.34) 52%, rgba(99,91,255,0.55) 75%, rgba(99,91,255,0) 100%)',
                  boxShadow: '0 4px 18px rgba(56, 189, 248, 0.35)',
                }}
              />
            )}

            {/* Floating Scan Probe Tags */}
            <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono">
              <span
                className={`px-2 py-0.5 rounded-full border backdrop-blur-xs ${
                  activeWork ? 'animate-rea-float' : ''
                } bg-[#0F172A]/85 border-[#38BDF8]/35 text-[#BAE6FD]`}
              >
                DOM: {dom ? `${dom.inputs.length} inputs · ${dom.buttons.length} btns` : 'Scanning...'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full border backdrop-blur-xs ${
                  activeWork ? 'animate-rea-float' : ''
                } bg-[#0F172A]/85 border-[#818CF8]/35 text-[#E0E7FF]`}
                style={{ animationDelay: '0.35s' }}
              >
                REA CDP: {rea?.connected ? `${rea.toolsUsed.length} tools` : isScanning ? 'Probing...' : 'Offline'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full border backdrop-blur-xs ${
                  activeWork ? 'animate-rea-float' : ''
                } bg-[#0F172A]/85 border-[#34D399]/35 text-[#A7F3D0]`}
                style={{ animationDelay: '0.65s' }}
              >
                Endpoints: {inspection ? endpointCount : '...'}
              </span>
            </div>
          </div>
        </div>

        {/* Right: 4-Stage Live Scan & Synthesis Telemetry Pipeline */}
        <div className="lg:col-span-6 flex flex-col justify-between space-y-2.5">
          <div className="space-y-2">
            {steps.map((step) => {
              const Icon = step.icon;
              const pillTone =
                step.state === 'done'
                  ? 'border-[#10B981]/35 bg-[#10B981]/10'
                  : step.state === 'active'
                    ? 'border-[#38BDF8]/50 bg-[#38BDF8]/10 shadow-[0_0_16px_rgba(56,189,248,0.16)]'
                    : step.state === 'error'
                      ? 'border-[#EF4444]/40 bg-[#EF4444]/10'
                      : 'border-white/10 bg-white/[0.03] opacity-70';
              return (
                <div
                  key={step.id}
                  className={`flex items-start gap-3 rounded-[10px] border px-3 py-2.5 transition-all ${pillTone}`}
                >
                  <div className="mt-0.5 shrink-0">
                    {step.state === 'done' ? (
                      <CheckCircle2 className="h-4 w-4 text-[#34D399] animate-icon-pop" />
                    ) : step.state === 'active' ? (
                      <Loader2 className="h-4 w-4 text-[#38BDF8] animate-spin" />
                    ) : step.state === 'error' ? (
                      <XCircle className="h-4 w-4 text-[#F87171]" />
                    ) : (
                      <Icon className="h-4 w-4 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">{step.label}</span>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 shrink-0">
                        {step.state}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">{step.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Evidence Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-white/10 bg-black/25 px-3 py-2 text-[11px]">
            <div className="flex items-center gap-1.5 text-slate-300 min-w-0">
              <Terminal className="h-3.5 w-3.5 text-[#818CF8] shrink-0" />
              <span className="truncate">
                {isError
                  ? errorMsg || 'Website inspection could not complete.'
                  : rea?.evidenceIds?.length
                    ? `REA Evidence IDs: ${rea.evidenceIds.join(', ')}`
                    : activeWork
                      ? 'Gathering Playwright + REA CDP grounding evidence...'
                      : 'REA inspection verified and attached to generated cases.'}
              </span>
            </div>
            {inspection?.capabilities && (
              <div className="flex flex-wrap gap-1">
                {inspection.securityAudit && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                      inspection.securityAudit.riskLevel === 'high'
                        ? 'bg-[#EF4444]/30 text-[#FECACA]'
                        : inspection.securityAudit.riskLevel === 'medium'
                          ? 'bg-[#F59E0B]/30 text-[#FDE68A]'
                          : 'bg-[#10B981]/30 text-[#A7F3D0]'
                    }`}
                  >
                    Security: {inspection.securityAudit.riskLevel.toUpperCase()} ({inspection.securityAudit.findings.length})
                  </span>
                )}
                {inspection.capabilities.hasLoginHints && (
                  <span className="px-1.5 py-0.5 rounded bg-[#635BFF]/30 text-[#C7D2FE] text-[10px]">
                    Auth Detected
                  </span>
                )}
                {inspection.capabilities.hasSearchHints && (
                  <span className="px-1.5 py-0.5 rounded bg-[#0EA5E9]/30 text-[#BAE6FD] text-[10px]">
                    Search Detected
                  </span>
                )}
                {inspection.capabilities.hasFormElements && (
                  <span className="px-1.5 py-0.5 rounded bg-[#10B981]/30 text-[#A7F3D0] text-[10px]">
                    Interactive Forms
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
