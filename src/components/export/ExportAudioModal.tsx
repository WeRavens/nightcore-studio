import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  FileAudio,
  FolderOutput,
  Loader2,
  X,
} from 'lucide-react';
import { computeTransformedDuration, formatTimecode } from '../../audio/math';
import {
  buildDefaultExportFilename,
  ensureExportExtension,
  exportAudioProject,
  sanitizeBaseTrackName,
  type AudioExportStage,
} from '../../export/audioExporter';
import {
  isPickerUnsupportedError,
  isSaveFilePickerSupported,
  pickSaveFileHandle,
  type FileSaveMode,
  type FileSystemFileHandleLike,
} from '../../storage/fileSaveAdapter';
import { useAudioStore } from '../../stores/audioStore';
import { useEditorStore } from '../../stores/editorStore';
import { useUiStore } from '../../stores/uiStore';
import type {
  AudioExportFormat,
  Mp3BitrateOption,
  SampleRateOption,
} from '../../types/studio';

export interface ExportAudioModalProps {
  isOpen?: boolean;
  onClose?: () => void;
}

const BITRATE_OPTIONS: Mp3BitrateOption[] = [128, 192, 256, 320];
const SAMPLE_RATE_OPTIONS: SampleRateOption[] = [44100, 48000];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 KB';
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFormatMimeType(format: AudioExportFormat): string {
  if (format === 'wav') {
    return 'audio/wav';
  }
  if (format === 'flac') {
    return 'audio/flac';
  }
  return 'audio/mpeg';
}

function getStageLabel(
  stage: AudioExportStage | null,
  format: AudioExportFormat,
  bypassEditorDsp: boolean,
): string {
  switch (stage) {
    case 'rendering':
      return bypassEditorDsp ? 'Preparing audio buffer…' : 'Rendering Nightcore DSP chain…';
    case 'encoding':
      if (format === 'wav') {
        return 'Encoding 16-bit PCM WAV…';
      }
      if (format === 'flac') {
        return 'Encoding lossless FLAC in worker…';
      }
      return 'Encoding MP3 in worker…';
    case 'saving':
      return 'Saving exported file…';
    default:
      return 'Preparing export…';
  }
}

/**
 * Modal dialog for configuring and running offline Nightcore or direct Audio Tool export
 * (MP3/WAV/FLAC), triggering Save As / Download, and optionally saving into My Library.
 */
export function ExportAudioModal({
  isOpen: controlledOpen,
  onClose: controlledOnClose,
}: ExportAudioModalProps = {}) {
  const titleId = useId();
  const filenameInputId = useId();
  const libraryCheckboxId = useId();

  const storeIsOpen = useUiStore((state) => state.isExportModalOpen);
  const exportOverride = useUiStore((state) => state.exportOverride);
  const setExportModalOpen = useUiStore((state) => state.setExportModalOpen);
  const projectId = useUiStore((state) => state.projectId);
  const projectName = useUiStore((state) => state.projectName);
  const addToast = useUiStore((state) => state.addToast);

  const storeBuffer = useAudioStore((state) => state.buffer);
  const sourceFileName = useAudioStore((state) => state.fileName);
  const storeDuration = useAudioStore((state) => state.duration);
  const params = useEditorStore((state) => state.params);

  const buffer = exportOverride ? exportOverride.buffer : storeBuffer;
  const duration = exportOverride
    ? Number.isFinite(exportOverride.buffer.duration) && exportOverride.buffer.duration > 0
      ? exportOverride.buffer.duration
      : exportOverride.buffer.length / (exportOverride.buffer.sampleRate || 44100)
    : storeDuration;
  const bypassEditorDsp = exportOverride?.bypassEditorDsp ?? false;

  const isOpen = controlledOpen ?? storeIsOpen;
  const closeModal = () => {
    if (controlledOnClose) {
      controlledOnClose();
    } else {
      setExportModalOpen(false);
    }
  };

  const baseTrackLabel = useMemo(() => {
    if (exportOverride) {
      return exportOverride.title.trim() || 'Audio Tool Output';
    }
    if (sourceFileName && sourceFileName.trim()) {
      return sourceFileName;
    }
    if (projectName && projectName.trim() && projectName !== 'Untitled Project') {
      return projectName;
    }
    return 'Nightcore Track';
  }, [exportOverride, sourceFileName, projectName]);

  const [format, setFormat] = useState<AudioExportFormat>('mp3');
  const [bitrateKbps, setBitrateKbps] = useState<Mp3BitrateOption>(192);
  const [sampleRate, setSampleRate] = useState<SampleRateOption>(44100);
  const [fileName, setFileName] = useState<string>(() =>
    bypassEditorDsp
      ? `${sanitizeBaseTrackName(baseTrackLabel)}.mp3`
      : buildDefaultExportFilename(baseTrackLabel, 'mp3'),
  );
  const [saveToLibrary, setSaveToLibrary] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [stage, setStage] = useState<AudioExportStage | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setFileName(
      bypassEditorDsp
        ? `${sanitizeBaseTrackName(baseTrackLabel)}.${format}`
        : buildDefaultExportFilename(baseTrackLabel, format),
    );
    setErrorMessage(null);
    setProgress(0);
    setStage(null);
    // Reset filename only when opening the modal or changing source track/override, not on format toggle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, baseTrackLabel, bypassEditorDsp]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isExporting) {
        event.preventDefault();
        if (controlledOnClose) {
          controlledOnClose();
        } else {
          setExportModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isExporting, controlledOnClose, setExportModalOpen]);

  if (!isOpen) {
    return null;
  }

  const transformedSeconds = bypassEditorDsp
    ? duration
    : computeTransformedDuration(duration, params.speed);
  const tailSeconds = !bypassEditorDsp && params.reverbMix > 0 ? params.reverbDecay : 0;
  const totalEstimatedSeconds = transformedSeconds + tailSeconds;
  const wavEstimatedBytes = 44 + Math.ceil(totalEstimatedSeconds * sampleRate) * 4;
  const estimatedBytes =
    format === 'wav'
      ? wavEstimatedBytes
      : format === 'flac'
        ? Math.ceil(wavEstimatedBytes * 0.55)
        : Math.ceil(((bitrateKbps * 1000) / 8) * totalEstimatedSeconds);

  const supportsSavePicker = isSaveFilePickerSupported();

  const handleFormatChange = (nextFormat: AudioExportFormat) => {
    setFormat(nextFormat);
    setFileName((prev) => ensureExportExtension(prev, nextFormat));
    setErrorMessage(null);
  };

  const runExport = async (
    saveMode: FileSaveMode,
    fileHandle?: FileSystemFileHandleLike,
  ) => {
    if (isExporting) {
      return;
    }
    if (!buffer) {
      setErrorMessage('Load an audio track before exporting.');
      return;
    }

    setIsExporting(true);
    setProgress(0);
    setStage('rendering');
    setErrorMessage(null);

    try {
      const result = await exportAudioProject({
        buffer,
        params,
        format,
        sampleRate,
        bitrateKbps,
        fileName,
        saveToDisk: true,
        saveMode,
        fileHandle,
        saveToLibrary,
        projectId,
        bypassEditorDsp,
        onProgress: (p, currentStage) => {
          setProgress(p);
          if (currentStage) {
            setStage(currentStage);
          }
        },
      });

      if (result.saveOutcome === 'cancelled') {
        addToast(
          result.savedToLibrary
            ? 'Saved to My Library, but file save was cancelled.'
            : 'Audio export cancelled.',
          'info',
        );
        setIsExporting(false);
        setProgress(0);
        setStage(null);
        return;
      }

      if (result.libraryWarning) {
        addToast(
          `Downloaded ${format.toUpperCase()} (${formatBytes(result.sizeBytes)}), but My Library storage is full.`,
          'warning',
        );
      } else if (result.savedToLibrary) {
        addToast(
          `Exported ${format.toUpperCase()} (${formatBytes(result.sizeBytes)}) and saved to My Library.`,
          'success',
        );
      } else {
        addToast(
          `Exported ${format.toUpperCase()} (${formatBytes(result.sizeBytes)}).`,
          'success',
        );
      }

      setIsExporting(false);
      closeModal();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to export transformed audio.';
      setErrorMessage(message);
      setIsExporting(false);
      setStage(null);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await runExport('download');
  };

  const handleSaveAs = async () => {
    if (isExporting) {
      return;
    }
    if (!buffer) {
      setErrorMessage('Load an audio track before exporting.');
      return;
    }

    setErrorMessage(null);
    const resolvedFileName = ensureExportExtension(fileName, format);
    const mimeType = getFormatMimeType(format);

    let fileHandle: FileSystemFileHandleLike | null = null;
    try {
      // Acquire handle synchronously on click before async DSP rendering expires transient activation.
      fileHandle = await pickSaveFileHandle(resolvedFileName, mimeType);
    } catch (err) {
      if (isPickerUnsupportedError(err)) {
        await runExport('download');
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unable to open Save As dialog.';
      setErrorMessage(message);
      return;
    }

    if (!fileHandle) {
      addToast('Audio export cancelled.', 'info');
      return;
    }

    await runExport('picker', fileHandle);
  };

  const progressPercent = Math.round(Math.min(1, Math.max(0, progress)) * 100);

  return (
    <div
      className="safe-area-modal fixed inset-0 z-50 flex items-center justify-center bg-[#050811]/80 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isExporting) {
          closeModal();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg rounded-2xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] text-[#F1F5F9] shadow-[0_24px_64px_rgba(5,8,17,0.85)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[rgba(56,189,248,0.14)] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#22D3EE]/30 bg-[#2563EB]/15 text-[#22D3EE]">
              <FileAudio className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id={titleId} className="font-display text-base font-semibold tracking-tight">
                  Export Nightcore Audio
                </h2>
                {exportOverride && (
                  <span className="font-mono-tech rounded-md border border-[#22D3EE]/35 bg-[#06B6D4]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#22D3EE]">
                    Direct Tool Export
                  </span>
                )}
              </div>
              <p className="text-xs text-[#94A3B8]">
                {bypassEditorDsp
                  ? 'Direct audio output + local encoding'
                  : 'Offline Web Audio DSP render + local encoding'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeModal}
            disabled={isExporting}
            aria-label="Close export modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#94A3B8] transition hover:border-[rgba(56,189,248,0.14)] hover:bg-[#111B30] hover:text-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
          {/* Format Selector */}
          <div>
            <span className="mb-2 block text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
              Format
            </span>
            <div className="grid grid-cols-3 gap-2.5" role="group" aria-label="Audio format">
              {(['mp3', 'wav', 'flac'] as const).map((option) => {
                const active = format === option;
                return (
                  <button
                    key={option}
                    type="button"
                    disabled={isExporting}
                    aria-pressed={active}
                    onClick={() => handleFormatChange(option)}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.22)]'
                        : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
                    } disabled:cursor-not-allowed disabled:opacity-50`}
                  >
                    <div>
                      <div className="font-mono-tech text-sm font-semibold uppercase">
                        {option}
                      </div>
                      <div className="text-[11px] text-[#94A3B8]">
                        {option === 'mp3'
                          ? 'Compressed · Worker'
                          : option === 'wav'
                            ? '16-bit PCM Lossless'
                            : 'Lossless 16-bit'}
                      </div>
                    </div>
                    {active && <Check className="h-4 w-4 shrink-0 text-[#22D3EE]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bitrate (MP3) or Lossless info (WAV/FLAC) */}
          {format === 'mp3' ? (
            <div>
              <span className="mb-2 block text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                MP3 Bitrate
              </span>
              <div className="grid grid-cols-4 gap-2" role="group" aria-label="MP3 bitrate">
                {BITRATE_OPTIONS.map((option) => {
                  const active = bitrateKbps === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      disabled={isExporting}
                      aria-pressed={active}
                      onClick={() => setBitrateKbps(option)}
                      className={`font-mono-tech rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                        active
                          ? 'border-[#22D3EE]/70 bg-[#06B6D4]/15 text-[#22D3EE]'
                          : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
                      } disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      {option} kbps
                    </button>
                  );
                })}
              </div>
            </div>
          ) : format === 'flac' ? (
            <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30]/70 px-3.5 py-2.5 text-xs text-[#94A3B8]">
              Compressed stereo <span className="font-mono-tech text-[#F1F5F9]">16-bit FLAC</span>{' '}
              (RFC 9639) with embedded MD5 integrity check. Lossless quality at ~55% of WAV size.
            </div>
          ) : (
            <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30]/70 px-3.5 py-2.5 text-xs text-[#94A3B8]">
              Uncompressed stereo <span className="font-mono-tech text-[#F1F5F9]">16-bit PCM</span>{' '}
              RIFF/WAVE encoding. Larger file size with zero compression loss.
            </div>
          )}

          {/* Sample Rate */}
          <div>
            <span className="mb-2 block text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
              Sample Rate
            </span>
            <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Sample rate">
              {SAMPLE_RATE_OPTIONS.map((rate) => {
                const active = sampleRate === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    disabled={isExporting}
                    aria-pressed={active}
                    onClick={() => setSampleRate(rate)}
                    className={`font-mono-tech rounded-lg border px-3 py-2 text-xs font-medium transition ${
                      active
                        ? 'border-[#22D3EE]/70 bg-[#06B6D4]/15 text-[#22D3EE]'
                        : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
                    } disabled:cursor-not-allowed disabled:opacity-50`}
                  >
                    {rate} Hz ({rate === 44100 ? '44.1 kHz' : '48 kHz'})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filename */}
          <div>
            <label
              htmlFor={filenameInputId}
              className="mb-2 block text-xs font-medium uppercase tracking-wider text-[#94A3B8]"
            >
              Output Filename
            </label>
            <input
              id={filenameInputId}
              type="text"
              value={fileName}
              disabled={isExporting}
              onChange={(e) => setFileName(e.target.value)}
              placeholder={`Track [Nightcore].${format}`}
              className="w-full rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#050811] px-3.5 py-2.5 text-sm text-[#F1F5F9] placeholder-[#94A3B8]/50 outline-none transition focus:border-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          {/* Save to My Library */}
          <label
            htmlFor={libraryCheckboxId}
            className="flex cursor-pointer items-center justify-between rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-3.5 py-2.5 text-sm"
          >
            <div>
              <div className="font-medium text-[#F1F5F9]">Save to My Library</div>
              <div className="text-xs text-[#94A3B8]">
                Store a copy in IndexedDB for instant playback later
              </div>
            </div>
            <input
              id={libraryCheckboxId}
              type="checkbox"
              checked={saveToLibrary}
              disabled={isExporting}
              onChange={(e) => setSaveToLibrary(e.target.checked)}
              className="h-4 w-4 accent-[#22D3EE]"
            />
          </label>

          {/* Estimated Output Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#050811]/70 px-3.5 py-2.5 text-xs text-[#94A3B8]">
            <span>
              Duration:{' '}
              <span className="font-mono-tech text-[#F1F5F9]">
                {formatTimecode(totalEstimatedSeconds)}
              </span>
              {tailSeconds > 0 && (
                <span className="font-mono-tech text-[#22D3EE]">
                  {' '}
                  (+{tailSeconds.toFixed(1)}s tail)
                </span>
              )}
            </span>
            <span>
              Est. size:{' '}
              <span className="font-mono-tech text-[#F1F5F9]">
                {formatBytes(estimatedBytes)}
              </span>
            </span>
          </div>

          {/* Progress Bar */}
          {isExporting && (
            <div className="space-y-1.5" role="status" aria-live="polite">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#94A3B8]">
                  {getStageLabel(stage, format, bypassEditorDsp)}
                </span>
                <span className="font-mono-tech text-[#22D3EE]">{progressPercent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#111B30]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#22D3EE] transition-all duration-150"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={closeModal}
              disabled={isExporting}
              className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-4 py-2.5 text-sm font-medium text-[#94A3B8] transition hover:border-[#38BDF8]/40 hover:text-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Cancel
            </button>
            {supportsSavePicker && (
              <button
                type="button"
                onClick={handleSaveAs}
                disabled={isExporting || !buffer}
                className="inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/40 bg-[#111B30] px-4 py-2.5 text-sm font-medium text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <FolderOutput className="h-4 w-4" />
                <span>Save As...</span>
              </button>
            )}
            <button
              type="submit"
              disabled={isExporting || !buffer}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-5 py-2.5 text-sm font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
            >
              {isExporting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Exporting…</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>Export &amp; Download</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
