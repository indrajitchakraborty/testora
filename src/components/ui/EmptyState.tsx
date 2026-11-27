import React from 'react';
import { LucideIcon } from 'lucide-react';
import { Button } from './Button';

interface EmptyStateProps {
  icon: LucideIcon;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  message,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-6 text-center bg-white border border-[#E5E7EB] rounded-[12px] animate-fade-in">
      <div className="h-10 w-10 rounded-[10px] bg-[#F8FAFC] border border-[#E5E7EB] flex items-center justify-center text-[#64748B] mb-3">
        <Icon className="h-5 w-5" strokeWidth={1.75} />
      </div>
      <p className="text-[13px] text-[#64748B] mb-4 max-w-xs">{message}</p>
      {actionLabel && onAction && (
        <Button size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
};
