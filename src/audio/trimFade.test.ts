import { describe, it, expect } from 'vitest';
import { applyTrimAndFade } from './trimFade';

describe('applyTrimAndFade', () => {
  const sampleRate = 1000;

  it('trims stereo audio to exact output length for [startSec, endSec]', () => {
    const left = new Float32Array(3000);
    const right = new Float32Array(3000);
    for (let i = 0; i < 3000; i++) {
      left[i] = i / 3000;
      right[i] = -i / 3000;
    }

    const [outL, outR] = applyTrimAndFade([left, right], sampleRate, {
      startSec: 0.5,
      endSec: 2.0,
      fadeInSec: 0,
      fadeOutSec: 0,
      fadeCurve: 'linear',
    });

    expect(outL).toBeInstanceOf(Float32Array);
    expect(outR).toBeInstanceOf(Float32Array);
    expect(outL.length).toBe(1500);
    expect(outR.length).toBe(1500);
    expect(outL[0]).toBeCloseTo(left[500], 6);
    expect(outR[0]).toBeCloseTo(right[500], 6);
    expect(outL[1499]).toBeCloseTo(left[1999], 6);
    expect(outR[1499]).toBeCloseTo(right[1999], 6);
  });

  it('duplicates mono channel to stereo [L, R] and sanitizes NaN/Infinity to 0', () => {
    const mono = new Float32Array(500).fill(0.5);
    mono[10] = Number.NaN;
    mono[20] = Number.POSITIVE_INFINITY;
    mono[30] = Number.NEGATIVE_INFINITY;

    const [outL, outR] = applyTrimAndFade([mono], sampleRate, {
      startSec: 0,
      endSec: 0.5,
      fadeInSec: 0,
      fadeOutSec: 0,
      fadeCurve: 'cosine',
    });

    expect(outL.length).toBe(500);
    expect(outR.length).toBe(500);
    expect(outL).toEqual(outR);
    expect(outL[0]).toBeCloseTo(0.5, 6);
    expect(outL[10]).toBe(0);
    expect(outL[20]).toBe(0);
    expect(outL[30]).toBe(0);
  });

  it('applies linear vs cosine fade envelopes with 0 endpoints and 0.5 midpoint gain', () => {
    const unit = new Float32Array(2001).fill(1.0);

    const [linL, linR] = applyTrimAndFade([unit], sampleRate, {
      startSec: 0,
      endSec: 2.001,
      fadeInSec: 0.501,
      fadeOutSec: 0.501,
      fadeCurve: 'linear',
    });

    const [cosL, cosR] = applyTrimAndFade([unit], sampleRate, {
      startSec: 0,
      endSec: 2.001,
      fadeInSec: 0.501,
      fadeOutSec: 0.501,
      fadeCurve: 'cosine',
    });

    // Exact 0 at start and end without -0
    expect(linL[0]).toBe(0);
    expect(linR[0]).toBe(0);
    expect(linL[2000]).toBe(0);
    expect(linR[2000]).toBe(0);
    expect(cosL[0]).toBe(0);
    expect(cosR[0]).toBe(0);
    expect(cosL[2000]).toBe(0);
    expect(cosR[2000]).toBe(0);

    // Midpoint of 501-sample fade-in (index 250) and fade-out (index 1750) is exact 0.5 for both
    expect(linL[250]).toBeCloseTo(0.5, 5);
    expect(cosL[250]).toBeCloseTo(0.5, 5);
    expect(linL[1750]).toBeCloseTo(0.5, 5);
    expect(cosL[1750]).toBeCloseTo(0.5, 5);

    // Quarter-point distinguishes linear (0.25) from cosine (~0.14645)
    expect(linL[125]).toBeCloseTo(0.25, 4);
    expect(cosL[125]).toBeCloseTo(0.5 * (1 - Math.cos(Math.PI * 0.25)), 4);
    expect(linL[1875]).toBeCloseTo(0.25, 4);
    expect(cosL[1875]).toBeCloseTo(0.5 * (1 - Math.cos(Math.PI * 0.25)), 4);

    // Middle untouched region remains 1.0
    expect(linL[1000]).toBeCloseTo(1.0, 6);
    expect(cosL[1000]).toBeCloseTo(1.0, 6);
  });

  it('scales fadeInSec and fadeOutSec proportionally when their sum exceeds trimmedDuration', () => {
    const unit = new Float32Array(2000).fill(1.0); // 2.0s at 1000 Hz

    // fadeIn=3s, fadeOut=1s -> ratio 3:1 -> scaled to fadeIn=1.5s (1500 samples), fadeOut=0.5s (500 samples)
    const [outL] = applyTrimAndFade([unit], sampleRate, {
      startSec: 0,
      endSec: 2.0,
      fadeInSec: 3.0,
      fadeOutSec: 1.0,
      fadeCurve: 'linear',
    });

    expect(outL.length).toBe(2000);
    expect(outL[0]).toBe(0);
    expect(outL[1999]).toBe(0);
    // Peak should occur right around the 3:1 split (index 1499..1500)
    expect(outL[1499]).toBeCloseTo(1.0, 2);
    expect(outL[1500]).toBeCloseTo(1.0, 2);
    // Halfway through scaled fade-in (750) and scaled fade-out (1750)
    expect(outL[750]).toBeCloseTo(0.5, 2);
    expect(outL[1750]).toBeCloseTo(0.5, 2);
  });

  it('clamps fadeInSec and fadeOutSec above 10s to 10s', () => {
    const sr = 100;
    const unit = new Float32Array(3000).fill(1.0); // 30s at 100 Hz

    const [outL] = applyTrimAndFade([unit], sr, {
      startSec: 0,
      endSec: 30,
      fadeInSec: 25,
      fadeOutSec: 18,
      fadeCurve: 'linear',
    });

    // Clamped to 10s fade-in (1000 samples) and 10s fade-out (1000 samples); middle 10s stays 1.0
    expect(outL[0]).toBe(0);
    expect(outL[1000]).toBeCloseTo(1.0, 5);
    expect(outL[1500]).toBeCloseTo(1.0, 5);
    expect(outL[1999]).toBeCloseTo(1.0, 5);
    expect(outL[2999]).toBe(0);
  });

  it('enforces minimum 0.1s clip duration safely near the end and rejects invalid inputs', () => {
    const unit = new Float32Array(1000).fill(1.0); // 1.0s at 1000 Hz

    const [nearEnd] = applyTrimAndFade([unit], sampleRate, {
      startSec: 0.98,
      endSec: 1.0,
      fadeInSec: 0,
      fadeOutSec: 0,
      fadeCurve: 'linear',
    });
    expect(nearEnd.length).toBe(100);

    const [tooShortReq] = applyTrimAndFade([unit], sampleRate, {
      startSec: 0.2,
      endSec: 0.22,
      fadeInSec: 0,
      fadeOutSec: 0,
      fadeCurve: 'linear',
    });
    expect(tooShortReq.length).toBe(100);

    expect(() =>
      applyTrimAndFade([new Float32Array(50)], sampleRate, {
        startSec: 0,
        endSec: 0.05,
        fadeInSec: 0,
        fadeOutSec: 0,
        fadeCurve: 'linear',
      }),
    ).toThrow();

    expect(() =>
      applyTrimAndFade([unit], 0, {
        startSec: 0,
        endSec: 1,
        fadeInSec: 0,
        fadeOutSec: 0,
        fadeCurve: 'linear',
      }),
    ).toThrow();

    expect(() =>
      applyTrimAndFade([unit], -44100, {
        startSec: 0,
        endSec: 1,
        fadeInSec: 0,
        fadeOutSec: 0,
        fadeCurve: 'linear',
      }),
    ).toThrow();
  });
});
