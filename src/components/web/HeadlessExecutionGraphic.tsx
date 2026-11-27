import React from 'react';
import { CheckCircle2, EyeOff, PauseCircle, Terminal, XCircle } from 'lucide-react';

interface HeadlessExecutionGraphicProps {
  browser?: string;
  engine?: string;
  status?: string;
  activeStepAction?: string;
  completedSteps?: number;
  totalSteps?: number;
  compact?: boolean;
  subtitle?: string;
}

export const HeadlessExecutionGraphic: React.FC<HeadlessExecutionGraphicProps> = ({
  browser = 'Chromium',
  engine = 'playwright-cli',
  status = 'Running',
  activeStepAction,
  completedSteps = 0,
  totalSteps = 0,
  compact = false,
  subtitle,
}) => {
  const isRunning = status === 'Running' || status === 'Queued';
  const isPassed = status === 'Passed';
  const isFailed = status === 'Failed';
  const isStopped = status === 'Stopped';

  const engineLabel = engine === 'playwright-mcp' ? 'Playwright MCP' : 'Playwright CLI';
  const accentColor = isFailed
    ? '#EF4444'
    : isStopped
      ? '#F59E0B'
      : isPassed
        ? '#16A34A'
        : '#635BFF';

  return (
    <div
      data-headless-graphic="true"
      className={`relative w-full overflow-hidden rounded-[10px] border border-[#1E293B] bg-gradient-to-br from-[#0F172A] via-[#111827] to-[#1E1B4B] text-white select-none ${
        compact ? 'px-3.5 py-4 min-h-[168px]' : 'px-6 py-8 min-h-[300px]'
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

      {/* Top status bar inside headless canvas */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 mb-3">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[10px] font-medium tracking-wide text-slate-200">
          <EyeOff className="h-3 w-3 text-[#A5B4FC]" />
          HEADLESS · VISUAL OFF
        </span>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[10px] font-mono text-slate-200">
          <Terminal className="h-3 w-3 text-[#38BDF8]" />
          {browser} · {engineLabel}
        </span>
      </div>

      {/* Central SVG / Orbital Graphics Animation */}
      <div className={`relative z-10 flex items-center justify-center ${compact ? 'h-16 w-16 my-1' : 'h-24 w-24 my-2'}`}>
        {/* Outer rotating dashed ring */}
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
            strokeOpacity="0.45"
            strokeWidth="2"
            strokeDasharray="10 6"
          />
        </svg>

        {/* Inner counter-rotating arc */}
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
            strokeOpacity={isRunning ? '0.6' : '0.25'}
            strokeWidth="2"
            strokeDasharray="18 14"
          />
        </svg>

        {/* Core badge */}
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
            <EyeOff className={`${compact ? 'h-4 w-4' : 'h-6 w-6'} text-[#C7D2FE] animate-pulse`} />
          ) : isPassed ? (
            <CheckCircle2 className={`${compact ? 'h-5 w-5' : 'h-7 w-7'} text-[#4ADE80] animate-icon-pop`} />
          ) : isFailed ? (
            <XCircle className={`${compact ? 'h-5 w-5' : 'h-7 w-7'} text-[#F87171] animate-icon-pop`} />
          ) : (
            <PauseCircle className={`${compact ? 'h-5 w-5' : 'h-7 w-7'} text-[#FBBF24] animate-icon-pop`} />
          )}
        </div>
      </div>

      {/* Animated Equalizer / Telemetry Bars when Running */}
      {isRunning && (
        <div className="relative z-10 flex items-end justify-center gap-1 h-4 my-1.5" aria-hidden="true">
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

      {/* Status Text */}
      <div className="relative z-10 mt-1.5 max-w-md space-y-1">
        <p className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-white`}>
          {status === 'Queued'
            ? `${browser} queued in Headless mode`
            : isRunning
              ? `${browser} executing in Headless mode`
              : `Headless execution ${status.toLowerCase()}`}
        </p>
        <p className="text-[11px] text-slate-300/90 truncate px-2">
          {activeStepAction
            ? activeStepAction
            : subtitle ||
              (isRunning
                ? 'Browser visual disabled — running silently in background'
                : 'No live visual shown in Headless mode · inspect Steps, Logs, or Report')}
        </p>
        {totalSteps > 0 && (
          <p className="text-[10px] font-mono text-[#A5B4FC]">
            Steps: {completedSteps}/{totalSteps}
          </p>
        )}
      </div>
    </div>
  );
};
