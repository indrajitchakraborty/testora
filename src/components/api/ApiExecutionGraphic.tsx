import React from 'react';
import {
  Bot,
  CheckCircle2,
  PauseCircle,
  ShieldCheck,
  Terminal,
  XCircle,
  Zap,
} from 'lucide-react';

interface ApiExecutionGraphicProps {
  method?: string;
  url?: string;
  playwrightVersion?: string | null;
  aiAgentName?: string;
  status?: string;
  activeStepAction?: string;
  completedSteps?: number;
  totalSteps?: number;
  compact?: boolean;
  subtitle?: string;
}

export const ApiExecutionGraphic: React.FC<ApiExecutionGraphicProps> = ({
  method = 'GET',
  url = '',
  playwrightVersion,
  aiAgentName,
  status = 'Running',
  activeStepAction,
  completedSteps = 0,
  totalSteps = 5,
  compact = false,
  subtitle,
}) => {
  const isRunning = status === 'Running' || status === 'Queued';
  const isPassed = status === 'Passed';
  const isFailed = status === 'Failed';
  const isStopped = status === 'Stopped';

  const accentColor = isFailed
    ? '#EF4444'
    : isStopped
      ? '#F59E0B'
      : isPassed
        ? '#16A34A'
        : '#635BFF';

  const progressPct =
    totalSteps > 0
      ? isRunning
        ? Math.max(18, Math.round((completedSteps / totalSteps) * 100))
        : 100
      : isRunning
        ? 35
        : 100;

  return (
    <div
      data-api-execution-graphic="true"
      className={`relative w-full overflow-hidden rounded-[10px] border border-[#1E293B] bg-gradient-to-br from-[#0F172A] via-[#111827] to-[#1E1B4B] text-white select-none ${
        compact ? 'px-4 py-5 min-h-[200px]' : 'px-6 py-8 min-h-[300px]'
      } flex flex-col items-center justify-center text-center`}
    >
      {/* Subtle architectural grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(148,163,184,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.18) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />

      {/* Animated scanning beam while running */}
      {isRunning && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-16 animate-headless-scan"
          style={{
            background:
              'linear-gradient(180deg, rgba(99,91,255,0) 0%, rgba(99,91,255,0.28) 50%, rgba(56,189,248,0) 100%)',
          }}
        />
      )}

      {/* Top status bar inside canvas */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 mb-3">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[10px] font-medium tracking-wide text-slate-200">
          <Terminal className="h-3 w-3 text-[#38BDF8]" />
          PLAYWRIGHT API{playwrightVersion ? ` · v${playwrightVersion.replace(/^v/i, '')}` : ''}
        </span>
        {aiAgentName && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[10px] font-mono text-[#C7D2FE]">
            <Bot className="h-3 w-3 text-[#A5B4FC]" />
            {aiAgentName}
          </span>
        )}
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#16A34A]/20 border border-[#4ADE80]/30 text-[10px] font-semibold text-[#86EFAC]">
          <ShieldCheck className="h-3 w-3" />
          ZERO-LEAK SHIELD
        </span>
      </div>

      {/* Central SVG / Orbital Graphics Animation */}
      <div
        className={`relative z-10 flex items-center justify-center ${
          compact ? 'h-16 w-16 my-1' : 'h-24 w-24 my-2'
        }`}
      >
        <svg
          viewBox="0 0 100 100"
          className={`absolute inset-0 h-full w-full ${isRunning ? 'animate-headless-orbit' : ''}`}
          aria-hidden="true"
        >
          <circle
            cx="50"
            cy="50"
            r="44"
            fill="none"
            stroke={accentColor}
            strokeOpacity="0.48"
            strokeWidth="2"
            strokeDasharray="10 6"
          />
        </svg>

        <svg
          viewBox="0 0 100 100"
          className={`absolute inset-0 h-full w-full ${isRunning ? 'animate-headless-orbit-reverse' : ''}`}
          aria-hidden="true"
        >
          <circle
            cx="50"
            cy="50"
            r="34"
            fill="none"
            stroke="#38BDF8"
            strokeOpacity={isRunning ? '0.65' : '0.25'}
            strokeWidth="2"
            strokeDasharray="18 14"
          />
        </svg>

        <div
          className={`relative flex items-center justify-center rounded-full border shadow-lg ${
            compact ? 'h-10 w-10' : 'h-14 w-14'
          }`}
          style={{
            backgroundColor: `${accentColor}24`,
            borderColor: `${accentColor}88`,
          }}
        >
          {isRunning ? (
            <Zap className={`${compact ? 'h-4 w-4' : 'h-6 w-6'} text-[#C7D2FE] animate-pulse`} />
          ) : isPassed ? (
            <CheckCircle2 className={`${compact ? 'h-5 w-5' : 'h-7 w-7'} text-[#4ADE80] animate-icon-pop`} />
          ) : isFailed ? (
            <XCircle className={`${compact ? 'h-5 w-5' : 'h-7 w-7'} text-[#F87171] animate-icon-pop`} />
          ) : (
            <PauseCircle className={`${compact ? 'h-5 w-5' : 'h-7 w-7'} text-[#FBBF24] animate-icon-pop`} />
          )}
        </div>
      </div>

      {/* Animated Equalizer / Packet Telemetry Bars when Running */}
      {isRunning && (
        <div
          className="relative z-10 flex items-end justify-center gap-1 h-4 my-1.5"
          aria-hidden="true"
        >
          {[0, 120, 240, 360, 180, 90].map((delay, idx) => (
            <span
              key={idx}
              className="w-1 rounded-full bg-[#818CF8] animate-headless-wave"
              style={{
                height: `${10 + ((idx * 3) % 6)}px`,
                animationDelay: `${delay}ms`,
              }}
            />
          ))}
        </div>
      )}

      {/* Primary Action Readout */}
      <div className="relative z-10 max-w-md space-y-1.5 mt-1">
        <p className="text-xs font-semibold text-white flex items-center justify-center gap-1.5">
          {isRunning && <span className="h-2 w-2 rounded-full bg-[#38BDF8] animate-ping" />}
          <span>
            {isRunning
              ? 'Playwright API + AI Executing Live'
              : isPassed
                ? 'Playwright API Execution Passed'
                : isFailed
                  ? 'Playwright API Validation Failed'
                  : 'API Execution Stopped'}
          </span>
        </p>

        {url && (
          <p className="text-[11px] font-mono text-slate-300 truncate px-2">
            <span className="text-[#38BDF8] font-semibold mr-1.5">{method}</span>
            {url}
          </p>
        )}

        <p className="text-[11px] text-slate-300/90 line-clamp-2 min-h-[16px]">
          {activeStepAction ||
            subtitle ||
            (isRunning
              ? 'Dispatching request through local Playwright APIRequestContext and evaluating AI assertions...'
              : 'Request & validation pipeline completed.')}
        </p>

        {/* Animated Progress Bar */}
        <div className="pt-1.5 w-64 max-w-full mx-auto">
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                isFailed
                  ? 'bg-[#EF4444]'
                  : isRunning
                    ? 'bg-gradient-to-r from-[#635BFF] via-[#38BDF8] to-[#818CF8] animate-progress-pulse'
                    : 'bg-[#16A34A]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {totalSteps > 0 && (
            <p className="text-[10px] font-mono text-slate-400 mt-1">
              Pipeline Step {Math.min(completedSteps + (isRunning ? 1 : 0), totalSteps)}/{totalSteps}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
