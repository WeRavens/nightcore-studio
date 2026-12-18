import { describe, it, expect } from 'vitest';
import { extractWaveformPeaks } from './waveformPeaks';

describe('extractWaveformPeaks', () => {
  it('returns Float32Array of exact barCount length with values in [0, 1]', () => {
    const left = new Float32Array(4000);
    const right = new Float32Array(4000);
    for (let i = 0; i < 4000; i++) {
      left[i] = Math.sin(i * 0.05) * 0.5;
      right[i] = i >= 2000 && i < 2040 ? -0.9 : 0.2;
    }

    const peaks = extractWaveformPeaks([left, right], 100);
    expect(peaks).toBeInstanceOf(Float32Array);
    expect(peaks.length).toBe(100);

    for (let i = 0; i < peaks.length; i++) {
      expect(peaks[i]).toBeGreaterThanOrEqual(0);
      expect(peaks[i]).toBeLessThanOrEqual(1);
    }

    expect(peaks[50]).toBeCloseTo(0.9, 4);
  });

  it('clamps out-of-range and NaN samples into [0, 1] and handles empty channels', () => {
    const dirty = new Float32Array([0.3, 1.8, -1.5, Number.NaN, 0.4]);
    const peaks = extractWaveformPeaks([dirty], 5);
    expect(peaks.length).toBe(5);
    expect(peaks[0]).toBeCloseTo(0.3, 5);
    expect(peaks[1]).toBe(1);
    expect(peaks[2]).toBe(1);
    expect(peaks[3]).toBe(0);
    expect(peaks[4]).toBeCloseTo(0.4, 5);

    const empty = extractWaveformPeaks([], 16);
    expect(empty.length).toBe(16);
    expect(Array.from(empty).every((v) => v === 0)).toBe(true);
  });
});
