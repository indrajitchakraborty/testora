import React from 'react';

interface ActivityPoint {
  label: string;
  passed: number;
  failed: number;
}

export const ActivityChart: React.FC<{ points: ActivityPoint[]; title?: string }> = ({
  points,
  title = 'Execution Activity',
}) => {
  const maxTotal = Math.max(1, ...points.map((p) => p.passed + p.failed));

  return (
    <div className="bg-white border border-[#E5E7EB] rounded-[12px] p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-[13px] font-medium text-[#111827]">{title}</h3>
        <div className="flex items-center gap-3 text-[11px] text-[#64748B]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#16A34A]" /> Passed
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#EF4444]" /> Failed
          </span>
        </div>
      </div>
      <div className="flex items-end gap-2 h-24 pt-2">
        {points.map((p) => {
          const total = p.passed + p.failed;
          const heightPct = total === 0 ? 6 : Math.max(14, Math.round((total / maxTotal) * 100));
          const passPct = total === 0 ? 0 : Math.round((p.passed / total) * 100);
          return (
            <div key={p.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
              <div
                className="w-full max-w-[26px] rounded-[6px] overflow-hidden bg-[#F1F5F9] flex flex-col justify-end transition-all duration-200"
                style={{ height: `${heightPct}%` }}
                title={`${p.label}: ${p.passed} passed, ${p.failed} failed`}
              >
                {total > 0 && (
                  <>
                    {p.failed > 0 && (
                      <div className="w-full bg-[#EF4444]/85" style={{ height: `${100 - passPct}%` }} />
                    )}
                    {p.passed > 0 && (
                      <div className="w-full bg-[#16A34A]/85" style={{ height: `${passPct}%` }} />
                    )}
                  </>
                )}
              </div>
              <span className="text-[10px] text-[#64748B] truncate max-w-full">{p.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
