import { useMemo, useState } from 'react';
import { Check, Download, Gauge, Loader2, RotateCcw } from 'lucide-react';
import { measureLoudness, normalizeAudioLoudness } from '../../audio/loudness';
import { useAudioStore } from '../../stores/audioStore';
import { useUiStore } from '../../stores/uiStore';
import { StudioSlider } from '../editor/StudioSlider';
import { formatSignedNumber } from '../layout/studioFormatters';
import { NoTrackLoadedState } from './NoTrackLoadedState';
import {
  createStereoAudioBuffer,
  extractChannels,
  getBaseTrackTitle,
} from './toolBufferUtils';

interface LoudnessPreset {
  label: string;
  targetLufs: number;
  detail: string;
}

const LOUDNESS_PRESETS: ReadonlyArray<LoudnessPreset> = [
  { label: 'YouTube / Spotify', targetLufs: -14, detail: 'Streaming target' },
  { label: 'Nightcore', targetLufs: -11, detail: 'Energetic master' },
  { label: 'Club', targetLufs: -9, detail: 'Loud dance floor' },
];

function formatDbfs(value: number): string {
  if (!Number.isFinite(value)) {
    return '-∞ dBFS';
  }
  return `${value.toFixed(1)} dBFS`;
}

/**
 * ITU-R BS.1770-4 Loudness Normalizer with live K-weighted LUFS / sample peak metering,
 * quick streaming & club targets, soft-knee `-1.0 dBFS` limiting, and non-destructive apply/export.
 */
export function LoudnessPanel() {
  const buffer = useAudioStore((state) => state.buffer);
  const fileName = useAudioStore((state) => state.fileName);
  const isBufferModified = useAudioStore((state) => state.isBufferModified);
  const replaceActiveBuffer = useAudioStore((state) => state.replaceActiveBuffer);
  const restoreOriginalBuffer = useAudioStore((state) => state.restoreOriginalBuffer);

  const openExportModalWithOverride = useUiStore((state) => state.openExportModalWithOverride);
  const addToast = useUiStore((state) => state.addToast);

  const [targetLufs, setTargetLufs] = useState<number>(-14);
  const [isBusy, setIsBusy] = useState(false);

  const measurement = useMemo(() => {
    if (!buffer) {
      return null;
    }
    return measureLoudness(extractChannels(buffer), buffer.sampleRate);
  }, [buffer]);

  if (!buffer || !measurement) {
    return (
      <NoTrackLoadedState
        toolName="Loudness Normalizer"
        description="Measure integrated ITU-R BS.1770-4 LUFS loudness and sample peaks, then normalize with a stereo-linked soft-knee limiter."
      />
    );
  }

  const canNormalize = measurement.integratedLufs !== null && buffer.length > 0;
  const estimatedGainDelta =
    measurement.integratedLufs === null
      ? null
      : Math.min(24, Math.max(-24, targetLufs - measurement.integratedLufs));

  const runNormalization = () => {
    const channels = extractChannels(buffer);
    const result = normalizeAudioLoudness(channels, buffer.sampleRate, {
      targetLufs,
    });
    const normalizedBuffer = createStereoAudioBuffer(result.channels, buffer.sampleRate);
    return { result, normalizedBuffer };
  };

  const handleApplyToEditor = async () => {
    if (!canNormalize || isBusy) {
      return;
    }
    setIsBusy(true);
    try {
      const { result, normalizedBuffer } = runNormalization();
      await replaceActiveBuffer(normalizedBuffer);
      addToast(
        `Normalized to ${targetLufs.toFixed(1)} LUFS (${formatSignedNumber(result.appliedGainDb, 1, 'dB')}, peak ${formatDbfs(result.afterPeakDbfs)}).`,
        'success',
      );
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to normalize audio loudness.',
        'error',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleRestoreOriginal = async () => {
    if (isBusy) {
      return;
    }
    setIsBusy(true);
    try {
      await restoreOriginalBuffer();
      addToast('Restored original audio buffer.', 'info');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to restore original audio.',
        'error',
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportNormalized = () => {
    if (!canNormalize || isBusy) {
      return;
    }
    try {
      const { normalizedBuffer } = runNormalization();
      const baseName = getBaseTrackTitle(fileName);
      openExportModalWithOverride({
        buffer: normalizedBuffer,
        title: `${baseName} (${targetLufs} LUFS)`,
        bypassEditorDsp: true,
      });
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to prepare normalized export.',
        'error',
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Measurement Cards */}
      <section className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#22D3EE]/30 bg-[#2563EB]/15 text-[#22D3EE]">
              <Gauge className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                Loudness Analysis
              </h2>
              <p className="truncate text-xs text-[#94A3B8]">
                {fileName || 'Active Track'} · ITU-R BS.1770-4 K-weighted · Ceiling{' '}
                <span className="font-mono-tech text-[#F1F5F9]">-1.0 dBFS</span>
              </p>
            </div>
          </div>

          {isBufferModified && (
            <span className="font-mono-tech rounded-lg border border-[#22D3EE]/35 bg-[#06B6D4]/15 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#22D3EE]">
              Modified
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
              Integrated LUFS
            </div>
            <div className="font-mono-tech mt-2 text-2xl font-bold text-[#F1F5F9]">
              {measurement.integratedLufs === null
                ? '—'
                : `${measurement.integratedLufs.toFixed(1)} LUFS`}
            </div>
            <div className="font-mono-tech mt-1 text-[11px] text-[#94A3B8]">
              RMS: {formatDbfs(measurement.rmsDbfs)}
            </div>
          </div>

          <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
              Sample Peak (dBFS)
            </div>
            <div className="font-mono-tech mt-2 text-2xl font-bold text-[#22D3EE]">
              {formatDbfs(measurement.samplePeakDbfs)}
            </div>
            <div className="mt-1 text-[11px] text-[#94A3B8]">
              Soft-knee limiter ceiling: <span className="font-mono-tech">-1.0 dBFS</span>
            </div>
          </div>

          <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
              Estimated Gain Delta
            </div>
            <div className="font-mono-tech mt-2 text-2xl font-bold text-[#3B82F6]">
              {estimatedGainDelta === null
                ? '—'
                : formatSignedNumber(estimatedGainDelta, 1, 'dB')}
            </div>
            <div className="mt-1 text-[11px] text-[#94A3B8]">
              Clamped to <span className="font-mono-tech">±24.0 dB</span> max
            </div>
          </div>
        </div>
      </section>

      {/* Target Loudness Controls */}
      <section className="space-y-5 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-5">
        <div className="space-y-2.5">
          <span className="block text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
            Target Loudness Presets
          </span>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3" role="group" aria-label="Target loudness presets">
            {LOUDNESS_PRESETS.map((preset) => {
              const active = targetLufs === preset.targetLufs;
              return (
                <button
                  key={preset.targetLufs}
                  type="button"
                  aria-pressed={active}
                  disabled={isBusy}
                  onClick={() => setTargetLufs(preset.targetLufs)}
                  className={`flex flex-col items-start rounded-xl border px-4 py-3 text-left transition ${
                    active
                      ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.22)]'
                      : 'border-[rgba(56,189,248,0.14)] bg-[#0B1222] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
                  } disabled:cursor-not-allowed disabled:opacity-45`}
                >
                  <span className="font-display text-sm font-semibold text-[#F1F5F9]">
                    {preset.label}{' '}
                    <span className="font-mono-tech text-[#22D3EE]">
                      {preset.targetLufs} LUFS
                    </span>
                  </span>
                  <span className="mt-0.5 text-[11px] text-[#94A3B8]">{preset.detail}</span>
                </button>
              );
            })}
          </div>
        </div>

        <StudioSlider
          label="Custom Target Loudness"
          sublabel="-20 to -6 LUFS"
          value={targetLufs}
          min={-20}
          max={-6}
          step={0.5}
          displayValue={`${targetLufs.toFixed(1)} LUFS`}
          disabled={isBusy}
          onChange={setTargetLufs}
        />

        {!canNormalize && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-200">
            This track measures below the -70 LKFS gating threshold (silent) and cannot be normalized.
          </p>
        )}
      </section>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-end gap-2.5 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] px-5 py-4">
        {isBufferModified && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleRestoreOriginal()}
            className="inline-flex items-center gap-2 rounded-xl border border-[rgba(56,189,248,0.2)] bg-[#111B30] px-4 py-2.5 text-xs font-semibold text-[#94A3B8] transition hover:border-[#38BDF8]/40 hover:text-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restore Original</span>
          </button>
        )}

        <button
          type="button"
          disabled={!canNormalize || isBusy}
          onClick={() => void handleApplyToEditor()}
          className="inline-flex items-center gap-2 rounded-xl border border-[#3B82F6]/50 bg-[#2563EB]/20 px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] transition hover:border-[#22D3EE] hover:bg-[#2563EB]/30 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {isBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5 text-[#22D3EE]" />
          )}
          <span>Apply to Editor</span>
        </button>

        <button
          type="button"
          disabled={!canNormalize || isBusy}
          onClick={handleExportNormalized}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export Normalized</span>
        </button>
      </div>
    </div>
  );
}
