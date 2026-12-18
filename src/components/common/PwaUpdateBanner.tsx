import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerPwa, type PwaRegistrar, type PwaUpdateFn } from '../../pwa/registerPwa';
import { useUiStore } from '../../stores/uiStore';

export interface PwaUpdateBannerProps {
  /** Optional registrar override for deterministic unit testing. */
  registrar?: PwaRegistrar;
}

/**
 * Non-intrusive prompt-mode PWA update banner so active audio/video sessions
 * are never interrupted by unexpected page reloads.
 */
export function PwaUpdateBanner({ registrar = registerPwa }: PwaUpdateBannerProps) {
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const updateSwRef = useRef<PwaUpdateFn | null>(null);

  useEffect(() => {
    updateSwRef.current = registrar({
      onNeedRefresh: () => {
        setNeedsRefresh(true);
      },
      onOfflineReady: () => {
        useUiStore
          .getState()
          .addToast('NIGHTCORE STUDIO is ready to work offline.', 'success');
      },
    });
  }, [registrar]);

  if (!needsRefresh) {
    return null;
  }

  const handleUpdate = async () => {
    if (isUpdating) return;
    setIsUpdating(true);
    try {
      await updateSwRef.current?.(true);
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Application update available"
      className="fixed bottom-4 left-4 z-50 flex w-[calc(100%-2rem)] max-w-md items-center gap-3 rounded-xl border border-[#22D3EE]/35 bg-[#0B1222]/95 px-4 py-3 text-sm text-[#F1F5F9] shadow-[0_14px_36px_rgba(5,8,17,0.85)] backdrop-blur-md"
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#3B82F6]/35 bg-[#2563EB]/15 text-[#22D3EE]">
        <RefreshCw className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-[#F1F5F9]">
          New version of NIGHTCORE STUDIO is ready
        </p>
        <p className="mt-0.5 text-[11px] text-[#94A3B8]">
          Save your current project, then reload to apply the update.
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleUpdate()}
          disabled={isUpdating}
          className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-[#F1F5F9] transition hover:bg-[#3B82F6] disabled:opacity-60"
        >
          Update &amp; Reload
        </button>
        <button
          type="button"
          onClick={() => setNeedsRefresh(false)}
          aria-label="Later"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] transition hover:text-[#F1F5F9]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
