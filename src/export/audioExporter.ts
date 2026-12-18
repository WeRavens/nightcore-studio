import { renderTransformedAudio } from '../audio/offlineRenderer';
import {
  downloadBlob,
  saveBlobToDisk,
  writeBlobToFileHandle,
  type FileSaveMode,
  type FileSystemFileHandleLike,
} from '../storage/fileSaveAdapter';
import { StorageQuotaError } from '../storage/studioStorage';
import { useLibraryStore } from '../stores/libraryStore';
import type {
  AudioExportFormat,
  EditorParams,
  Mp3BitrateOption,
  SampleRateOption,
} from '../types/studio';
import { encodeMp3Pcm } from './mp3Encoder';
import { encodeWav16Bit } from './wavEncoder';

export type AudioExportStage = 'rendering' | 'encoding' | 'saving';

export interface AudioExportOptions {
  buffer: AudioBuffer;
  params: EditorParams;
  format: AudioExportFormat;
  sampleRate: SampleRateOption;
  bitrateKbps?: Mp3BitrateOption;
  fileName: string;
  saveToDisk?: boolean;
  saveMode?: FileSaveMode;
  fileHandle?: FileSystemFileHandleLike;
  saveToLibrary?: boolean;
  projectId?: string | null;
  libraryTitle?: string;
  onProgress?: (progress: number, stage?: AudioExportStage) => void;
}

export interface AudioExportResult {
  blob: Blob;
  sizeBytes: number;
  savedToLibrary: boolean;
  saveOutcome?: 'picker' | 'download' | 'cancelled';
  libraryWarning?: string;
}

const INVALID_FILENAME_CHARS_RE = /[<>:"/\\|?*\u0000-\u001f]/g;
const KNOWN_AUDIO_EXT_RE = /\.(mp3|wav|ogg|flac|m4a|aac|webm)$/i;

/** Strip common audio file extension and sanitize illegal filename characters. */
export function sanitizeBaseTrackName(rawName: string | null | undefined): string {
  const trimmed = (rawName ?? '').trim();
  if (!trimmed) {
    return 'Nightcore Track';
  }
  const withoutExt = trimmed.replace(KNOWN_AUDIO_EXT_RE, '');
  const sanitized = withoutExt.replace(INVALID_FILENAME_CHARS_RE, '_').trim();
  return sanitized || 'Nightcore Track';
}

/** Build the default editable Nightcore export filename (`<Name> [Nightcore].<ext>`). */
export function buildDefaultExportFilename(
  trackName: string | null | undefined,
  format: AudioExportFormat,
): string {
  return `${sanitizeBaseTrackName(trackName)} [Nightcore].${format}`;
}

/** Ensure an export filename ends with the selected `.mp3` or `.wav` extension. */
export function ensureExportExtension(fileName: string, format: AudioExportFormat): string {
  const trimmed = fileName.trim().replace(INVALID_FILENAME_CHARS_RE, '_');
  if (!trimmed) {
    return `Nightcore Track [Nightcore].${format}`;
  }
  const stripped = trimmed.replace(/\.(mp3|wav)$/i, '');
  return `${stripped || 'Nightcore Track'}.${format}`;
}

/**
 * Render transformed Nightcore audio offline, encode to 16-bit WAV or MP3,
 * trigger browser save/download, and optionally persist the export to My Library.
 */
export async function exportAudioProject(
  options: AudioExportOptions,
): Promise<AudioExportResult> {
  const {
    buffer,
    params,
    format,
    sampleRate,
    bitrateKbps = 192,
    fileName,
    saveToDisk = true,
    saveMode = 'download',
    fileHandle,
    saveToLibrary = true,
    projectId = null,
    libraryTitle,
    onProgress,
  } = options;

  onProgress?.(0.05, 'rendering');
  const renderedBuffer = await renderTransformedAudio(buffer, params, sampleRate);
  onProgress?.(0.25, 'encoding');

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < renderedBuffer.numberOfChannels; ch++) {
    channels.push(renderedBuffer.getChannelData(ch));
  }

  let blob: Blob;
  if (format === 'wav') {
    blob = encodeWav16Bit(channels, renderedBuffer.sampleRate);
    onProgress?.(0.85, 'saving');
  } else {
    blob = await encodeMp3Pcm(channels, renderedBuffer.sampleRate, bitrateKbps, (encodeRatio) => {
      onProgress?.(0.25 + encodeRatio * 0.6, 'encoding');
    });
    onProgress?.(0.85, 'saving');
  }

  const resolvedFileName = ensureExportExtension(fileName, format);
  const mimeType = format === 'wav' ? 'audio/wav' : 'audio/mpeg';

  let savedToLibrary = false;
  let libraryWarning: string | undefined;

  if (saveToLibrary) {
    const resolvedTitle =
      libraryTitle?.trim() || resolvedFileName.replace(/\.(mp3|wav)$/i, '');
    try {
      await useLibraryStore.getState().saveLibraryItem({
        projectId,
        title: resolvedTitle,
        type: 'audio',
        format,
        blob,
        sizeBytes: blob.size,
        duration: renderedBuffer.duration,
        sampleRate,
        bitrate: format === 'mp3' ? bitrateKbps : undefined,
      });
      savedToLibrary = true;
    } catch (err) {
      if (
        err instanceof StorageQuotaError ||
        (err instanceof Error && err.name === 'StorageQuotaError')
      ) {
        savedToLibrary = false;
        libraryWarning = err.message;
      } else {
        throw err;
      }
    }
  }

  let saveOutcome: 'picker' | 'download' | 'cancelled' | undefined;
  if (saveToDisk) {
    if (fileHandle) {
      await writeBlobToFileHandle(fileHandle, blob);
      saveOutcome = 'picker';
    } else if (saveMode === 'picker') {
      saveOutcome = await saveBlobToDisk(blob, resolvedFileName, mimeType, {
        saveMode: 'picker',
      });
    } else {
      downloadBlob(blob, resolvedFileName, mimeType);
      saveOutcome = 'download';
    }
  }

  onProgress?.(1, 'saving');
  return {
    blob,
    sizeBytes: blob.size,
    savedToLibrary,
    saveOutcome,
    libraryWarning,
  };
}
