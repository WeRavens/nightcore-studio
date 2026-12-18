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
    for (let i = 0; i < left.length; i++) {
      expect(Number.isNaN(left[i])).toBe(false);
      expect(Number.isNaN(right[i])).toBe(false);
      expect(left[i]).toBeCloseTo(right[i], 5);
      const abs = Math.abs(left[i]);
      if (abs > maxAbs) maxAbs = abs;
    }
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

    for (let i = 0; i < leftOut.length; i++) {
      expect(Number.isFinite(leftOut[i])).toBe(true);
      expect(Number.isFinite(rightOut[i])).toBe(true);
    }
  });
});
