import React from 'react';

interface StatusBadgeProps {
  status: string;
}

const STYLES: Record<string, { bg: string; text: string; dot: string }> = {
  Passed: { bg: 'bg-[#16A34A]/10', text: 'text-[#16A34A]', dot: 'bg-[#16A34A]' },
  Connected: { bg: 'bg-[#16A34A]/10', text: 'text-[#16A34A]', dot: 'bg-[#16A34A]' },
  Installed: { bg: 'bg-[#16A34A]/10', text: 'text-[#16A34A]', dot: 'bg-[#16A34A]' },
  Failed: { bg: 'bg-[#EF4444]/10', text: 'text-[#EF4444]', dot: 'bg-[#EF4444]' },
  'Connection Failed': { bg: 'bg-[#EF4444]/10', text: 'text-[#EF4444]', dot: 'bg-[#EF4444]' },
  Running: { bg: 'bg-[#3B82F6]/10', text: 'text-[#3B82F6]', dot: 'bg-[#3B82F6] animate-pulse' },
  Queued: { bg: 'bg-[#F59E0B]/10', text: 'text-[#F59E0B]', dot: 'bg-[#F59E0B]' },
  Pending: { bg: 'bg-[#F59E0B]/10', text: 'text-[#F59E0B]', dot: 'bg-[#F59E0B]' },
  Stopped: { bg: 'bg-[#F59E0B]/10', text: 'text-[#F59E0B]', dot: 'bg-[#F59E0B]' },
  Skipped: { bg: 'bg-[#64748B]/10', text: 'text-[#64748B]', dot: 'bg-[#64748B]' },
  Disconnected: { bg: 'bg-[#64748B]/10', text: 'text-[#64748B]', dot: 'bg-[#64748B]' },
  'Not Installed': { bg: 'bg-[#64748B]/10', text: 'text-[#64748B]', dot: 'bg-[#64748B]' },
  Development: { bg: 'bg-[#3B82F6]/10', text: 'text-[#3B82F6]', dot: 'bg-[#3B82F6]' },
  Staging: { bg: 'bg-[#F59E0B]/10', text: 'text-[#F59E0B]', dot: 'bg-[#F59E0B]' },
  Production: { bg: 'bg-[#635BFF]/10', text: 'text-[#635BFF]', dot: 'bg-[#635BFF]' },
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  const style = STYLES[status] || {
    bg: 'bg-[#64748B]/10',
    text: 'text-[#64748B]',
    dot: 'bg-[#64748B]',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors duration-150 ${style.bg} ${style.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {status}
    </span>
  );
};
