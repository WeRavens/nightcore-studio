import { useEffect, useId } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useUiStore } from '../../stores/uiStore';

interface ShortcutItem {
  keys: string[];
  description: string;
  scope?: string;
}

const STUDIO_SHORTCUTS: ReadonlyArray<ShortcutItem> = [
  { keys: ['Space'], description: 'Play / Pause audio', scope: 'Editor' },
  { keys: ['B'], description: 'Toggle A (Original) / B (Nightcore)', scope: 'Editor' },
  { keys: ['L'], description: 'Toggle playback loop', scope: 'Editor' },
  { keys: ['['], description: 'Set A–B loop start (Marker A)', scope: 'Editor' },
  { keys: [']'], description: 'Set A–B loop end (Marker B)', scope: 'Editor' },
  { keys: ['Ctrl', 'Z'], description: 'Undo last DSP change', scope: 'Editor' },
  { keys: ['Ctrl', 'Y'], description: 'Redo DSP change', scope: 'Editor' },
  { keys: ['F'], description: 'Toggle Theater / Fullscreen Visualizer', scope: 'Editor' },
  { keys: ['?'], description: 'Open / Close Keyboard Shortcuts', scope: 'Global' },
  { keys: ['Esc'], description: 'Close active modal, Theater Mode, or mobile drawer', scope: 'Global' },
];

/**
 * Accessible keyboard shortcut cheat-sheet modal triggered via `?` or the TopHeader button.
 */
export function KeyboardShortcutsModal() {
  const titleId = useId();
  const isShortcutsModalOpen = useUiStore((state) => state.isShortcutsModalOpen);
  const setShortcutsModalOpen = useUiStore((state) => state.setShortcutsModalOpen);

  useEffect(() => {
    if (!isShortcutsModalOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !useUiStore.getState().isExportModalOpen) {
        event.preventDefault();
        setShortcutsModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isShortcutsModalOpen, setShortcutsModalOpen]);

  if (!isShortcutsModalOpen) {
    return null;
  }

  return (
    <div
      className="safe-area-modal fixed inset-0 z-[60] flex items-center justify-center bg-[#050811]/80 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          setShortcutsModalOpen(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-md rounded-2xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] text-[#F1F5F9] shadow-[0_24px_64px_rgba(5,8,17,0.85)]"
      >
        <div className="flex items-center justify-between border-b border-[rgba(56,189,248,0.14)] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#22D3EE]/30 bg-[#2563EB]/15 text-[#22D3EE]">
              <Keyboard className="h-4 w-4" />
            </div>
            <div>
              <h2 id={titleId} className="font-display text-base font-semibold tracking-tight">
                Keyboard Shortcuts
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Fast controls for playback and visualizer stage
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShortcutsModalOpen(false)}
            aria-label="Close keyboard shortcuts"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#94A3B8] transition hover:border-[rgba(56,189,248,0.14)] hover:bg-[#111B30] hover:text-[#F1F5F9]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="divide-y divide-[rgba(56,189,248,0.1)] px-5 py-2">
          {STUDIO_SHORTCUTS.map((item) => (
            <li
              key={item.keys.join('+')}
              className="flex items-center justify-between gap-4 py-3 text-sm"
            >
              <div className="min-w-0">
                <div className="text-[#F1F5F9]">{item.description}</div>
                {item.scope && (
                  <div className="text-[11px] text-[#94A3B8]">{item.scope}</div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {item.keys.map((keyLabel) => (
                  <kbd
                    key={keyLabel}
                    className="font-mono-tech rounded-lg border border-[#22D3EE]/30 bg-[#050811] px-2.5 py-1 text-xs font-semibold text-[#22D3EE] shadow-[inset_0_-1px_0_rgba(34,211,238,0.2)]"
                  >
                    {keyLabel}
                  </kbd>
                ))}
              </div>
            </li>
          ))}
        </ul>

        <div className="flex items-center justify-between border-t border-[rgba(56,189,248,0.14)] px-5 py-3 text-xs text-[#94A3B8]">
          <span>Shortcuts pause automatically while typing in inputs.</span>
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(false)}
            className="rounded-lg border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-3 py-1.5 font-medium text-[#F1F5F9] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
