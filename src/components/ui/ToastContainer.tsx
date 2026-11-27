import React from 'react';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { AppNotification } from '../../types';

interface ToastContainerProps {
  toasts: AppNotification[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.slice(0, 3).map((toast) => {
        const Icon =
          toast.variant === 'success'
            ? CheckCircle2
            : toast.variant === 'error'
              ? AlertCircle
              : toast.variant === 'warning'
                ? AlertTriangle
                : Info;
        const iconColor =
          toast.variant === 'success'
            ? 'text-[#16A34A]'
            : toast.variant === 'error'
              ? 'text-[#EF4444]'
              : toast.variant === 'warning'
                ? 'text-[#F59E0B]'
                : 'text-[#635BFF]';

        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-start gap-2.5 bg-white border border-[#E5E7EB] rounded-[10px] px-3.5 py-2.5 shadow-md animate-scale-in"
          >
            <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${iconColor}`} strokeWidth={1.75} />
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-medium text-[#111827] truncate">{toast.title}</p>
              {toast.description && (
                <p className="text-xs text-[#64748B] line-clamp-2 mt-0.5">{toast.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="text-[#64748B] hover:text-[#111827] p-0.5 rounded cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
