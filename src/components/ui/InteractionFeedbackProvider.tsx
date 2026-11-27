import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MousePointerClick,
  Play,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from './Button';
import { formatClockDateTime, formatDateTime, uid } from '../../utils/helpers';

export interface ConfirmOptions {
  title: string;
  message: string;
  details?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary' | 'warning';
}

export interface ButtonClickRecord {
  id: string;
  label: string;
  context: string;
  timestamp: string;
}

interface ActionPopupItem {
  id: string;
  label: string;
  kind: 'click' | 'confirmed' | 'cancelled';
  timestamp: string;
}

interface InteractionContextValue {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  events: ButtonClickRecord[];
  totalClicks: number;
  confirmAllButtons: boolean;
  setConfirmAllButtons: (value: boolean) => void;
  clearEvents: () => void;
  listenerModalOpen: boolean;
  setListenerModalOpen: (open: boolean) => void;
}

const InteractionContext = createContext<InteractionContextValue | null>(null);

export const useConfirm = () => {
  const ctx = useContext(InteractionContext);
  if (!ctx) {
    throw new Error('useConfirm must be used inside InteractionFeedbackProvider');
  }
  return ctx.confirm;
};

export const useButtonListener = () => {
  const ctx = useContext(InteractionContext);
  if (!ctx) {
    throw new Error('useButtonListener must be used inside InteractionFeedbackProvider');
  }
  return ctx;
};

function extractButtonLabel(btn: HTMLElement): string {
  const explicit = btn.getAttribute('data-action-label') || btn.getAttribute('aria-label') || btn.getAttribute('title');
  const text = (btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
  const chosen = text || explicit || 'Button Action';
  return chosen.length > 48 ? `${chosen.slice(0, 45)}...` : chosen;
}

export const InteractionFeedbackProvider: React.FC<{
  activeViewLabel?: string;
  children: React.ReactNode;
}> = ({ activeViewLabel = 'Workspace', children }) => {
  const [confirmState, setConfirmState] = useState<{
    options: ConfirmOptions;
    openedAt: string;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [liveNow, setLiveNow] = useState<Date>(() => new Date());
  const [events, setEvents] = useState<ButtonClickRecord[]>([]);
  const [totalClicks, setTotalClicks] = useState(0);
  const [popups, setPopups] = useState<ActionPopupItem[]>([]);
  const [confirmAllButtons, setConfirmAllButtons] = useState(false);
  const [listenerModalOpen, setListenerModalOpen] = useState(false);

  const confirmResolverRef = useRef<((ok: boolean) => void) | null>(null);
  const bypassNextRef = useRef<WeakSet<HTMLElement>>(new WeakSet());
  const activeViewRef = useRef(activeViewLabel);
  activeViewRef.current = activeViewLabel;

  useEffect(() => {
    const id = window.setInterval(() => setLiveNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const pushPopup = useCallback((label: string, kind: ActionPopupItem['kind']) => {
    const item: ActionPopupItem = {
      id: uid('pop'),
      label,
      kind,
      timestamp: new Date().toISOString(),
    };
    setPopups((prev) => [item, ...prev].slice(0, 2));
    window.setTimeout(() => {
      setPopups((prev) => prev.filter((p) => p.id !== item.id));
    }, 2400);
  }, []);

  const confirm = useCallback(
    (options: ConfirmOptions): Promise<boolean> => {
      return new Promise((resolve) => {
        if (confirmResolverRef.current) {
          confirmResolverRef.current(false);
        }
        confirmResolverRef.current = resolve;
        setConfirmState({
          options,
          openedAt: new Date().toISOString(),
          resolve,
        });
      });
    },
    []
  );

  const closeConfirm = useCallback(
    (accepted: boolean) => {
      if (!confirmState) return;
      const label = confirmState.options.confirmLabel || confirmState.options.title;
      const resolver = confirmState.resolve;
      confirmResolverRef.current = null;
      setConfirmState(null);
      resolver(accepted);
      pushPopup(label, accepted ? 'confirmed' : 'cancelled');
    },
    [confirmState, pushPopup]
  );

  useEffect(() => {
    if (!confirmState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeConfirm(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmState, closeConfirm]);

  // Global document button click listener across the entire application
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest('button, [role="button"]') as HTMLElement | null;
      if (!btn) return;
      if (btn.getAttribute('data-confirm-control') === 'true') return;
      if ((btn as HTMLButtonElement).disabled) return;

      // Visual click pulse animation on the clicked button
      btn.classList.remove('animate-button-click');
      void btn.offsetWidth;
      btn.classList.add('animate-button-click');
      window.setTimeout(() => {
        btn.classList.remove('animate-button-click');
      }, 400);

      const label = extractButtonLabel(btn);
      const nowIso = new Date().toISOString();

      setTotalClicks((c) => c + 1);
      setEvents((prev) => [
        {
          id: uid('clk'),
          label,
          context: activeViewRef.current,
          timestamp: nowIso,
        },
        ...prev.slice(0, 49),
      ]);

      if (confirmAllButtons && !bypassNextRef.current.has(btn)) {
        const skipsInlineConfirm = btn.getAttribute('data-has-confirm') === 'true';
        if (!skipsInlineConfirm && btn.getAttribute('type') !== 'submit') {
          e.preventDefault();
          e.stopPropagation();
          void confirm({
            title: `Confirm "${label}"`,
            message: `Proceed with clicking "${label}" in ${activeViewRef.current}?`,
            confirmLabel: 'Proceed',
            variant: 'primary',
          }).then((ok) => {
            if (ok) {
              bypassNextRef.current.add(btn);
              btn.click();
              window.setTimeout(() => bypassNextRef.current.delete(btn), 50);
            }
          });
          return;
        }
      }

      pushPopup(label, 'click');
    };

    document.addEventListener('click', handleGlobalClick, true);
    return () => document.removeEventListener('click', handleGlobalClick, true);
  }, [confirmAllButtons, confirm, pushPopup]);

  const variant = confirmState?.options.variant || 'danger';

  return (
    <InteractionContext.Provider
      value={{
        confirm,
        events,
        totalClicks,
        confirmAllButtons,
        setConfirmAllButtons,
        clearEvents: () => {
          setEvents([]);
          setTotalClicks(0);
        },
        listenerModalOpen,
        setListenerModalOpen,
      }}
    >
      {children}

      {/* Animated Confirmation Popup Pill for Every Button Click */}
      <div
        className="fixed bottom-4 left-4 z-50 flex flex-col gap-2 pointer-events-none max-w-xs w-full"
        aria-live="polite"
      >
        {popups.map((p) => {
          const isCancel = p.kind === 'cancelled';
          const isConfirmed = p.kind === 'confirmed';
          return (
            <div
              key={p.id}
              className={`pointer-events-auto bg-white/95 backdrop-blur-xs border rounded-[12px] shadow-lg px-3.5 py-2.5 flex items-start gap-2.5 animate-confirm-pop ${
                isCancel
                  ? 'border-[#F59E0B]/40'
                  : isConfirmed
                    ? 'border-[#16A34A]/40'
                    : 'border-[#635BFF]/30'
              }`}
            >
              <div
                className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 animate-icon-pop ${
                  isCancel
                    ? 'bg-[#F59E0B]/15 text-[#B45309]'
                    : isConfirmed
                      ? 'bg-[#16A34A]/15 text-[#16A34A]'
                      : 'bg-[#635BFF]/12 text-[#635BFF]'
                }`}
              >
                {isCancel ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : isConfirmed ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <MousePointerClick className="h-3.5 w-3.5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    {isCancel
                      ? 'Action Cancelled'
                      : isConfirmed
                        ? 'Action Confirmed'
                        : 'Button Listener'}
                  </span>
                  <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A] animate-pulse shrink-0" />
                </div>
                <p className="text-xs font-semibold text-[#111827] truncate">{p.label}</p>
                <p className="text-[10px] font-mono text-[#64748B] mt-0.5">
                  {formatDateTime(p.timestamp)}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Animated Interactive Confirmation Modal Popup */}
      {confirmState && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#111827]/40 backdrop-blur-[3px] animate-fade-in"
          onClick={() => closeConfirm(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-modal-title"
        >
          <div
            className="w-full max-w-md bg-white border border-[#E5E7EB] rounded-[14px] shadow-xl overflow-hidden animate-modal-spring"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className={`h-9 w-9 rounded-[10px] flex items-center justify-center shrink-0 animate-icon-pop ${
                    variant === 'danger'
                      ? 'bg-[#EF4444]/12 text-[#EF4444]'
                      : variant === 'warning'
                        ? 'bg-[#F59E0B]/15 text-[#B45309]'
                        : 'bg-[#635BFF]/12 text-[#635BFF]'
                  }`}
                >
                  {variant === 'danger' ? (
                    <Trash2 className="h-4.5 w-4.5" />
                  ) : variant === 'warning' ? (
                    <ShieldAlert className="h-4.5 w-4.5" />
                  ) : (
                    <Play className="h-4.5 w-4.5" />
                  )}
                </div>
                <div>
                  <h2 id="confirm-modal-title" className="text-[15px] font-semibold text-[#111827]">
                    {confirmState.options.title}
                  </h2>
                  <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
                    {confirmState.options.message}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-confirm-control="true"
                onClick={() => closeConfirm(false)}
                className="p-1 rounded-md text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] cursor-pointer"
                aria-label="Close confirmation"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-5 py-3.5 space-y-3 bg-[#F8FAFC]/60">
              {confirmState.options.details && (
                <div className="px-3 py-2 rounded-[8px] bg-white border border-[#E5E7EB] text-xs font-mono text-[#334155] break-words">
                  {confirmState.options.details}
                </div>
              )}
              <div className="flex items-center justify-between text-[11px] font-mono text-[#64748B]">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3 w-3 text-[#635BFF]" />
                  Current Time:
                </span>
                <span>{formatClockDateTime(liveNow)}</span>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#E5E7EB] flex items-center justify-end gap-2 bg-white">
              <Button
                variant="secondary"
                size="sm"
                data-confirm-control="true"
                onClick={() => closeConfirm(false)}
              >
                {confirmState.options.cancelLabel || 'Cancel'}
              </Button>
              <Button
                variant={variant === 'danger' ? 'danger' : 'primary'}
                size="sm"
                data-confirm-control="true"
                onClick={() => closeConfirm(true)}
              >
                {confirmState.options.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Global Button Click Listener Activity & Mode Modal */}
      {listenerModalOpen && (
        <div
          className="fixed inset-0 z-[55] flex items-center justify-center p-4 bg-[#111827]/35 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setListenerModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-lg bg-white border border-[#E5E7EB] rounded-[14px] shadow-xl overflow-hidden animate-modal-spring"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-[8px] bg-[#635BFF]/12 text-[#635BFF] flex items-center justify-center animate-icon-pop">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold text-[#111827]">
                    Global Button Listener &amp; Confirmations
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Captures every button interaction with live dynamic timestamps.
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-confirm-control="true"
                onClick={() => setListenerModalOpen(false)}
                className="p-1 rounded-md text-[#64748B] hover:text-[#111827] hover:bg-[#F8FAFC] cursor-pointer"
                aria-label="Close listener modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <label className="flex items-center justify-between gap-4 p-3 rounded-[10px] bg-[#F8FAFC] border border-[#E5E7EB] cursor-pointer">
                <div>
                  <p className="text-xs font-semibold text-[#111827]">
                    Interactive Confirm Modal for All Buttons
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Off (Smart): Modal for Delete, Multi-Delete, Stop, Reset &amp; Suite Run + animated popup for every click. On: Modal before every button action.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={confirmAllButtons}
                  onChange={(e) => setConfirmAllButtons(e.target.checked)}
                  className="h-4 w-4 accent-[#635BFF] cursor-pointer shrink-0"
                />
              </label>

              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#111827]">
                  Captured Click Events ({totalClicks})
                </span>
                {events.length > 0 && (
                  <button
                    type="button"
                    data-confirm-control="true"
                    onClick={() => {
                      setEvents([]);
                      setTotalClicks(0);
                    }}
                    className="text-[#635BFF] hover:underline cursor-pointer"
                  >
                    Clear log
                  </button>
                )}
              </div>

              <div className="max-h-64 overflow-y-auto border border-[#E5E7EB] rounded-[10px] divide-y divide-[#E5E7EB]">
                {events.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-[#64748B]">
                    Click any button in Testora to see listener events appear live.
                  </p>
                ) : (
                  events.map((ev) => (
                    <div key={ev.id} className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-[#111827] truncate">{ev.label}</p>
                        <p className="text-[10px] text-[#64748B]">{ev.context}</p>
                      </div>
                      <span className="text-[10px] font-mono text-[#475569] shrink-0">
                        {formatDateTime(ev.timestamp)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </InteractionContext.Provider>
  );
};
