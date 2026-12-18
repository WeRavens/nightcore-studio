import { Mp3Encoder } from '@breezystack/lamejs';
import type { Mp3BitrateOption } from '../types/studio';
import { float32ToInt16, resolveStereoChannels } from './wavEncoder';

const MP3_FRAME_SAMPLES = 1152;
const VALID_MP3_BITRATES = new Set<Mp3BitrateOption>([128, 192, 256, 320]);

export interface Mp3WorkerRequest {
  left: Float32Array;
  right: Float32Array | null;
  sampleRate: number;
  bitrateKbps: Mp3BitrateOption;
}

export type Mp3WorkerResponse =
  | { type: 'progress'; progress: number }
  | { type: 'done'; buffer: ArrayBuffer }
  | { type: 'error'; message: string };

interface WorkerScope {
  onmessage: ((event: MessageEvent<Mp3WorkerRequest>) => void) | null;
  postMessage: (message: Mp3WorkerResponse, transfer?: Transferable[]) => void;
}

function concatenateChunks(chunks: Uint8Array[], totalBytes: number): ArrayBuffer {
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    const view = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    merged.set(view, offset);
    offset += view.byteLength;
  }
  return merged.buffer;
}

/**
 * Synchronously encode float PCM channels to an MP3 `ArrayBuffer` using `@breezystack/lamejs`.
 * Shared by both the Web Worker runtime and non-Worker unit-test fallback.
 */
export function encodeMp3ToArrayBuffer(
  channels: Float32Array[],
  sampleRate: number,
  bitrateKbps: Mp3BitrateOption,
  onProgress?: (progress: number) => void,
): ArrayBuffer {
  const safeSampleRate =
    Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : 44100;
  const safeBitrate: Mp3BitrateOption = VALID_MP3_BITRATES.has(bitrateKbps) ? bitrateKbps : 192;
  const { left, right, numFrames } = resolveStereoChannels(channels);

  if (numFrames === 0) {
    onProgress?.(1);
    return new ArrayBuffer(0);
  }

  const leftPcm = float32ToInt16(left, numFrames);
  const rightPcm = left === right ? leftPcm : float32ToInt16(right, numFrames);

  const encoder = new Mp3Encoder(2, safeSampleRate, safeBitrate);
  const encodedChunks: Uint8Array[] = [];
  let totalBytes = 0;
  let lastPercent = -1;

  for (let i = 0; i < numFrames; i += MP3_FRAME_SAMPLES) {
    const end = Math.min(i + MP3_FRAME_SAMPLES, numFrames);
    const mp3Buf = encoder.encodeBuffer(leftPcm.subarray(i, end), rightPcm.subarray(i, end));
    if (mp3Buf.length > 0) {
      encodedChunks.push(mp3Buf);
      totalBytes += mp3Buf.length;
    }

    if (onProgress) {
      const ratio = Math.min(0.99, end / numFrames);
      const percent = Math.floor(ratio * 100);
      if (percent > lastPercent) {
        lastPercent = percent;
        onProgress(ratio);
      }
    }
  }

  const flushBuf = encoder.flush();
  if (flushBuf.length > 0) {
    encodedChunks.push(flushBuf);
    totalBytes += flushBuf.length;
  }

  const result = concatenateChunks(encodedChunks, totalBytes);
  onProgress?.(1);
  return result;
}

if (
  typeof window === 'undefined' &&
  typeof self !== 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function'
) {
  const workerSelf = self as unknown as WorkerScope;
  workerSelf.onmessage = (event: MessageEvent<Mp3WorkerRequest>) => {
    try {
      const { left, right, sampleRate, bitrateKbps } = event.data;
      const channels = right ? [left, right] : [left];
      const buffer = encodeMp3ToArrayBuffer(channels, sampleRate, bitrateKbps, (progress) => {
        if (progress < 1) {
          workerSelf.postMessage({ type: 'progress', progress });
        }
      });
      workerSelf.postMessage({ type: 'done', buffer }, [buffer]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'MP3 encoding failed in worker.';
      workerSelf.postMessage({ type: 'error', message });
    }
  };
}
