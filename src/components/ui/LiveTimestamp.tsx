import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { formatClockDateTime, formatDateTime, formatDuration, formatRelativeDate } from '../../utils/helpers';

export const LiveClock: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[#F8FAFC] border border-[#E5E7EB] text-[11px] font-mono text-[#334155] ${className}`}
      title="Live Dynamic Local Date & Time"
    >
      <Clock className="h-3 w-3 text-[#635BFF] shrink-0" />
      <span className="whitespace-nowrap">{formatClockDateTime(now)}</span>
    </div>
  );
};

interface LiveTimestampProps {
  iso?: string;
  prefix?: string;
  showRelative?: boolean;
  className?: string;
}

export const LiveTimestamp: React.FC<LiveTimestampProps> = ({
  iso,
  prefix,
  showRelative = true,
  className = '',
}) => {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!iso) return;
    const ms = Date.now() - new Date(iso).getTime();
    const intervalMs = ms < 120_000 ? 1000 : 15000;
    const id = window.setInterval(() => setTick((t) => t + 1), intervalMs);
    return () => window.clearInterval(id);
  }, [iso]);

  if (!iso) {
    return <span className={`text-xs text-[#94A3B8] ${className}`}>{prefix ? `${prefix} Never` : 'Never'}</span>;
  }

  return (
    <span
      className={`inline-flex items-center gap-1 text-xs text-[#64748B] ${className}`}
      title={iso}
    >
      {prefix && <span className="text-[#94A3B8]">{prefix}</span>}
      <span className="font-mono text-[11px] text-[#334155]">{formatDateTime(iso)}</span>
      {showRelative && (
        <span className="text-[11px] text-[#94A3B8]">({formatRelativeDate(iso)})</span>
      )}
    </span>
  );
};

export const LiveElapsed: React.FC<{
  startedAt?: string;
  durationMs?: number;
  running?: boolean;
  className?: string;
}> = ({ startedAt, durationMs, running = false, className = '' }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [running]);

  const elapsed =
    running && startedAt
      ? Math.max(0, nowMs - new Date(startedAt).getTime())
      : durationMs || 0;

  return <span className={`font-mono ${className}`}>{formatDuration(elapsed)}</span>;
};
