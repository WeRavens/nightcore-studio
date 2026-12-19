import { zipSync } from 'fflate';
import { detectBpmFromPcm } from '../audio/bpmDetector';
import { clampPitch, recommendNightcoreSpeed, speedToPitch } from '../audio/math';
import { renderTransformedAudio } from '../audio/offlineRenderer';
import type {
  AudioExportFormat,
  EditorParams,
  Mp3BitrateOption,
  SampleRateOption,
} from '../types/studio';
import { sanitizeBaseTrackName } from './audioExporter';
import { encodeFlacPcm } from './flacEncoder';
import { encodeMp3Pcm } from './mp3Encoder';
import { encodeWav16Bit } from './wavEncoder';

export type BatchItemStatus = 'pending' | 'processing' | 'done' | 'error' | 'cancelled';

export interface BatchQueueItemInput {
  id: string;
  file: File | Blob;
  name: string;
}

export interface BatchItemResult {
  id: string;
  sourceName: string;
  outputFileName: string;
  status: BatchItemStatus;
  detectedBpm: number | null;
  appliedSpeed: number;
  blob: Blob | null;
  format: AudioExportFormat;
  sizeBytes: number;
  errorMessage?: string;
}

export interface BatchProcessOptions {
  items: BatchQueueItemInput[];
  params: EditorParams;
  autoBpm: boolean;
  format: AudioExportFormat;
  sampleRate: SampleRateOption;
  bitrateKbps: Mp3BitrateOption;
  signal?: AbortSignal;
  decodeAudio?: (blob: Blob) => Promise<AudioBuffer>;
  onItemUpdate?: (item: BatchItemResult) => void;
  onOverallProgress?: (progress: number) => void;
}

async function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read audio file.'));
      reader.readAsArrayBuffer(blob);
    });
  }
  return new Response(blob).arrayBuffer();
}

function createAudioContext(): AudioContext {
  const AudioCtx =
    globalThis.AudioContext ??
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API AudioContext is not available in this environment.');
  }
  return new AudioCtx();
}

function mixBufferToMono(buffer: AudioBuffer): Float32Array {
  const { numberOfChannels, length } = buffer;
  if (numberOfChannels <= 0 || length <= 0) {
    return new Float32Array(0);
  }
  if (numberOfChannels === 1) {
    return buffer.getChannelData(0);
  }

  const mono = new Float32Array(length);
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += channelData[i];
    }
  }
  const scale = 1 / numberOfChannels;
  for (let i = 0; i < length; i++) {
    mono[i] *= scale;
  }
  return mono;
}

function extractChannels(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }
  return channels;
}

function buildOutputFileName(sourceName: string, format: AudioExportFormat): string {
  return `${sanitizeBaseTrackName(sourceName)} [Nightcore].${format}`;
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  if (typeof err === 'string' && err.trim()) {
    return err;
  }
  return 'Failed to process audio file.';
}

async function encodeRenderedBuffer(
  renderedBuffer: AudioBuffer,
  format: AudioExportFormat,
  bitrateKbps: Mp3BitrateOption,
  onEncodeProgress?: (progress: number) => void,
): Promise<Blob> {
  const channels = extractChannels(renderedBuffer);
  if (format === 'wav') {
    const blob = encodeWav16Bit(channels, renderedBuffer.sampleRate);
    onEncodeProgress?.(1);
    return blob;
  }
  if (format === 'flac') {
    return encodeFlacPcm(channels, renderedBuffer.sampleRate, onEncodeProgress);
  }
  return encodeMp3Pcm(channels, renderedBuffer.sampleRate, bitrateKbps, onEncodeProgress);
}

/**
 * Process a batch of audio files strictly sequentially so browser memory stays bounded.
 * Supports per-track auto-BPM Nightcore speed matching, error isolation, and abort cancellation.
 */
export async function processBatchQueue(
  options: BatchProcessOptions,
): Promise<BatchItemResult[]> {
  const {
    items,
    params,
    autoBpm,
    format,
    sampleRate,
    bitrateKbps,
    signal,
    decodeAudio,
    onItemUpdate,
    onOverallProgress,
  } = options;

  if (items.length === 0) {
    return [];
  }

  const contextHolder: { current: AudioContext | null } = { current: null };
  const decode =
    decodeAudio ??
    (async (blob: Blob): Promise<AudioBuffer> => {
      if (!contextHolder.current) {
        contextHolder.current = createAudioContext();
      }
      const arrayBuffer = await readBlobAsArrayBuffer(blob);
      return contextHolder.current.decodeAudioData(arrayBuffer);
    });

  const results: BatchItemResult[] = [];
  let maxOverallProgress = 0;
  const emitOverallProgress = (value: number): void => {
    if (signal?.aborted) {
      return;
    }
    const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
    if (clamped <= maxOverallProgress) {
      return;
    }
    maxOverallProgress = clamped;
    onOverallProgress?.(clamped);
  };
  const markRemainingCancelled = (startIndex: number): void => {
    for (let rem = startIndex; rem < items.length; rem++) {
      const remainingItem = items[rem];
      const cancelledResult: BatchItemResult = {
        id: remainingItem.id,
        sourceName: remainingItem.name,
        outputFileName: buildOutputFileName(remainingItem.name, format),
        status: 'cancelled',
        detectedBpm: null,
        appliedSpeed: params.speed,
        blob: null,
        format,
        sizeBytes: 0,
      };
      results.push(cancelledResult);
      onItemUpdate?.(cancelledResult);
    }
  };

  try {
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      const outputFileName = buildOutputFileName(item.name, format);

      if (signal?.aborted) {
        markRemainingCancelled(index);
        break;
      }

      const processingResult: BatchItemResult = {
        id: item.id,
        sourceName: item.name,
        outputFileName,
        status: 'processing',
        detectedBpm: null,
        appliedSpeed: params.speed,
        blob: null,
        format,
        sizeBytes: 0,
      };
      onItemUpdate?.(processingResult);

      let detectedBpm: number | null = null;
      let appliedSpeed = params.speed;

      try {
        const buffer = await decode(item.file);
        if (signal?.aborted) {
          markRemainingCancelled(index);
          break;
        }
        emitOverallProgress((index + 0.1) / items.length);
        let itemParams: EditorParams = {
          ...params,
          eqBands: [...params.eqBands],
        };

        if (autoBpm) {
          const mono = mixBufferToMono(buffer);
          detectedBpm = detectBpmFromPcm(mono, buffer.sampleRate);
          if (signal?.aborted) {
            markRemainingCancelled(index);
            break;
          }
          const speed = recommendNightcoreSpeed(detectedBpm);
          appliedSpeed = speed;
          itemParams = {
            ...itemParams,
            linked: true,
            speed,
            pitchSemitones: clampPitch(speedToPitch(speed)),
          };
        }

        const renderedBuffer = await renderTransformedAudio(buffer, itemParams, sampleRate);
        if (signal?.aborted) {
          markRemainingCancelled(index);
          break;
        }
        emitOverallProgress((index + 0.25) / items.length);
        const blob = await encodeRenderedBuffer(renderedBuffer, format, bitrateKbps, (p) => {
          const clampedEncode = Math.min(1, Math.max(0, Number.isFinite(p) ? p : 0));
          emitOverallProgress((index + 0.25 + 0.75 * clampedEncode) / items.length);
        });
        if (signal?.aborted) {
          markRemainingCancelled(index);
          break;
        }

        const doneResult: BatchItemResult = {
          id: item.id,
          sourceName: item.name,
          outputFileName,
          status: 'done',
          detectedBpm,
          appliedSpeed,
          blob,
          format,
          sizeBytes: blob.size,
        };
        results.push(doneResult);
        onItemUpdate?.(doneResult);
      } catch (err) {
        const errorResult: BatchItemResult = {
          id: item.id,
          sourceName: item.name,
          outputFileName,
          status: 'error',
          detectedBpm,
          appliedSpeed,
          blob: null,
          format,
          sizeBytes: 0,
          errorMessage: formatErrorMessage(err),
        };
        results.push(errorResult);
        onItemUpdate?.(errorResult);
      }

      emitOverallProgress((index + 1) / items.length);
    }
  } finally {
    const ctx = contextHolder.current;
    if (ctx && typeof ctx.close === 'function') {
      await ctx.close().catch(() => {});
    }
  }

  return results;
}

/**
 * Deduplicate a filename case-insensitively against `usedNames` (stored lowercased),
 * appending ` (2)`, ` (3)`, ... before the extension when collisions occur.
 */
export function deduplicateBatchFileName(fileName: string, usedNames: Set<string>): string {
  const lowerOriginal = fileName.toLowerCase();
  if (!usedNames.has(lowerOriginal)) {
    usedNames.add(lowerOriginal);
    return fileName;
  }

  const lastDot = fileName.lastIndexOf('.');
  const base = lastDot > 0 ? fileName.slice(0, lastDot) : fileName;
  const ext = lastDot > 0 ? fileName.slice(lastDot) : '';

  let counter = 2;
  while (counter < Number.MAX_SAFE_INTEGER) {
    const candidate = `${base} (${counter})${ext}`;
    const lowerCandidate = candidate.toLowerCase();
    if (!usedNames.has(lowerCandidate)) {
      usedNames.add(lowerCandidate);
      return candidate;
    }
    counter++;
  }

  throw new Error(`Could not generate a unique filename for "${fileName}".`);
}

/**
 * Bundle completed batch audio Blobs into an uncompressed (`level: 0`) ZIP Blob
 * via `fflate`, deduplicating colliding output filenames case-insensitively.
 */
export async function buildBatchZipBlob(
  completedItems: ReadonlyArray<Pick<BatchItemResult, 'outputFileName' | 'blob' | 'status'>>,
): Promise<Blob> {
  const usedNames = new Set<string>();
  const filesMap: Record<string, Uint8Array> = {};

  for (const item of completedItems) {
    if (item.status !== 'done' || item.blob === null) {
      continue;
    }
    const uniqueName = deduplicateBatchFileName(item.outputFileName, usedNames);
    const buffer = await readBlobAsArrayBuffer(item.blob);
    filesMap[uniqueName] = new Uint8Array(buffer);
  }

  const zipBytes = zipSync(filesMap, { level: 0 });
  return new Blob(
    [new Uint8Array(zipBytes.buffer as ArrayBuffer, zipBytes.byteOffset, zipBytes.byteLength)],
    { type: 'application/zip' },
  );
}
