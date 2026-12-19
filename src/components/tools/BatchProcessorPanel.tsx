import { useId, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FileAudio,
  Loader2,
  Play,
  Square,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { BUILTIN_PRESETS } from '../../audio/presets';
import type { BatchItemStatus } from '../../export/batchProcessor';
import { useBatchStore } from '../../stores/batchStore';
import { useLibraryStore } from '../../stores/libraryStore';
import { useUiStore } from '../../stores/uiStore';
import type { Mp3BitrateOption, SampleRateOption } from '../../types/studio';
import { formatBytes, formatSpeed } from '../layout/studioFormatters';

const BITRATE_OPTIONS: Mp3BitrateOption[] = [128, 192, 256, 320];
const SAMPLE_RATE_OPTIONS: SampleRateOption[] = [44100, 48000];

const STATUS_BADGE_MAP: Record<
  BatchItemStatus,
  { label: string; className: string }
> = {
  pending: {
    label: 'Pending',
    className: 'border-[rgba(56,189,248,0.2)] bg-[#0B1222] text-[#94A3B8]',
  },
  processing: {
    label: 'Processing',
    className: 'border-[#3B82F6]/45 bg-[#2563EB]/20 text-[#3B82F6]',
  },
  done: {
    label: 'Done',
    className: 'border-[#22D3EE]/45 bg-[#06B6D4]/15 text-[#22D3EE]',
  },
  error: {
    label: 'Error',
    className: 'border-red-500/40 bg-red-950/35 text-red-300',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'border-amber-500/35 bg-amber-950/25 text-amber-300',
  },
};

/**
 * Multi-file sequential Batch Nightcore queue with preset selection, per-track auto-BPM,
 * MP3/WAV/FLAC output configuration, progress tracking, cancelation, and ZIP download.
 */
export function BatchProcessorPanel() {
  const presetSelectId = useId();
  const autoBpmId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isZipping, setIsZipping] = useState(false);

  const items = useBatchStore((state) => state.items);
  const presetId = useBatchStore((state) => state.presetId);
  const autoBpm = useBatchStore((state) => state.autoBpm);
  const format = useBatchStore((state) => state.format);
  const bitrateKbps = useBatchStore((state) => state.bitrateKbps);
  const sampleRate = useBatchStore((state) => state.sampleRate);
  const isRunning = useBatchStore((state) => state.isRunning);
  const overallProgress = useBatchStore((state) => state.overallProgress);
  const addFiles = useBatchStore((state) => state.addFiles);
  const removeItem = useBatchStore((state) => state.removeItem);
  const clearItems = useBatchStore((state) => state.clearItems);
  const setConfig = useBatchStore((state) => state.setConfig);
  const startBatch = useBatchStore((state) => state.startBatch);
  const cancelBatch = useBatchStore((state) => state.cancelBatch);
  const downloadAllZip = useBatchStore((state) => state.downloadAllZip);
  const downloadSingleItem = useBatchStore((state) => state.downloadSingleItem);

  const customPresets = useLibraryStore((state) => state.customPresets);
  const addToast = useUiStore((state) => state.addToast);

  const doneCount = items.filter((item) => item.status === 'done').length;
  const progressPercent = Math.round(Math.min(1, Math.max(0, overallProgress)) * 100);

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    if (fileList && fileList.length > 0) {
      addFiles(Array.from(fileList));
    }
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (isRunning) {
      return;
    }
    const fileList = event.dataTransfer?.files;
    if (fileList && fileList.length > 0) {
      addFiles(Array.from(fileList));
    }
  };

  const handleDownloadZip = async () => {
    if (doneCount === 0 || isZipping) {
      return;
    }
    setIsZipping(true);
    try {
      const outcome = await downloadAllZip();
      if (outcome === 'cancelled') {
        addToast('ZIP save cancelled.', 'info');
      } else if (outcome === 'picker' || outcome === 'download') {
        addToast(`Downloaded ${doneCount} track${doneCount === 1 ? '' : 's'} as ZIP.`, 'success');
      }
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to build batch ZIP archive.',
        'error',
      );
    } finally {
      setIsZipping(false);
    }
  };

  const handleDownloadSingle = async (id: string) => {
    try {
      const outcome = await downloadSingleItem(id);
      if (outcome === 'cancelled') {
        addToast('Track save cancelled.', 'info');
      } else if (outcome === 'picker' || outcome === 'download') {
        addToast('Track downloaded.', 'success');
      }
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to save track.',
        'error',
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Multi-file Dropzone */}
      <div
        data-testid="batch-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragging && !isRunning) {
            setIsDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsDragging(false);
          }
        }}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-between gap-4 rounded-2xl border-2 border-dashed p-6 text-center transition sm:flex-row sm:text-left ${
          isDragging
            ? 'border-[#22D3EE] bg-[#2563EB]/15 shadow-[0_0_24px_rgba(34,211,238,0.2)]'
            : 'border-[rgba(56,189,248,0.22)] bg-[#0B1222] hover:border-[#3B82F6]/50'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*"
          multiple
          disabled={isRunning}
          aria-label="Add audio files for batch processing"
          onChange={handleFileInputChange}
          className="hidden"
        />

        <div className="flex flex-col items-center gap-3.5 sm:flex-row">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#22D3EE]/30 bg-[#2563EB]/15 text-[#22D3EE]">
            <Upload className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Drop Multiple Audio Tracks
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Queued sequentially in local memory to prevent crashes. Export as MP3, WAV, or FLAC.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isRunning}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-[#22D3EE]/40 bg-[#111B30] px-4 py-2.5 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Add Audio Files</span>
        </button>
      </div>

      {/* Batch Settings Grid */}
      <section className="grid grid-cols-1 gap-4 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-5 lg:grid-cols-2">
        <div className="space-y-4">
          {/* Preset Selector */}
          <div>
            <label
              htmlFor={presetSelectId}
              className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-[#94A3B8]"
            >
              Preset
            </label>
            <select
              id={presetSelectId}
              aria-label="Batch preset"
              value={presetId}
              disabled={isRunning}
              onChange={(e) => setConfig({ presetId: e.target.value })}
              className="w-full rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#050811] px-3.5 py-2.5 text-xs font-medium text-[#F1F5F9] outline-none transition focus:border-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <option value="current-editor">Current Editor Settings</option>
              {BUILTIN_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
              {customPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name} (Custom)
                </option>
              ))}
            </select>
          </div>

          {/* Auto Nightcore BPM Toggle */}
          <label
            htmlFor={autoBpmId}
            className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] px-3.5 py-3"
          >
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">
                Auto Nightcore BPM per track
              </div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                Detects each track&apos;s BPM and targets ~165 BPM (1.15×–1.35×)
              </div>
            </div>
            <input
              id={autoBpmId}
              type="checkbox"
              aria-label="Auto Nightcore BPM per track"
              checked={autoBpm}
              disabled={isRunning}
              onChange={(e) => setConfig({ autoBpm: e.target.checked })}
              className="h-4 w-4 accent-[#22D3EE]"
            />
          </label>
        </div>

        <div className="space-y-4">
          {/* Output Format */}
          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
              Format
            </span>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Batch export format">
              {(['mp3', 'wav', 'flac'] as const).map((option) => {
                const active = format === option;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={active}
                    disabled={isRunning}
                    onClick={() => setConfig({ format: option })}
                    className={`font-mono-tech rounded-xl border px-3 py-2 text-xs font-semibold uppercase transition ${
                      active
                        ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#22D3EE] shadow-[0_0_16px_rgba(37,99,235,0.2)]'
                        : 'border-[rgba(56,189,248,0.14)] bg-[#0B1222] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
                    } disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>
          </div>

          {/* MP3 Bitrate (when mp3) */}
          {format === 'mp3' ? (
            <div>
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                Bitrate
              </span>
              <div className="grid grid-cols-4 gap-2" role="group" aria-label="Batch MP3 bitrate">
                {BITRATE_OPTIONS.map((option) => {
                  const active = bitrateKbps === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={active}
                      disabled={isRunning}
                      onClick={() => setConfig({ bitrateKbps: option })}
                      className={`font-mono-tech rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                        active
                          ? 'border-[#22D3EE]/70 bg-[#06B6D4]/15 text-[#22D3EE]'
                          : 'border-[rgba(56,189,248,0.14)] bg-[#0B1222] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
                      } disabled:cursor-not-allowed disabled:opacity-45`}
                    >
                      {option} kbps
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] px-3.5 py-2 text-[11px] text-[#94A3B8]">
              Lossless <span className="font-mono-tech uppercase text-[#F1F5F9]">{format}</span>{' '}
              16-bit stereo encoding enabled.
            </div>
          )}

          {/* Sample Rate */}
          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
              Sample Rate
            </span>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Batch sample rate">
              {SAMPLE_RATE_OPTIONS.map((rate) => {
                const active = sampleRate === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    aria-pressed={active}
                    disabled={isRunning}
                    onClick={() => setConfig({ sampleRate: rate })}
                    className={`font-mono-tech rounded-lg border px-3 py-1.5 text-[11px] font-medium transition ${
                      active
                        ? 'border-[#22D3EE]/70 bg-[#06B6D4]/15 text-[#22D3EE]'
                        : 'border-[rgba(56,189,248,0.14)] bg-[#0B1222] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
                    } disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    {rate} Hz
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Queue List */}
      <section className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Queue
            </h3>
            <span className="font-mono-tech rounded-md border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-2 py-0.5 text-[11px] text-[#22D3EE]">
              {items.length}
            </span>
          </div>

          <button
            type="button"
            disabled={isRunning || items.length === 0}
            onClick={clearItems}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-3 py-1.5 text-[11px] font-medium text-[#94A3B8] transition hover:border-red-500/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Queue</span>
          </button>
        </div>

        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[rgba(56,189,248,0.14)] bg-[#111B30]/50 px-4 py-8 text-center">
            <p className="text-xs font-medium text-[#F1F5F9]">No files queued yet</p>
            <p className="mt-1 text-[11px] text-[#94A3B8]">
              Add one or more audio tracks above to start batch Nightcore conversion.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => {
              const badge = STATUS_BADGE_MAP[item.status];
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-4 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <FileAudio className="mt-0.5 h-4 w-4 shrink-0 text-[#22D3EE]" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[#F1F5F9]">
                        {item.sourceName}
                      </div>
                      <div className="font-mono-tech mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8]">
                        <span className="truncate">{item.outputFileName}</span>
                        {item.status === 'done' && (
                          <>
                            <span>·</span>
                            {item.detectedBpm !== null && (
                              <span className="text-[#F1F5F9]">{item.detectedBpm} BPM</span>
                            )}
                            <span className="text-[#22D3EE]">
                              {formatSpeed(item.appliedSpeed)}
                            </span>
                            {item.sizeBytes > 0 && <span>{formatBytes(item.sizeBytes)}</span>}
                          </>
                        )}
                      </div>
                      {item.status === 'error' && item.errorMessage && (
                        <p className="mt-1 text-[11px] text-red-300">{item.errorMessage}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                    >
                      {item.status === 'processing' && (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      )}
                      {item.status === 'done' && <CheckCircle2 className="h-3 w-3" />}
                      {item.status === 'error' && <XCircle className="h-3 w-3" />}
                      <span>{badge.label}</span>
                    </span>

                    {item.status === 'done' && (
                      <button
                        type="button"
                        aria-label={`Download ${item.sourceName}`}
                        onClick={() => void handleDownloadSingle(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#22D3EE]/40 bg-[#06B6D4]/15 px-2.5 py-1 text-[11px] font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/25"
                      >
                        <Download className="h-3 w-3" />
                        <span>Download</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isRunning}
                      aria-label={`Remove ${item.sourceName}`}
                      onClick={() => removeItem(item.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-[#94A3B8] transition hover:border-[rgba(56,189,248,0.18)] hover:bg-[#0B1222] hover:text-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Action Bar & Overall Progress */}
      <section className="space-y-3 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {isRunning ? (
              <button
                type="button"
                onClick={cancelBatch}
                className="inline-flex items-center gap-2 rounded-xl border border-red-500/45 bg-red-950/35 px-4 py-2.5 text-xs font-semibold text-red-200 transition hover:bg-red-900/40"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Cancel</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={items.length === 0}
                onClick={() => void startBatch()}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-5 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Start Batch</span>
              </button>
            )}

            <span className="font-mono-tech text-xs text-[#94A3B8]">
              {doneCount} / {items.length} done
            </span>
          </div>

          <button
            type="button"
            disabled={doneCount === 0 || isZipping}
            onClick={() => void handleDownloadZip()}
            className="inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/40 bg-[#111B30] px-4 py-2.5 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isZipping ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Archive className="h-3.5 w-3.5" />
            )}
            <span>Download All (.zip)</span>
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-[#94A3B8]">Overall Progress</span>
            <span className="font-mono-tech font-semibold text-[#22D3EE]">
              {progressPercent}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Overall batch progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            className="h-2 w-full overflow-hidden rounded-full bg-[#111B30]"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#22D3EE] transition-all duration-150"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
