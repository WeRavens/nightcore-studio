import { useState } from 'react';
import { BookmarkPlus, Sparkles, X } from 'lucide-react';
import { useLibraryStore } from '../../stores/libraryStore';
import { useUiStore } from '../../stores/uiStore';

/**
 * Floating banner displayed when a preset is loaded via a `?preset=` share link,
 * allowing the user to save it directly to Custom Presets or dismiss it.
 */
export function SharedPresetBanner() {
  const sharedPresetBanner = useUiStore((state) => state.sharedPresetBanner);
  const setSharedPresetBanner = useUiStore((state) => state.setSharedPresetBanner);
  const addToast = useUiStore((state) => state.addToast);
  const [isSaving, setIsSaving] = useState(false);

  if (sharedPresetBanner === null) {
    return null;
  }

  const handleSave = async () => {
    if (isSaving) {
      return;
    }
    setIsSaving(true);
    try {
      await useLibraryStore.getState().saveCustomPreset({
        name: sharedPresetBanner.name,
        description: 'Imported from shared preset link',
        params: {
          ...sharedPresetBanner.params,
          eqBands: [...sharedPresetBanner.params.eqBands] as [
            number,
            number,
            number,
            number,
            number,
          ],
          activePresetId: null,
        },
      });
      addToast(`Saved "${sharedPresetBanner.name}" to My Presets.`, 'success');
      setSharedPresetBanner(null);
    } catch (error) {
      addToast(
        error instanceof Error
          ? error.message
          : 'Failed to save shared preset.',
        'error',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Loaded shared preset"
      className="fixed top-4 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 flex-wrap items-center gap-3 rounded-xl border border-[#22D3EE]/40 bg-[#0B1222]/95 px-4 py-3 text-sm text-[#F1F5F9] shadow-[0_14px_36px_rgba(5,8,17,0.85)] backdrop-blur-md"
    >
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#3B82F6]/35 bg-[#2563EB]/20 text-[#22D3EE]">
        <Sparkles className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold text-[#F1F5F9]">
          Loaded shared preset: {sharedPresetBanner.name}
        </p>
        <p className="mt-0.5 text-[11px] text-[#94A3B8]">
          Active in Nightcore Editor — save it to keep in your preset library.
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={isSaving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-[#F1F5F9] transition hover:bg-[#3B82F6] disabled:opacity-60"
        >
          <BookmarkPlus className="h-3.5 w-3.5 text-[#22D3EE]" />
          <span>{isSaving ? 'Saving…' : 'Save to My Presets'}</span>
        </button>
        <button
          type="button"
          onClick={() => setSharedPresetBanner(null)}
          aria-label="Dismiss"
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-[rgba(56,189,248,0.16)] bg-[#111B30] px-2.5 text-xs font-medium text-[#94A3B8] transition hover:text-[#F1F5F9]"
        >
          <X className="h-3.5 w-3.5" />
          <span>Dismiss</span>
        </button>
      </div>
    </div>
  );
}
