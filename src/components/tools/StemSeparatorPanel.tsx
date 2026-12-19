import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Check,
  Cpu,
  Download,
  FileUp,
  HardDrive,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_HTDEMUCS_MODEL_SIZE_BYTES,
} from '../../audio/stemModelCache';
import {
  STEM_MIX_PRESETS,
  STEM_NAMES,
  computeEffectiveStemGains,
  extractSingleStem,
  mixStemsToStereo,
  type StemName,
} from '../../audio/stemMixer';
import { useAudioStore } from '../../stores/audioStore';
import { useStemStore } from '../../stores/stemStore';
import { useUiStore } from '../../stores/uiStore';
import { StudioSlider } from '../editor/StudioSlider';
import { formatBytes } from '../layout/studioFormatters';
import { NoTrackLoadedState } from './NoTrackLoadedState';
import {
  createLocalAudioContext,
  createStereoAudioBuffer,
  getBaseTrackTitle,
  resolveSafeDuration,
} from './toolBufferUtils';

interface StemMeta {
  id: StemName;
  label: string;
  hint: string;
  accentText: string;
  accentBorder: string;
  accentBg: string;
}

const STEM_META: Readonly<Record<StemName, StemMeta>> = {
  vocals: {
    id: 'vocals',
    label: 'Vocals',
    hint: 'Lead & backing voice',
    accentText: 'text-[#22D3EE]',
    accentBorder: 'border-[#22D3EE]/35',
    accentBg: 'bg-[#06B6D4]/15',
  },
  drums: {
    id: 'drums',
    label: 'Drums',
    hint: 'Kicks, snares & percussion',
    accentText: 'text-[#3B82F6]',
    accentBorder: 'border-[#3B82F6]/35',
    accentBg: 'bg-[#2563EB]/15',
  },
  bass: {
    id: 'bass',
    label: 'Bass',
    hint: 'Sub & bassline',
    accentText: 'text-[#10B981]',
    accentBorder: 'border-[#10B981]/35',
    accentBg: 'bg-[#10B981]/15',
  },
  other: {
    id: 'other',
    label: 'Other',
    hint: 'Synths, guitars & FX',
    accentText: 'text-[#F59E0B]',
    accentBorder: 'border-[#F59E0B]/35',
    accentBg: 'bg-[#F59E0B]/15',
  },
};

function formatDurationSeconds(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * On-demand 4-stem AI separation & Nightcore stem mixer powered by HTDemucs + ONNX Runtime Web.
 * Prefers WebGPU with single-threaded WASM fallback (zero COOP/COEP headers required).
 */
export function StemSeparatorPanel() {
  const buffer = useAudioStore((state) => state.buffer);
  const originalBuffer = useAudioStore((state) => state.originalBuffer);
  const fileName = useAudioStore((state) => state.fileName);
  const isBufferModified = useAudioStore((state) => state.isBufferModified);
  const replaceActiveBuffer = useAudioStore((state) => state.replaceActiveBuffer);
  const restoreOriginalBuffer = useAudioStore((state) => state.restoreOriginalBuffer);
  const pauseEditorPlayback = useAudioStore((state) => state.pause);

  const openExportModalWithOverride = useUiStore((state) => state.openExportModalWithOverride);
  const addToast = useUiStore((state) => state.addToast);

  const accelerator = useStemStore((state) => state.accelerator);
  const isCacheSupported = useStemStore((state) => state.isCacheSupported);
  const isModelCached = useStemStore((state) => state.isModelCached);
  const cachedModelSizeBytes = useStemStore((state) => state.cachedModelSizeBytes);
  const localModelName = useStemStore((state) => state.localModelName);
  const isDownloadingModel = useStemStore((state) => state.isDownloadingModel);
  const downloadProgress = useStemStore((state) => state.downloadProgress);
  const downloadLoadedBytes = useStemStore((state) => state.downloadLoadedBytes);
  const downloadTotalBytes = useStemStore((state) => state.downloadTotalBytes);
  const isSeparating = useStemStore((state) => state.isSeparating);
  const separationProgress = useStemStore((state) => state.separationProgress);
  const separationMessage = useStemStore((state) => state.separationMessage);
  const error = useStemStore((state) => state.error);
  const sourceTrackRef = useStemStore((state) => state.sourceTrackRef);
  const separatedStems = useStemStore((state) => state.separatedStems);
  const mixer = useStemStore((state) => state.mixer);
  const activePresetId = useStemStore((state) => state.activePresetId);

  const initEnvironment = useStemStore((state) => state.initEnvironment);
  const downloadModel = useStemStore((state) => state.downloadModel);
  const cancelDownload = useStemStore((state) => state.cancelDownload);
  const clearCachedModel = useStemStore((state) => state.clearCachedModel);
  const loadLocalModel = useStemStore((state) => state.loadLocalModel);
  const clearLocalModel = useStemStore((state) => state.clearLocalModel);
  const separateTrack = useStemStore((state) => state.separateTrack);
  const cancelSeparation = useStemStore((state) => state.cancelSeparation);
  const setStemGain = useStemStore((state) => state.setStemGain);
  const toggleStemMute = useStemStore((state) => state.toggleStemMute);
  const toggleStemSolo = useStemStore((state) => state.toggleStemSolo);
  const applyMixPreset = useStemStore((state) => state.applyMixPreset);
  const resetMixer = useStemStore((state) => state.resetMixer);
  const clearStems = useStemStore((state) => state.clearStems);
  const clearError = useStemStore((state) => state.clearError);

  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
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
    void initEnvironment();
  }, [initEnvironment]);

  const activeSourceRef = originalBuffer ?? buffer;

  useEffect(() => {
    stopPreview();
    if (sourceTrackRef !== null && sourceTrackRef !== activeSourceRef) {
      clearStems();
    }
  }, [activeSourceRef, sourceTrackRef, clearStems, stopPreview]);

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, [stopPreview]);

  const hasMatchingStems = separatedStems !== null && activeSourceRef !== null && sourceTrackRef === activeSourceRef;
  const effectiveGains = computeEffectiveStemGains(mixer);

  const handleLocalFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    await loadLocalModel(file);
    if (!useStemStore.getState().error) {
      addToast(`Loaded local model: ${file.name}`, 'success');
    }
  };

  const handleDownloadModel = async () => {
    const ok = await downloadModel();
    if (ok) {
      addToast('HTDemucs 4-stem AI model ready.', 'success');
    }
  };

  const handleClearCache = async () => {
    await clearCachedModel();
    addToast('Cleared cached AI model from device storage.', 'info');
  };

  const handleSeparate = async () => {
    if (!buffer) {
      return;
    }
    stopPreview();
    const ok = await separateTrack(buffer, originalBuffer, fileName);
    if (ok) {
      addToast('Separated Vocals, Drums, Bass, and Other stems.', 'success');
    }
  };

  const handleTogglePreview = async () => {
    if (isPreviewing) {
      stopPreview();
      return;
    }
    if (!hasMatchingStems || !separatedStems) {
      return;
    }

    stopPreview();
    const requestId = previewRequestIdRef.current;

    try {
      pauseEditorPlayback();
      const mixedChannels = mixStemsToStereo(separatedStems, mixer);
      const mixedBuffer = createStereoAudioBuffer(mixedChannels, separatedStems.sampleRate);
      const ctx = createLocalAudioContext();
      previewCtxRef.current = ctx;
      if (typeof ctx.resume === 'function' && ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (previewRequestIdRef.current !== requestId) {
        if (previewCtxRef.current === ctx) {
          previewCtxRef.current = null;
        }
        if (typeof ctx.close === 'function') {
          void ctx.close().catch(() => {});
        }
        return;
      }

      const source = ctx.createBufferSource();
      source.buffer = mixedBuffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (previewRequestIdRef.current === requestId) {
          stopPreview();
        }
      };

      previewSourceRef.current = source;
      setIsPreviewing(true);
      source.start(0);
    } catch (err) {
      stopPreview();
      addToast(
        err instanceof Error ? err.message : 'Unable to preview stem mix.',
        'error',
      );
    }
  };

  const handleApplyMix = async () => {
    if (!hasMatchingStems || !separatedStems || isApplying) {
      return;
    }
    stopPreview();
    setIsApplying(true);
    try {
      const mixedChannels = mixStemsToStereo(separatedStems, mixer);
      const mixedBuffer = createStereoAudioBuffer(mixedChannels, separatedStems.sampleRate);
      await replaceActiveBuffer(mixedBuffer);
      addToast('Applied custom stem mix to Nightcore Editor.', 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to apply stem mix.',
        'error',
      );
    } finally {
      setIsApplying(false);
    }
  };

  const handleRestoreOriginal = async () => {
    if (isApplying) {
      return;
    }
    stopPreview();
    setIsApplying(true);
    try {
      await restoreOriginalBuffer();
      addToast('Restored original audio buffer.', 'info');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to restore original audio.',
        'error',
      );
    } finally {
      setIsApplying(false);
    }
  };

  const handleExportSingleStem = (stem: StemName) => {
    if (!hasMatchingStems || !separatedStems) {
      return;
    }
    try {
      const channels = extractSingleStem(separatedStems, stem);
      const stemBuffer = createStereoAudioBuffer(channels, separatedStems.sampleRate);
      const baseName = getBaseTrackTitle(fileName);
      openExportModalWithOverride({
        buffer: stemBuffer,
        title: `${baseName} (${STEM_META[stem].label})`,
        bypassEditorDsp: true,
      });
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to prepare stem export.',
        'error',
      );
    }
  };

  const handleExportCustomMix = () => {
    if (!hasMatchingStems || !separatedStems) {
      return;
    }
    try {
      const mixedChannels = mixStemsToStereo(separatedStems, mixer);
      const mixedBuffer = createStereoAudioBuffer(mixedChannels, separatedStems.sampleRate);
      const baseName = getBaseTrackTitle(fileName);
      openExportModalWithOverride({
        buffer: mixedBuffer,
        title: `${baseName} (Stem Mix)`,
        bypassEditorDsp: true,
      });
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to prepare mix export.',
        'error',
      );
    }
  };

  const handleControlChange = (fn: () => void) => {
    if (isPreviewing) {
      stopPreview();
    }
    fn();
  };

  const displayDownloadPct = Math.round(downloadProgress * 100);
  const displaySeparationPct = Math.round(separationProgress * 100);
  const displayCachedSize = cachedModelSizeBytes ?? DEFAULT_HTDEMUCS_MODEL_SIZE_BYTES;
  const activeDuration = buffer ? resolveSafeDuration(buffer) : 0;

  return (
    <div className="space-y-5">
      {/* Header & Accelerator Card */}
      <section className="rounded-2xl border border-[rgba(56,189,248,0.16)] bg-[#0B1222] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#22D3EE]/35 bg-[#2563EB]/15 text-[#22D3EE]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                AI Stem Separation (HTDemucs 4-Stem)
              </h2>
              <p className="max-w-2xl text-xs leading-relaxed text-[#94A3B8]">
                Isolate <span className="text-[#22D3EE]">Vocals</span>,{' '}
                <span className="text-[#3B82F6]">Drums</span>,{' '}
                <span className="text-[#10B981]">Bass</span>, and{' '}
                <span className="text-[#F59E0B]">Other</span> 100% locally in your browser. Audio
                never leaves your device.
              </p>
            </div>
          </div>

          {accelerator === 'webgpu' ? (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#22D3EE]/40 bg-[#06B6D4]/15 px-3 py-1.5 text-[11px] font-semibold text-[#22D3EE]">
              <Zap className="h-3.5 w-3.5" />
              <span>WebGPU Accelerated</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-3 py-1.5 text-[11px] font-semibold text-[#F59E0B]">
              <Cpu className="h-3.5 w-3.5" />
              <span>WASM CPU Mode</span>
            </span>
          )}
        </div>

        {accelerator === 'wasm' && (
          <p className="mt-3 rounded-xl border border-[#F59E0B]/20 bg-[#111B30] px-3.5 py-2 text-[11px] text-[#94A3B8]">
            WebGPU was not detected on this device. Separation will fall back to single-threaded
            WASM CPU mode, which works reliably but runs slower on longer tracks.
          </p>
        )}
      </section>

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-950/35 px-4 py-3 text-xs text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss error"
            className="rounded-lg p-1 text-rose-300 transition hover:bg-rose-500/20 hover:text-rose-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* On-Demand Model Manager */}
      <section className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[rgba(56,189,248,0.2)] bg-[#0B1222] text-[#3B82F6]">
              <HardDrive className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">
                {localModelName
                  ? `Local Model: ${localModelName}`
                  : isModelCached
                    ? `HTDemucs 4-Stem Cached (${formatBytes(displayCachedSize)})`
                    : 'Model Not Downloaded (~172 MB on-demand)'}
              </div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                {localModelName
                  ? 'Using your local .onnx file directly from memory (offline ready).'
                  : isModelCached
                    ? 'Saved in browser Cache Storage for offline reuse.'
                    : isCacheSupported
                      ? 'Downloaded from Hugging Face only when you click Download or Separate.'
                      : 'Browser Cache Storage unavailable; model will stay in memory for this session.'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".onnx"
              aria-label="Load local ONNX model file"
              className="hidden"
              onChange={(event) => {
                void handleLocalFileChange(event);
              }}
            />

            {!isDownloadingModel && !localModelName && !isModelCached && (
              <button
                type="button"
                disabled={isSeparating}
                onClick={() => {
                  void handleDownloadModel();
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-3.5 py-2 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.28)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download AI Model (~172 MB)</span>
              </button>
            )}

            {isDownloadingModel && (
              <button
                type="button"
                onClick={cancelDownload}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20"
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancel Download</span>
              </button>
            )}

            {localModelName ? (
              <button
                type="button"
                disabled={isSeparating}
                onClick={clearLocalModel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.2)] bg-[#0B1222] px-3 py-2 text-xs font-semibold text-[#94A3B8] transition hover:border-[#22D3EE]/50 hover:text-[#F1F5F9] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Remove Local Model</span>
              </button>
            ) : (
              isModelCached &&
              !isDownloadingModel && (
                <button
                  type="button"
                  disabled={isSeparating}
                  onClick={() => {
                    void handleClearCache();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.2)] bg-[#0B1222] px-3 py-2 text-xs font-semibold text-[#94A3B8] transition hover:border-rose-400/50 hover:text-rose-200 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Cache</span>
                </button>
              )
            )}

            <button
              type="button"
              disabled={isDownloadingModel || isSeparating}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.2)] bg-[#0B1222] px-3 py-2 text-xs font-semibold text-[#F1F5F9] transition hover:border-[#22D3EE]/60 hover:bg-[#06B6D4]/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileUp className="h-3.5 w-3.5 text-[#22D3EE]" />
              <span>Load Local .onnx</span>
            </button>
          </div>
        </div>

        {isDownloadingModel && (
          <div className="mt-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
                <span>Downloading HTDemucs model…</span>
              </span>
              <span className="font-mono-tech text-[#22D3EE]">
                {formatBytes(downloadLoadedBytes)} /{' '}
                {formatBytes(downloadTotalBytes ?? DEFAULT_HTDEMUCS_MODEL_SIZE_BYTES)} ·{' '}
                {displayDownloadPct}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="AI model download progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={displayDownloadPct}
              className="h-2 overflow-hidden rounded-full bg-[#050811]"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#22D3EE] transition-[width] duration-150"
                style={{ width: `${Math.max(2, displayDownloadPct)}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Track Separation Action */}
      {!buffer ? (
        <NoTrackLoadedState
          toolName="AI Stem Separation"
          description="Load an audio track to split it into Vocals, Drums, Bass, and Other stems locally with ONNX / WebGPU AI."
        />
      ) : (
        <section className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-semibold text-[#F1F5F9]">
                {fileName || 'Active Track'}
              </div>
              <div className="font-mono-tech mt-0.5 text-[11px] text-[#94A3B8]">
                Duration {formatDurationSeconds(activeDuration)} · Output 44.1 kHz Stereo ·{' '}
                {hasMatchingStems ? '4 stems ready' : 'Not separated yet'}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isSeparating ? (
                <button
                  type="button"
                  onClick={cancelSeparation}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 px-4 py-2.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20"
                >
                  <X className="h-4 w-4" />
                  <span>Cancel</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isDownloadingModel}
                  onClick={() => {
                    void handleSeparate();
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.32)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{hasMatchingStems ? 'Re-Separate Stems' : 'Separate 4 Stems'}</span>
                </button>
              )}
            </div>
          </div>

          {isSeparating && (
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
                  <span>{separationMessage || 'Separating stems…'}</span>
                </span>
                <span className="font-mono-tech text-[#22D3EE]">{displaySeparationPct}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="AI stem separation progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={displaySeparationPct}
                className="h-2 overflow-hidden rounded-full bg-[#050811]"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#22D3EE] transition-[width] duration-150"
                  style={{ width: `${Math.max(2, displaySeparationPct)}%` }}
                />
              </div>
            </div>
          )}
        </section>
      )}

      {/* 4-Stem Nightcore Mixer */}
      {hasMatchingStems && separatedStems && !isSeparating && (
        <section className="space-y-5 rounded-2xl border border-[rgba(56,189,248,0.16)] bg-[#111B30] p-5">
          {/* Quick Presets */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                Quick Nightcore Stem Presets
              </span>
              <button
                type="button"
                onClick={() => handleControlChange(resetMixer)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#94A3B8] transition hover:text-[#22D3EE]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Mixer</span>
              </button>
            </div>

            <div
              role="group"
              aria-label="Stem mix presets"
              className="flex flex-wrap gap-2"
            >
              {STEM_MIX_PRESETS.map((preset) => {
                const isActive = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isActive}
                    title={preset.description}
                    onClick={() => handleControlChange(() => applyMixPreset(preset.id))}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      isActive
                        ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#F1F5F9] shadow-[0_0_14px_rgba(37,99,235,0.22)]'
                        : 'border-[rgba(56,189,248,0.14)] bg-[#0B1222] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stem Strips */}
          <div className="space-y-3">
            {STEM_NAMES.map((stem) => {
              const meta = STEM_META[stem];
              const control = mixer[stem];
              const effectiveGain = effectiveGains[stem];
              const isSilent = effectiveGain === 0;

              return (
                <div
                  key={stem}
                  className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-4"
                >
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${meta.accentBorder} ${meta.accentBg} ${meta.accentText}`}
                      >
                        {meta.label}
                      </span>
                      <span className="text-[11px] text-[#94A3B8]">{meta.hint}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="font-mono-tech mr-1.5 text-[11px] text-[#94A3B8]">
                        {isSilent ? 'Muted' : `${Math.round(effectiveGain * 100)}%`}
                      </span>

                      <button
                        type="button"
                        aria-label={`Mute ${meta.label}`}
                        aria-pressed={control.muted}
                        onClick={() => handleControlChange(() => toggleStemMute(stem))}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg border text-[11px] font-bold transition sm:h-7 sm:w-7 ${
                          control.muted
                            ? 'border-rose-400/70 bg-rose-500/20 text-rose-200'
                            : 'border-[rgba(56,189,248,0.16)] bg-[#111B30] text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        M
                      </button>

                      <button
                        type="button"
                        aria-label={`Solo ${meta.label}`}
                        aria-pressed={control.solo}
                        onClick={() => handleControlChange(() => toggleStemSolo(stem))}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg border text-[11px] font-bold transition sm:h-7 sm:w-7 ${
                          control.solo
                            ? 'border-[#22D3EE]/70 bg-[#06B6D4]/20 text-[#22D3EE]'
                            : 'border-[rgba(56,189,248,0.16)] bg-[#111B30] text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        S
                      </button>

                      <button
                        type="button"
                        aria-label={`Export ${meta.label}`}
                        onClick={() => handleExportSingleStem(stem)}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-[rgba(56,189,248,0.16)] bg-[#111B30] px-2.5 text-[11px] font-semibold text-[#94A3B8] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE] sm:h-7 sm:px-2"
                      >
                        <Download className="h-3 w-3" />
                        <span className="hidden sm:inline">Export</span>
                      </button>
                    </div>
                  </div>

                  <StudioSlider
                    label={`${meta.label} volume`}
                    value={control.gain}
                    min={0}
                    max={1.5}
                    step={0.05}
                    displayValue={`${Math.round(control.gain * 100)}%`}
                    onChange={(val) => handleControlChange(() => setStemGain(stem, val))}
                  />
                </div>
              );
            })}
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                void handleTogglePreview();
              }}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition ${
                isPreviewing
                  ? 'border-[#22D3EE] bg-[#06B6D4]/20 text-[#22D3EE]'
                  : 'border-[rgba(56,189,248,0.22)] bg-[#0B1222] text-[#F1F5F9] hover:border-[#22D3EE]/60'
              }`}
            >
              {isPreviewing ? (
                <>
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop Preview</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Preview Mix</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isApplying}
              onClick={() => {
                void handleApplyMix();
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.3)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isApplying ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              <span>Apply Mix to Editor</span>
            </button>

            <button
              type="button"
              onClick={handleExportCustomMix}
              className="inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/35 bg-[#0B1222] px-4 py-2.5 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15"
            >
              <Download className="h-4 w-4" />
              <span>Export Custom Mix</span>
            </button>

            {isBufferModified && (
              <button
                type="button"
                disabled={isApplying}
                onClick={() => {
                  void handleRestoreOriginal();
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-[rgba(56,189,248,0.2)] bg-[#0B1222] px-3.5 py-2.5 text-xs font-semibold text-[#94A3B8] transition hover:text-[#F1F5F9] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore Original</span>
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
