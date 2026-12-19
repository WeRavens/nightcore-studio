import { RotateCcw, Share2, Sparkles } from 'lucide-react';
import {
  buildPresetShareUrl,
  copyTextToClipboard,
} from '../../audio/presetShare';
import { BUILTIN_PRESETS } from '../../audio/presets';
import { useEditorStore } from '../../stores/editorStore';
import { useLibraryStore } from '../../stores/libraryStore';
import { useUiStore } from '../../stores/uiStore';
import { formatSpeed } from '../layout/studioFormatters';

export interface PresetStripProps {
  className?: string;
}

/**
 * Horizontal one-click Nightcore preset strip surfacing all 7 built-in studio profiles,
 * any saved custom presets, and a quick Reset All control.
 */
export function PresetStrip({ className = '' }: PresetStripProps) {
  const params = useEditorStore((state) => state.params);
  const activePresetId = params.activePresetId;
  const applyPreset = useEditorStore((state) => state.applyPreset);
  const resetAll = useEditorStore((state) => state.resetAll);
  const customPresets = useLibraryStore((state) => state.customPresets);
  const projectName = useUiStore((state) => state.projectName);
  const addToast = useUiStore((state) => state.addToast);

  const handleReset = () => {
    resetAll();
    addToast('Reset editor parameters to neutral defaults.', 'info');
  };

  const handleSharePreset = async () => {
    const activePreset =
      BUILTIN_PRESETS.find((preset) => preset.id === activePresetId) ??
      customPresets.find((preset) => preset.id === activePresetId);
    const resolvedName =
      activePreset?.name ??
      (projectName.trim() && projectName !== 'Untitled Project'
        ? projectName.trim()
        : 'Custom Mix');
    const { activePresetId: _ignored, ...shareParams } = params;
    const shareUrl = buildPresetShareUrl(resolvedName, shareParams);
    const copied = await copyTextToClipboard(shareUrl);
    if (copied) {
      addToast('Shareable preset link copied to clipboard.', 'success');
    } else {
      addToast('Unable to copy preset link to clipboard.', 'warning');
    }
  };

  return (
    <section
      aria-label="Preset strip"
      className={`rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-4 ${className}`.trim()}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#22D3EE]" />
          <h2 className="font-display text-sm font-semibold tracking-tight text-[#F1F5F9]">
            One-Click Presets
          </h2>
          {activePresetId === null && (
            <span className="rounded-md border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
              Custom Dial
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSharePreset()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-3 py-1 text-xs font-medium text-[#22D3EE] transition hover:border-[#22D3EE]/60 hover:bg-[#2563EB]/15"
          >
            <Share2 className="h-3 w-3" />
            <span>Share Preset</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-3 py-1 text-xs font-medium text-[#94A3B8] transition hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]"
          >
            <RotateCcw className="h-3 w-3 text-[#3B82F6]" />
            <span>Reset All</span>
          </button>
        </div>
      </div>

      <div
        role="group"
        aria-label="Nightcore presets"
        className="flex flex-wrap gap-2"
      >
        {BUILTIN_PRESETS.map((preset) => {
          const active = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={active}
              title={preset.description}
              onClick={() => applyPreset(preset)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] ${
                active
                  ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.22)]'
                  : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]'
              }`}
            >
              <span>{preset.name}</span>
              <span
                className={`font-mono-tech text-[11px] font-semibold ${
                  active ? 'text-[#22D3EE]' : 'text-[#3B82F6]'
                }`}
              >
                {formatSpeed(preset.params.speed)}
              </span>
            </button>
          );
        })}

        {customPresets.map((custom) => {
          const active = activePresetId === custom.id;
          return (
            <button
              key={custom.id}
              type="button"
              aria-pressed={active}
              title={custom.description || 'Saved custom preset'}
              onClick={() => applyPreset(custom)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] ${
                active
                  ? 'border-[#22D3EE]/70 bg-[#06B6D4]/20 text-[#F1F5F9] shadow-[0_0_16px_rgba(6,182,212,0.2)]'
                  : 'border-[#06B6D4]/25 bg-[#111B30] text-[#94A3B8] hover:border-[#22D3EE]/50 hover:text-[#F1F5F9]'
              }`}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[#22D3EE]"
              />
              <span>{custom.name}</span>
              <span className="font-mono-tech text-[11px] font-semibold text-[#22D3EE]">
                {formatSpeed(custom.params.speed)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
