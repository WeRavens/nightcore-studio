import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Loader2,
  Play,
  RotateCcw,
  Scissors,
  Square,
} from 'lucide-react';
import { applyTrimAndFade, type FadeCurve } from '../../audio/trimFade';
import { useAudioStore } from '../../stores/audioStore';
import { useUiStore } from '../../stores/uiStore';
import { StudioSlider } from '../editor/StudioSlider';
import { NoTrackLoadedState } from './NoTrackLoadedState';
import {
  createLocalAudioContext,
  createStereoAudioBuffer,
  extractChannels,
  getBaseTrackTitle,
  resolveSafeDuration,
} from './toolBufferUtils';

const MIN_CLIP_DURATION_SEC = 0.1;
const MAX_FADE_SEC = 10;

function roundToHundredth(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatSeconds(value: number): string {
  return `${Math.max(0, value).toFixed(2)} s`;
}

/**
 * Trim & Fade tool for cutting a track to `[startSec, endSec]` with cosine or linear
 * fade envelopes, isolated raw preview playback, non-destructive apply/restore, and direct export.
 */
export function TrimFadePanel() {
  const buffer = useAudioStore((state) => state.buffer);
  const fileName = useAudioStore((state) => state.fileName);
  const duration = useAudioStore((state) => state.duration);
  const peaks = useAudioStore((state) => state.peaks);
  const isBufferModified = useAudioStore((state) => state.isBufferModified);
  const replaceActiveBuffer = useAudioStore((state) => state.replaceActiveBuffer);
  const restoreOriginalBuffer = useAudioStore((state) => state.restoreOriginalBuffer);
  const pauseEditorPlayback = useAudioStore((state) => state.pause);

  const openExportModalWithOverride = useUiStore((state) => state.openExportModalWithOverride);
  const addToast = useUiStore((state) => state.addToast);

  const effectiveDuration = useMemo(() => {
    if (!buffer) {
      return 0;
    }
    if (Number.isFinite(duration) && duration > 0) {
      return duration;
    }
    return resolveSafeDuration(buffer);
  }, [buffer, duration]);

  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [fadeInSec, setFadeInSec] = useState(0);
  const [fadeOutSec, setFadeOutSec] = useState(0);
  const [fadeCurve, setFadeCurve] = useState<FadeCurve>('cosine');
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const previewCtxRef = useRef<AudioContext | null>(null);
  const previewSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const previewRequestIdRef = useRef(0);

  const stopPreview = useCallback(() => {
    previewRequestIdRef.current += 1;
    const source = previewSourceRef.current;
    previewSourceRef.current = null;
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Ignore if already ended.
      }
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect errors on torn-down nodes.
      }
    }

    const ctx = previewCtxRef.current;
    previewCtxRef.current = null;
    if (ctx && typeof ctx.close === 'function') {
      void ctx.close().catch(() => {});
    }
    setIsPreviewing(false);
  }, []);

  useEffect(() => {
    setStartSec(0);
    setEndSec(roundToHundredth(effectiveDuration));
    setFadeInSec(0);
    setFadeOutSec(0);
    stopPreview();
  }, [buffer, effectiveDuration, stopPreview]);

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, [stopPreview]);

  const displayBars = useMemo(() => {
    if (peaks.length > 0) {
      return peaks;
    }
    return new Float32Array(96).fill(0.28);
  }, [peaks]);

  if (!buffer) {
    return (
      <NoTrackLoadedState
        toolName="Trim & Fade"
        description="Cut intros, outros, or highlights with smooth cosine or linear fade envelopes without altering your original audio."
      />
    );
  }

  const canProcess = effectiveDuration >= MIN_CLIP_DURATION_SEC - 1e-6;
  const minSpan = Math.min(MIN_CLIP_DURATION_SEC, effectiveDuration);
  const safeStart = Math.min(Math.max(0, startSec), Math.max(0, effectiveDuration - minSpan));
  const safeEnd = Math.min(effectiveDuration, Math.max(safeStart + minSpan, endSec));
  const selectionDuration = Math.max(0, safeEnd - safeStart);
  const startRatio = effectiveDuration > 0 ? safeStart / effectiveDuration : 0;
  const endRatio = effectiveDuration > 0 ? safeEnd / effectiveDuration : 1;
  const selectionWidthRatio = Math.max(0, endRatio - startRatio);
  const effectiveFadeIn = Math.min(fadeInSec, selectionDuration);
  const effectiveFadeOut = Math.min(fadeOutSec, selectionDuration);
  const fadeInPercent = selectionDuration > 0 ? (effectiveFadeIn / selectionDuration) * 100 : 0;
  const fadeOutPercent = selectionDuration > 0 ? (effectiveFadeOut / selectionDuration) * 100 : 0;

  const buildTrimmedBuffer = (): AudioBuffer => {
    const channels = extractChannels(buffer);
    const trimmed = applyTrimAndFade(channels, buffer.sampleRate, {
      startSec: safeStart,
      endSec: safeEnd,
      fadeInSec,
      fadeOutSec,
      fadeCurve,
    });
    return createStereoAudioBuffer(trimmed, buffer.sampleRate);
  };

  const handleStartChange = (nextStart: number) => {
    const clamped = Math.min(Math.max(0, nextStart), Math.max(0, effectiveDuration - minSpan));
    setStartSec(roundToHundredth(clamped));
    if (safeEnd - clamped < minSpan) {
      setEndSec(roundToHundredth(Math.min(effectiveDuration, clamped + minSpan)));
    }
  };

  const handleEndChange = (nextEnd: number) => {
    const clamped = Math.min(effectiveDuration, Math.max(minSpan, nextEnd));
    setEndSec(roundToHundredth(clamped));
    if (clamped - safeStart < minSpan) {
      setStartSec(roundToHundredth(Math.max(0, clamped - minSpan)));
    }
  };

  const applyPresetRange = (preset: 'full' | 'first30' | 'middle15') => {
    if (preset === 'full') {
      setStartSec(0);
      setEndSec(roundToHundredth(effectiveDuration));
      return;
    }
    if (preset === 'first30') {
      setStartSec(0);
      setEndSec(roundToHundredth(Math.min(30, effectiveDuration)));
      return;
    }
    if (effectiveDuration <= 15) {
      setStartSec(0);
      setEndSec(roundToHundredth(effectiveDuration));
      return;
    }
    const mid = effectiveDuration / 2;
    setStartSec(roundToHundredth(Math.max(0, mid - 7.5)));
    setEndSec(roundToHundredth(Math.min(effectiveDuration, mid + 7.5)));
  };

  const handleTogglePreview = async () => {
    if (isPreviewing) {
      stopPreview();
      return;
    }
    if (!canProcess || isBusy) {
      return;
    }

    stopPreview();
    const requestId = ++previewRequestIdRef.current;
    pauseEditorPlayback();

    try {
      const previewBuffer = buildTrimmedBuffer();
      const ctx = createLocalAudioContext();
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        await ctx.resume();
      }
      if (requestId !== previewRequestIdRef.current) {
        if (typeof ctx.close === 'function') {
          void ctx.close().catch(() => {});
        }
        return;
      }
      const source = ctx.createBufferSource();
      source.buffer = previewBuffer;
      source.connect(ctx.destination);
      previewCtxRef.current = ctx;
      previewSourceRef.current = source;

      source.onended = () => {
        if (previewSourceRef.current === source) {
          stopPreview();
        }
      };

      setIsPreviewing(true);
      source.start(0);
    } catch (err) {
      if (requestId !== previewRequestIdRef.current) {
        return;
      }
      stopPreview();
      addToast(
        err instanceof Error ? err.message : 'Unable to preview trimmed audio.',
        'error',
      );
    }
  };

  const handleApplyToEditor = async () => {
    if (!canProcess || isBusy) {
      return;
    }
    stopPreview();
    setIsBusy(true);
    try {
      const trimmedBuffer = buildTrimmedBuffer();
      await replaceActiveBuffer(trimmedBuffer);
      addToast(
        `Applied trim & fade (${formatSeconds(trimmedBuffer.duration)}) to editor.`,
        'success',
      );
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to apply trim & fade.',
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
    stopPreview();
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

  const handleExportTrimmed = () => {
    if (!canProcess || isBusy) {
      return;
    }
    stopPreview();
    try {
      const trimmedBuffer = buildTrimmedBuffer();
      const baseName = getBaseTrackTitle(fileName);
      openExportModalWithOverride({
        buffer: trimmedBuffer,
        title: `${baseName} (Trimmed)`,
        bypassEditorDsp: true,
      });
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to prepare trimmed export.',
        'error',
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Waveform Range Preview Card */}
      <section className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#22D3EE]/30 bg-[#2563EB]/15 text-[#22D3EE]">
              <Scissors className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                Waveform Selection
              </h2>
              <p className="truncate text-xs text-[#94A3B8]">
                {fileName || 'Active Track'} ·{' '}
                <span className="font-mono-tech text-[#F1F5F9]">
                  {formatSeconds(effectiveDuration)}
                </span>{' '}
                total
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tech rounded-lg border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-2.5 py-1 text-xs text-[#94A3B8]">
              Selection:{' '}
              <span className="font-semibold text-[#22D3EE]">
                {formatSeconds(selectionDuration)}
              </span>
            </span>
            {isBufferModified && (
              <span className="font-mono-tech rounded-lg border border-[#22D3EE]/35 bg-[#06B6D4]/15 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#22D3EE]">
                Modified
              </span>
            )}
          </div>
        </div>

        <div
          aria-label="Waveform range preview"
          className="relative flex h-32 w-full items-center gap-[2px] overflow-hidden rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#050811] px-2 py-3"
        >
          {/* Active range tint */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 border-x-2 border-[#22D3EE] bg-[#2563EB]/12"
            style={{
              left: `${startRatio * 100}%`,
              width: `${selectionWidthRatio * 100}%`,
            }}
          >
            {fadeInPercent > 0 && (
              <div
                className="h-full border-r border-[#22D3EE]/30 bg-gradient-to-r from-[#050811]/85 to-transparent"
                style={{ width: `${Math.min(100, fadeInPercent)}%` }}
              />
            )}
            {fadeOutPercent > 0 && (
              <div
                className="absolute inset-y-0 right-0 border-l border-[#22D3EE]/30 bg-gradient-to-l from-[#050811]/85 to-transparent"
                style={{ width: `${Math.min(100, fadeOutPercent)}%` }}
              />
            )}
          </div>

          {Array.from(displayBars, (peak, index) => {
            const barPosition = (index + 0.5) / displayBars.length;
            const inRange = barPosition >= startRatio && barPosition <= endRatio;
            const heightPercent = Math.max(10, Math.min(100, peak * 100));
            return (
              <span
                key={index}
                aria-hidden="true"
                className={`relative z-10 flex-1 rounded-full transition-colors ${
                  inRange
                    ? 'bg-gradient-to-t from-[#2563EB] to-[#22D3EE]'
                    : 'bg-[#94A3B8]/25'
                }`}
                style={{ height: `${heightPercent}%` }}
              />
            );
          })}
        </div>

        <div className="font-mono-tech mt-2.5 flex items-center justify-between text-[11px] text-[#94A3B8]">
          <span>0.00 s</span>
          <span className="text-[#22D3EE]">
            {formatSeconds(safeStart)} → {formatSeconds(safeEnd)}
          </span>
          <span>{formatSeconds(effectiveDuration)}</span>
        </div>
      </section>

      {/* Trim & Fade Controls */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="space-y-4 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Trim Bounds
            </h3>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick trim presets">
              {(
                [
                  { id: 'full', label: 'Full' },
                  { id: 'first30', label: 'First 30s' },
                  { id: 'middle15', label: 'Middle 15s' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={!canProcess || isBusy}
                  onClick={() => applyPresetRange(preset.id)}
                  className="rounded-lg border border-[rgba(56,189,248,0.18)] bg-[#0B1222] px-2.5 py-1 text-[11px] font-medium text-[#94A3B8] transition hover:border-[#22D3EE]/60 hover:text-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <StudioSlider
            label="Start (s)"
            value={safeStart}
            min={0}
            max={Math.max(0, roundToHundredth(effectiveDuration - minSpan))}
            step={0.05}
            displayValue={formatSeconds(safeStart)}
            disabled={!canProcess || isBusy}
            onChange={handleStartChange}
          />

          <StudioSlider
            label="End (s)"
            value={safeEnd}
            min={minSpan}
            max={Math.max(minSpan, roundToHundredth(effectiveDuration))}
            step={0.05}
            displayValue={formatSeconds(safeEnd)}
            disabled={!canProcess || isBusy}
            onChange={handleEndChange}
          />

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <span aria-hidden="true" className="block text-[11px] text-[#94A3B8]">
                Start
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  aria-label="Trim start seconds"
                  min={0}
                  max={Math.max(0, roundToHundredth(effectiveDuration - minSpan))}
                  step={0.1}
                  value={safeStart}
                  disabled={!canProcess || isBusy}
                  onChange={(event) => {
                    const parsed = Number.parseFloat(event.target.value);
                    if (Number.isFinite(parsed)) {
                      handleStartChange(parsed);
                    }
                  }}
                  className="font-mono-tech w-full rounded-lg border border-[rgba(56,189,248,0.18)] bg-[#0B1222] px-2.5 py-1.5 text-xs text-[#F1F5F9] outline-none transition focus:border-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45"
                />
                <span aria-hidden="true" className="font-mono-tech text-[11px] text-[#94A3B8]">
                  s
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <span aria-hidden="true" className="block text-[11px] text-[#94A3B8]">
                End
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  aria-label="Trim end seconds"
                  min={minSpan}
                  max={Math.max(minSpan, roundToHundredth(effectiveDuration))}
                  step={0.1}
                  value={safeEnd}
                  disabled={!canProcess || isBusy}
                  onChange={(event) => {
                    const parsed = Number.parseFloat(event.target.value);
                    if (Number.isFinite(parsed)) {
                      handleEndChange(parsed);
                    }
                  }}
                  className="font-mono-tech w-full rounded-lg border border-[rgba(56,189,248,0.18)] bg-[#0B1222] px-2.5 py-1.5 text-xs text-[#F1F5F9] outline-none transition focus:border-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45"
                />
                <span aria-hidden="true" className="font-mono-tech text-[11px] text-[#94A3B8]">
                  s
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Fade Envelopes
            </h3>
            <div className="flex rounded-lg border border-[rgba(56,189,248,0.18)] bg-[#0B1222] p-0.5" role="group" aria-label="Fade curve">
              {(['cosine', 'linear'] as const).map((curve) => {
                const active = fadeCurve === curve;
                return (
                  <button
                    key={curve}
                    type="button"
                    aria-pressed={active}
                    disabled={!canProcess || isBusy}
                    onClick={() => setFadeCurve(curve)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize transition ${
                      active
                        ? 'bg-[#2563EB]/25 text-[#22D3EE] shadow-[inset_0_0_0_1px_rgba(34,211,238,0.45)]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    } disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    {curve === 'cosine' ? 'Cosine' : 'Linear'}
                  </button>
                );
              })}
            </div>
          </div>

          <StudioSlider
            label="Fade In"
            sublabel="0–10s"
            value={fadeInSec}
            min={0}
            max={MAX_FADE_SEC}
            step={0.1}
            displayValue={formatSeconds(fadeInSec)}
            disabled={!canProcess || isBusy}
            onChange={(value) => setFadeInSec(Math.round(value * 10) / 10)}
          />

          <StudioSlider
            label="Fade Out"
            sublabel="0–10s"
            value={fadeOutSec}
            min={0}
            max={MAX_FADE_SEC}
            step={0.1}
            displayValue={formatSeconds(fadeOutSec)}
            disabled={!canProcess || isBusy}
            onChange={(value) => setFadeOutSec(Math.round(value * 10) / 10)}
          />
        </section>
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] px-5 py-4">
        <button
          type="button"
          disabled={!canProcess || isBusy}
          onClick={() => void handleTogglePreview()}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            isPreviewing
              ? 'border-[#22D3EE] bg-[#06B6D4]/20 text-[#22D3EE]'
              : 'border-[rgba(56,189,248,0.22)] bg-[#111B30] text-[#F1F5F9] hover:border-[#22D3EE]/60 hover:text-[#22D3EE]'
          }`}
        >
          {isPreviewing ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{isPreviewing ? 'Stop Preview' : 'Preview Selection'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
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
            disabled={!canProcess || isBusy}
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
            disabled={!canProcess || isBusy}
            onClick={handleExportTrimmed}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Trimmed</span>
          </button>
        </div>
      </div>
    </div>
  );
}
