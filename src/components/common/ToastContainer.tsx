import { useEffect } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  useUiStore,
  type ToastMessage,
  type ToastVariant,
} from '../../stores/uiStore';

export interface ToastContainerProps {
  /** Auto-dismiss delay in milliseconds for info/success toasts (defaults to 4500 ms). */
  autoDismissMs?: number;
}

interface VariantStyle {
  icon: LucideIcon;
  borderClass: string;
  iconClass: string;
  badgeClass: string;
}

const VARIANT_STYLES: Record<ToastVariant, VariantStyle> = {
  info: {
    icon: Info,
    borderClass: 'border-[#3B82F6]/40',
    iconClass: 'text-[#3B82F6]',
    badgeClass: 'bg-[#2563EB]/15 border-[#3B82F6]/30',
  },
  success: {
    icon: CheckCircle2,
    borderClass: 'border-[#22D3EE]/45',
    iconClass: 'text-[#22D3EE]',
    badgeClass: 'bg-[#06B6D4]/15 border-[#22D3EE]/35',
  },
  warning: {
    icon: AlertTriangle,
    borderClass: 'border-amber-400/45',
    iconClass: 'text-amber-300',
    badgeClass: 'bg-amber-500/15 border-amber-400/35',
  },
  error: {
    icon: AlertCircle,
    borderClass: 'border-red-500/45',
    iconClass: 'text-red-400',
    badgeClass: 'bg-red-500/15 border-red-500/35',
  },
};

interface ToastItemProps {
  toast: ToastMessage;
  durationMs: number;
  onDismiss: (id: string) => void;
}

function ToastItem({ toast, durationMs, onDismiss }: ToastItemProps) {
  const style = VARIANT_STYLES[toast.variant];
  const Icon = style.icon;

  useEffect(() => {
    if (durationMs <= 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [toast.id, durationMs, onDismiss]);

  return (
    <div
      role={toast.variant === 'error' ? 'alert' : 'status'}
      aria-live={toast.variant === 'error' ? 'assertive' : 'polite'}
      className={`pointer-events-auto flex w-full items-start gap-3 rounded-xl border bg-[#0B1222]/95 px-3.5 py-3 text-sm text-[#F1F5F9] shadow-[0_14px_36px_rgba(5,8,17,0.8)] backdrop-blur-md ${style.borderClass}`}
    >
      <div
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${style.badgeClass}`}
      >
        <Icon className={`h-4 w-4 ${style.iconClass}`} />
      </div>

      <p className="min-w-0 flex-1 pt-0.5 text-xs leading-relaxed text-[#F1F5F9]">
        {toast.message}
      </p>

      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#94A3B8] transition hover:bg-[#111B30] hover:text-[#F1F5F9]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/**
 * Floating notification stack rendering global feedback toasts from `useUiStore`
 * with per-toast auto-dismiss timers and manual dismissal.
 */
export function ToastContainer({ autoDismissMs = 4500 }: ToastContainerProps) {
  const toasts = useUiStore((state) => state.toasts);
  const dismissToast = useUiStore((state) => state.dismissToast);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-label="Notifications"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2.5"
    >
      {toasts.map((toast) => {
        const durationMs =
          toast.variant === 'error' || toast.variant === 'warning'
            ? Math.max(autoDismissMs, 6500)
            : autoDismissMs;

        return (
          <ToastItem
            key={toast.id}
            toast={toast}
            durationMs={durationMs}
            onDismiss={dismissToast}
          />
        );
      })}
    </div>
  );
}
