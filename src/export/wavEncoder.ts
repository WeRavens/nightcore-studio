export interface StereoChannels {
  left: Float32Array;
  right: Float32Array;
  numFrames: number;
}

/** Normalize mono or multi-channel PCM arrays into a stereo pair (duplicating ch 0 for mono). */
export function resolveStereoChannels(channels: Float32Array[]): StereoChannels {
  if (channels.length === 0) {
    const empty = new Float32Array(0);
    return { left: empty, right: empty, numFrames: 0 };
  }

  if (channels.length === 1) {
    const mono = channels[0];
    return { left: mono, right: mono, numFrames: mono.length };
  }

  const left = channels[0];
  const right = channels[1];
  return {
    left,
    right,
    numFrames: Math.max(left.length, right.length),
  };
}

/** Convert a normalized `[-1, 1]` float sample to signed 16-bit PCM. */
export function floatSampleToInt16(sample: number): number {
  if (!Number.isFinite(sample)) {
    return 0;
  }
  const clamped = Math.max(-1, Math.min(1, sample));
  const scaled = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  return Math.max(-32768, Math.min(32767, scaled));
}

/** Convert a float PCM channel array into a signed 16-bit `Int16Array`. */
export function float32ToInt16(samples: Float32Array, targetLength = samples.length): Int16Array {
  const pcm = new Int16Array(targetLength);
  const copyLength = Math.min(samples.length, targetLength);
  for (let i = 0; i < copyLength; i++) {
    pcm[i] = floatSampleToInt16(samples[i]);
  }
  return pcm;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/**
 * Encode PCM float channels as a stereo 16-bit PCM RIFF/WAVE `Blob`.
 * Mono input is duplicated across left and right channels.
 */
export function encodeWav16Bit(channels: Float32Array[], sampleRate: number): Blob {
  const safeSampleRate =
    Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : 44100;
  const { left, right, numFrames } = resolveStereoChannels(channels);

  const numChannels = 2;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, safeSampleRate, true);
  view.setUint32(28, safeSampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    view.setInt16(offset, floatSampleToInt16(left[i] ?? 0), true);
    view.setInt16(offset + 2, floatSampleToInt16(right[i] ?? 0), true);
    offset += 4;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
