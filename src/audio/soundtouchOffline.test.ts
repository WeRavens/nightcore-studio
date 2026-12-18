import { describe, it, expect } from 'vitest';
import { processWithSoundTouchOffline } from './soundtouchOffline';

describe('processWithSoundTouchOffline', () => {
  it('duplicates mono channel to matching stereo [L, R] at tempo=1.25, pitchSemitones=0 with ~0.8x length and zero NaNs', () => {
    const sampleRate = 44100;
    const durationSec = 2;
    const len = sampleRate * durationSec;
    const mono = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      mono[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
    }

    const [left, right] = processWithSoundTouchOffline([mono], sampleRate, 1.25, 0);

    expect(left).toBeInstanceOf(Float32Array);
    expect(right).toBeInstanceOf(Float32Array);
    expect(left.length).toBe(right.length);

    const expectedLen = len / 1.25;
    expect(left.length).toBeGreaterThan(expectedLen * 0.9);
    expect(left.length).toBeLessThan(expectedLen * 1.1);

    let maxAbs = 0;
    let nanCount = 0;
    let maxChannelDiff = 0;
    for (let i = 0; i < left.length; i++) {
      const l = left[i];
      const r = right[i];
      if (!Number.isFinite(l) || !Number.isFinite(r)) {
        nanCount++;
        continue;
      }
      const abs = Math.abs(l);
      if (abs > maxAbs) maxAbs = abs;
      const diff = Math.abs(l - r);
      if (diff > maxChannelDiff) maxChannelDiff = diff;
    }
    expect(nanCount).toBe(0);
    expect(maxChannelDiff).toBeLessThan(5e-6);
    expect(maxAbs).toBeGreaterThan(0.1);
  });

  it('processes stereo channels with independent tempo and pitch without NaNs', () => {
    const sampleRate = 44100;
    const len = sampleRate * 2;
    const leftIn = new Float32Array(len);
    const rightIn = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      leftIn[i] = 0.4 * Math.sin((2 * Math.PI * 330 * i) / sampleRate);
      rightIn[i] = 0.4 * Math.sin((2 * Math.PI * 550 * i) / sampleRate);
    }

    const [leftOut, rightOut] = processWithSoundTouchOffline([leftIn, rightIn], sampleRate, 0.8, 4);
    expect(leftOut.length).toBe(rightOut.length);
    const expectedLen = len / 0.8;
    expect(leftOut.length).toBeGreaterThan(expectedLen * 0.9);
    expect(leftOut.length).toBeLessThan(expectedLen * 1.1);

    let nanCount = 0;
    let maxAbsDiff = 0;
    for (let i = 0; i < leftOut.length; i++) {
      const l = leftOut[i];
      const r = rightOut[i];
      if (!Number.isFinite(l) || !Number.isFinite(r)) {
        nanCount++;
        continue;
      }
      const absL = Math.abs(l);
      const absR = Math.abs(r);
      if (absL > maxAbsDiff) maxAbsDiff = absL;
      if (absR > maxAbsDiff) maxAbsDiff = absR;
    }
    expect(nanCount).toBe(0);
    expect(maxAbsDiff).toBeGreaterThan(0.05);
  });
});
