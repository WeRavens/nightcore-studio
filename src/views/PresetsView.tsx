import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Check, Plus, Share2, Sparkles } from 'lucide-react';
import {
  buildPresetShareUrl,
  copyTextToClipboard,
} from '../audio/presetShare';
import { BUILTIN_PRESETS } from '../audio/presets';
import {
  formatSignedNumber,
  formatSpeed,
} from '../components/layout/studioFormatters';
import { useEditorStore } from '../stores/editorStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useUiStore } from '../stores/uiStore';
import type {
  CustomPresetRecord,
  EditorParams,
  PresetDefinition,
} from '../types/studio';
import { ConfirmDeleteAction } from './ConfirmDeleteAction';

const EQ_BAND_LABELS = ['60', '250', '1k', '4k', '12k'] as const;

interface PresetCardProps {
  id: string;
  name: string;
  description: string;
  params: Omit<EditorParams, 'activePresetId'>;
  isActive: boolean;
  onApply: () => void;
  onShare: () => void;
  deleteAction?: ReactNode;
}

function PresetCard({
  name,
  description,
  params,
  isActive,
  onApply,
  onShare,
  deleteAction,
}: PresetCardProps) {
  return (
    <article
      className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
        isActive
          ? 'border-[#22D3EE]/70 bg-[#2563EB]/15 shadow-[0_0_24px_rgba(37,99,235,0.22)]'
          : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] hover:border-[#3B82F6]/50'
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-base font-semibold text-[#F1F5F9]">
              {name}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
              {description || 'Custom user Nightcore transformation profile.'}
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="rounded-md border border-[rgba(56,189,248,0.18)] bg-[#050811]/70 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
              {params.linked ? 'Linked' : 'Unlinked'}
            </span>
            {isActive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#06B6D4]/20 px-2 py-0.5 text-[10px] font-semibold text-[#22D3EE]">
                <Check className="h-3 w-3" />
                Active
              </span>
            )}
          </div>
        </div>

        {/* Numeric DSP Metrics */}
        <div className="font-mono-tech grid grid-cols-2 gap-2 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#050811]/70 p-3 text-xs sm:grid-cols-4">
          <div>
            <div className="text-[10px] uppercase text-[#94A3B8]">Speed</div>
            <div className="mt-0.5 font-semibold text-[#22D3EE]">
              {formatSpeed(params.speed)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[#94A3B8]">Pitch</div>
            <div className="mt-0.5 font-semibold text-[#F1F5F9]">
              {formatSignedNumber(params.pitchSemitones, 2, 'st')}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[#94A3B8]">Bass / Treble</div>
            <div className="mt-0.5 font-semibold text-[#F1F5F9]">
              {formatSignedNumber(params.bassDb, 0)} / {formatSignedNumber(params.trebleDb, 0)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase text-[#94A3B8]">Reverb</div>
            <div className="mt-0.5 font-semibold text-[#F1F5F9]">
              {params.reverbMix}%
              {params.reverbMix > 0 ? ` (${params.reverbDecay.toFixed(1)}s)` : ''}
            </div>
          </div>
        </div>

        {/* Compact 5-Band EQ Summary */}
        <div className="grid grid-cols-5 gap-1.5 rounded-xl border border-[rgba(56,189,248,0.1)] bg-[#0B1222]/80 px-2.5 py-2 text-center">
          {params.eqBands.map((gain, idx) => (
            <div key={EQ_BAND_LABELS[idx]}>
              <div className="font-mono-tech text-[10px] text-[#94A3B8]">
                {EQ_BAND_LABELS[idx]}
              </div>
              <div
                className={`font-mono-tech text-[11px] font-semibold ${
                  gain > 0
                    ? 'text-[#22D3EE]'
                    : gain < 0
                      ? 'text-[#3B82F6]'
                      : 'text-[#94A3B8]'
                }`}
              >
                {formatSignedNumber(gain, 0)}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-[rgba(56,189,248,0.12)] pt-3.5">
        <div>{deleteAction}</div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onShare}
            aria-label={`Share ${name}`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] px-3 py-1.5 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE]/60 hover:bg-[#2563EB]/15"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Share</span>
          </button>
          <button
            type="button"
            onClick={onApply}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold transition ${
              isActive
                ? 'border border-[#22D3EE]/50 bg-[#06B6D4]/15 text-[#22D3EE]'
                : 'bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.28)] hover:brightness-110'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Apply Preset</span>
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * One-click Nightcore preset gallery showcasing all 7 built-in studio profiles
 * alongside IndexedDB-persisted custom user presets.
 */
export function PresetsView() {
  const nameInputId = useId();
  const descInputId = useId();

  const currentParams = useEditorStore((state) => state.params);
  const applyPreset = useEditorStore((state) => state.applyPreset);

  const customPresets = useLibraryStore((state) => state.customPresets);
  const saveCustomPreset = useLibraryStore((state) => state.saveCustomPreset);
  const deleteCustomPreset = useLibraryStore((state) => state.deleteCustomPreset);

  const setRoute = useUiStore((state) => state.setRoute);
  const addToast = useUiStore((state) => state.addToast);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleApply = (preset: PresetDefinition | CustomPresetRecord) => {
    applyPreset(preset);
    addToast(`Applied "${preset.name}" preset.`, 'success');
  };

  const handleShare = async (
    presetName: string,
    presetParams: Omit<EditorParams, 'activePresetId'>,
  ) => {
    const shareUrl = buildPresetShareUrl(presetName, presetParams);
    const copied = await copyTextToClipboard(shareUrl);
    if (copied) {
      addToast('Shareable preset link copied to clipboard.', 'success');
    } else {
      addToast('Unable to copy preset link to clipboard.', 'warning');
    }
  };

  const handleSaveCustom = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || isSaving) {
      return;
    }

    setIsSaving(true);
    try {
      const saved = await saveCustomPreset({
        name: trimmedName,
        description: description.trim(),
      });
      setName('');
      setDescription('');
      addToast(`Saved custom preset "${saved.name}".`, 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to save custom preset.',
        'error',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteCustom = async (preset: CustomPresetRecord) => {
    setDeletingId(preset.id);
    try {
      await deleteCustomPreset(preset.id);
      addToast(`Deleted custom preset "${preset.name}".`, 'info');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to delete custom preset.',
        'error',
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Presets
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            One-click Nightcore voice & tempo profiles — apply instantly or save your current
            editor settings as a reusable custom preset.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRoute('editor')}
          className="rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-4 py-2 text-xs font-semibold text-[#F1F5F9] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE]"
        >
          Open Nightcore Editor
        </button>
      </div>

      {/* 7 Built-in Presets */}
      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
          Built-in Studio Presets
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {BUILTIN_PRESETS.map((preset) => (
            <PresetCard
              key={preset.id}
              id={preset.id}
              name={preset.name}
              description={preset.description}
              params={preset.params}
              isActive={currentParams.activePresetId === preset.id}
              onApply={() => handleApply(preset)}
              onShare={() => void handleShare(preset.name, preset.params)}
            />
          ))}
        </div>
      </section>

      {/* Custom Presets Section */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
            Custom Presets
          </h2>
          <p className="text-xs text-[#94A3B8]">
            Capture your current Speed, Pitch, Bass, Treble, Reverb, and 5-Band EQ configuration.
          </p>
        </div>

        <form
          onSubmit={handleSaveCustom}
          className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Save Current Settings as Custom Preset
            </h3>
            <span className="font-mono-tech text-xs text-[#22D3EE]">
              {formatSpeed(currentParams.speed)} ·{' '}
              {formatSignedNumber(currentParams.pitchSemitones, 2, 'st')} · Bass{' '}
              {formatSignedNumber(currentParams.bassDb, 0, 'dB')} · Reverb{' '}
              {currentParams.reverbMix}%
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor={nameInputId}
                className="mb-1.5 block text-xs font-medium text-[#94A3B8]"
              >
                Preset Name
              </label>
              <input
                id={nameInputId}
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Crystal Eurobeat"
                maxLength={60}
                className="w-full rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#050811] px-3.5 py-2 text-sm text-[#F1F5F9] placeholder-[#94A3B8]/50 outline-none focus:border-[#22D3EE]"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor={descInputId}
                className="mb-1.5 block text-xs font-medium text-[#94A3B8]"
              >
                Description
              </label>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  id={descInputId}
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional notes on EQ or mood…"
                  maxLength={140}
                  className="w-full rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#050811] px-3.5 py-2 text-sm text-[#F1F5F9] placeholder-[#94A3B8]/50 outline-none focus:border-[#22D3EE]"
                />
                <button
                  type="submit"
                  disabled={!name.trim() || isSaving}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.3)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Plus className="h-4 w-4" />
                  <span>{isSaving ? 'Saving…' : 'Save Custom Preset'}</span>
                </button>
              </div>
            </div>
          </div>
        </form>

        {customPresets.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[rgba(56,189,248,0.16)] bg-[#0B1222]/60 px-5 py-8 text-center text-sm text-[#94A3B8]">
            No custom presets saved yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {customPresets.map((custom) => {
              const { activePresetId: _ignored, ...customShareParams } = custom.params;
              return (
                <PresetCard
                  key={custom.id}
                  id={custom.id}
                  name={custom.name}
                  description={custom.description}
                  params={custom.params}
                  isActive={currentParams.activePresetId === custom.id}
                  onApply={() => handleApply(custom)}
                  onShare={() => void handleShare(custom.name, customShareParams)}
                  deleteAction={
                    <ConfirmDeleteAction
                      itemName={custom.name}
                      isDeleting={deletingId === custom.id}
                      onConfirm={() => handleDeleteCustom(custom)}
                    />
                  }
                />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
