import type { Mp3BitrateOption } from '../types/studio';
import {
  encodeMp3ToArrayBuffer,
  type Mp3WorkerRequest,
  type Mp3WorkerResponse,
} from './mp3Worker';
import { resolveStereoChannels } from './wavEncoder';

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function encodeMp3SyncBlob(
  channels: Float32Array[],
  sampleRate: number,
  bitrateKbps: Mp3BitrateOption,
  onProgress?: (p: number) => void,
): Blob {
  const buffer = encodeMp3ToArrayBuffer(channels, sampleRate, bitrateKbps, onProgress);
  return new Blob([buffer], { type: 'audio/mpeg' });
}

/**
 * Encode float PCM audio channels into an `audio/mpeg` MP3 `Blob`.
 * Offloads encoding to `mp3Worker.ts` when Web Workers are available,
 * falling back to synchronous `@breezystack/lamejs` encoding in test/non-Worker runtimes.
 */
export async function encodeMp3Pcm(
  channels: Float32Array[],
  sampleRate: number,
  bitrateKbps: Mp3BitrateOption,
  onProgress?: (p: number) => void,
): Promise<Blob> {
  onProgress?.(0);

  const { left, right, numFrames } = resolveStereoChannels(channels);
  if (numFrames === 0) {
    onProgress?.(1);
    return new Blob([], { type: 'audio/mpeg' });
  }

  if (typeof Worker === 'undefined') {
    return encodeMp3SyncBlob(channels, sampleRate, bitrateKbps, onProgress);
  }

  return new Promise<Blob>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./mp3Worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve(encodeMp3SyncBlob(channels, sampleRate, bitrateKbps, onProgress));
      return;
    }

    let settled = false;
    const cleanup = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<Mp3WorkerResponse>) => {
      if (settled) {
        return;
      }
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress?.(clampProgress(msg.progress));
        return;
      }
      if (msg.type === 'done') {
        settled = true;
        cleanup();
        onProgress?.(1);
        resolve(new Blob([msg.buffer], { type: 'audio/mpeg' }));
        return;
      }
      if (msg.type === 'error') {
        settled = true;
        cleanup();
        reject(new Error(msg.message || 'MP3 worker encoding error.'));
      }
    };

    worker.onerror = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      try {
        resolve(encodeMp3SyncBlob(channels, sampleRate, bitrateKbps, onProgress));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('MP3 encoding failed.'));
      }
    };

    const leftCopy = new Float32Array(left);
    const rightCopy = left === right ? null : new Float32Array(right);
    const payload: Mp3WorkerRequest = {
      left: leftCopy,
      right: rightCopy,
      sampleRate,
      bitrateKbps,
    };
    const transferables: Transferable[] = rightCopy
      ? [leftCopy.buffer, rightCopy.buffer]
      : [leftCopy.buffer];

    worker.postMessage(payload, transferables);
  });
}
