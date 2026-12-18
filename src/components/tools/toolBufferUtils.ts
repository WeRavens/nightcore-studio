import { sanitizeBaseTrackName } from '../../export/audioExporter';

/** Extract all PCM channel arrays from an `AudioBuffer`. */
export function extractChannels(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }
  return channels;
}

/** Resolve a positive finite duration for an `AudioBuffer`, falling back to length / sampleRate. */
export function resolveSafeDuration(buffer: AudioBuffer): number {
  if (Number.isFinite(buffer.duration) && buffer.duration > 0) {
    return buffer.duration;
  }
  if (Number.isFinite(buffer.sampleRate) && buffer.sampleRate > 0 && buffer.length > 0) {
    return buffer.length / buffer.sampleRate;
  }
  return 0;
}

/** Derive a clean display/export base name from the active file name. */
export function getBaseTrackTitle(fileName: string | null): string {
  return sanitizeBaseTrackName(fileName);
}

/**
 * Construct a stereo Web Audio `AudioBuffer` from `[left, right]` Float32 PCM arrays
 * without leaking a long-lived AudioContext.
 */
export function createStereoAudioBuffer(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
): AudioBuffer {
  const safeRate =
    Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : 44100;
  const length = Math.max(channels[0].length, channels[1].length);
  if (length <= 0) {
    throw new Error('Cannot create an empty audio buffer.');
  }

  let buffer: AudioBuffer | null = null;
  if (typeof globalThis.AudioBuffer === 'function') {
    try {
      buffer = new globalThis.AudioBuffer({
        numberOfChannels: 2,
        length,
        sampleRate: safeRate,
      });
    } catch {
      buffer = null;
    }
  }

  if (!buffer) {
    const OfflineCtx =
      globalThis.OfflineAudioContext ??
      (globalThis as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    if (!OfflineCtx) {
      throw new Error('Web Audio API AudioBuffer is not available in this browser.');
    }
    buffer = new OfflineCtx(2, length, safeRate).createBuffer(2, length, safeRate);
  }

  buffer.getChannelData(0).set(channels[0].subarray(0, length));
  buffer.getChannelData(1).set(channels[1].subarray(0, length));
  return buffer;
}

/** Create a short-lived local `AudioContext` for bypassing Editor DSP during tool preview. */
export function createLocalAudioContext(): AudioContext {
  const AudioCtx =
    globalThis.AudioContext ??
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API playback is not available in this browser.');
  }
  return new AudioCtx();
}
