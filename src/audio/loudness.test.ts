import { describe, it, expect } from 'vitest';
import { measureLoudness, normalizeAudioLoudness } from './loudness';

function createStereoSine(
  sampleRate: number,
  durationSec: number,
  freqHz: number,
  amplitude: number,
): [Float32Array, Float32Array] {
  const length = Math.round(sampleRate * durationSec);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const sample = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amplitude;
    left[i] = sample;
    right[i] = sample;
  }
  return [left, right];
}

describe('loudness (ITU-R BS.1770-4)', () => {
  it('returns integratedLufs: null and appliedGainDb: 0 for silent audio', () => {
    const sampleRate = 48000;
    const silence = [new Float32Array(sampleRate), new Float32Array(sampleRate)];

    const measured = measureLoudness(silence, sampleRate);
    expect(measured.integratedLufs).toBeNull();
    expect(measured.samplePeakDbfs).toBe(-Infinity);
    expect(measured.rmsDbfs).toBe(-Infinity);

    const normalized = normalizeAudioLoudness(silence, sampleRate, { targetLufs: -14 });
    expect(normalized.appliedGainDb).toBe(0);
    expect(normalized.beforeLufs).toBeNull();
    expect(normalized.afterPeakDbfs).toBe(-Infinity);
    expect(normalized.channels[0].length).toBe(sampleRate);
    expect(normalized.channels[1].length).toBe(sampleRate);
  });

  it.each([48000, 44100])(
    'measures 1 kHz stereo sine at -20 dBFS near -20 LUFS (±1.0 LU) at %i Hz',
    (sampleRate) => {
      const amp = Math.pow(10, -20 / 20);
      const stereo = createStereoSine(sampleRate, 2.0, 1000, amp);

      const measured = measureLoudness(stereo, sampleRate);
      expect(measured.integratedLufs).not.toBeNull();
      expect(Math.abs((measured.integratedLufs as number) - -20)).toBeLessThanOrEqual(1.0);
      expect(measured.samplePeakDbfs).toBeCloseTo(-20, 1);
      // Stereo sine RMS is peak - 3.01 dB per channel
      expect(measured.rmsDbfs).toBeCloseTo(-23.01, 1);
    },
  );

  it('normalizes -24 LUFS signal to -11 LUFS and limits high-crest-factor transients below -1.0 dBFS', () => {
    const sampleRate = 48000;
    // Base -24 dBFS 1 kHz stereo sine (~-24 LUFS) with sparse loud transient spikes
    const amp = Math.pow(10, -24 / 20);
    const [left, right] = createStereoSine(sampleRate, 2.0, 1000, amp);
    // High-crest spikes that would clip far above 0 dBFS after +13 dB linear gain
    for (let i = 12000; i < left.length; i += 24000) {
      left[i] = 0.9;
      right[i] = -0.9;
    }

    const before = measureLoudness([left, right], sampleRate);
    expect(before.integratedLufs).not.toBeNull();
    expect(Math.abs((before.integratedLufs as number) - -24)).toBeLessThanOrEqual(1.0);

    const result = normalizeAudioLoudness([left, right], sampleRate, {
      targetLufs: -11,
      ceilingDbfs: -1.0,
    });

    expect(result.beforeLufs).toBeCloseTo(before.integratedLufs as number, 4);
    expect(result.appliedGainDb).toBeGreaterThan(11);
    expect(result.appliedGainDb).toBeLessThanOrEqual(24);
    expect(result.afterPeakDbfs).toBeLessThanOrEqual(-1.0);

    let maxAbs = 0;
    for (let i = 0; i < result.channels[0].length; i++) {
      const aL = Math.abs(result.channels[0][i]);
      const aR = Math.abs(result.channels[1][i]);
      if (aL > maxAbs) maxAbs = aL;
      if (aR > maxAbs) maxAbs = aR;
    }
    expect(20 * Math.log10(maxAbs)).toBeLessThanOrEqual(-1.0);

    const after = measureLoudness(result.channels, sampleRate);
    expect(after.integratedLufs).not.toBeNull();
    expect(after.integratedLufs as number).toBeGreaterThan(before.integratedLufs as number);
    expect(Math.abs((after.integratedLufs as number) - -11)).toBeLessThanOrEqual(1.0);
  });

  it('clamps applied gain to +24 dB on extremely quiet signals above the -70 LKFS gate', () => {
    const sampleRate = 48000;
    const amp = Math.pow(10, -60 / 20);
    const stereo = createStereoSine(sampleRate, 1.5, 1000, amp);

    const result = normalizeAudioLoudness(stereo, sampleRate, { targetLufs: -9 });
    expect(result.beforeLufs).not.toBeNull();
    expect(result.appliedGainDb).toBe(24);
    expect(result.afterPeakDbfs).toBeLessThanOrEqual(-1.0);
  });
});
