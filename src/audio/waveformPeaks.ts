/**
 * Downsample multi-channel PCM audio into normalized `[0, 1]` max-abs peak bars
 * for waveform timeline rendering.
 */
export function extractWaveformPeaks(channels: Float32Array[], barCount: number): Float32Array {
  if (!Number.isFinite(barCount) || barCount <= 0) {
    return new Float32Array(0);
  }

  const safeBarCount = Math.floor(barCount);
  const peaks = new Float32Array(safeBarCount);
  if (!channels || channels.length === 0) {
    return peaks;
  }

  let maxLength = 0;
  for (let ch = 0; ch < channels.length; ch++) {
    if (channels[ch] && channels[ch].length > maxLength) {
      maxLength = channels[ch].length;
    }
  }

  if (maxLength === 0) {
    return peaks;
  }

  for (let bar = 0; bar < safeBarCount; bar++) {
    const start = Math.floor((bar * maxLength) / safeBarCount);
    const rawEnd = Math.floor(((bar + 1) * maxLength) / safeBarCount);
    const end = Math.min(maxLength, Math.max(start + 1, rawEnd));

    let peak = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      if (!data || start >= data.length) {
        continue;
      }
      const channelEnd = Math.min(end, data.length);
      for (let i = start; i < channelEnd; i++) {
        const sample = data[i];
        if (!Number.isFinite(sample)) {
          continue;
        }
        const abs = sample < 0 ? -sample : sample;
        if (abs > peak) {
          peak = abs;
        }
      }
    }

    peaks[bar] = peak > 1 ? 1 : peak;
  }

  return peaks;
}
