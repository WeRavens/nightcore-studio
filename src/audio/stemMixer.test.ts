import { describe, expect, it } from 'vitest';
import {
  clampStemGain,
  computeEffectiveStemGains,
  createDefaultStemMixerState,
  extractSingleStem,
  getStemMixerPresetState,
  mixStemsToStereo,
  type SeparatedStems,
} from './stemMixer';

function createFixtureStems(): SeparatedStems {
  return {
    sampleRate: 44100,
    length: 4,
    stems: {
      vocals: [new Float32Array([0.4, -0.4, 0.2, 0]), new Float32Array([0.4, -0.4, 0.2, 0])],
      drums: [new Float32Array([0.3, 0.3, 0.3, 0.3]), new Float32Array([0.2, 0.2, 0.2, 0.2])],
      bass: [new Float32Array([0.2, 0.1, 0, -0.1]), new Float32Array([0.2, 0.1, 0, -0.1])],
      other: [new Float32Array([0.1, 0.2, 0.3, 0.4]), new Float32Array([-0.1, -0.2, -0.3, -0.4])],
    },
  };
}

describe('stemMixer', () => {
  it('clamps stem gain safely within [0, 1.5] and handles non-finite values', () => {
    expect(clampStemGain(-0.5)).toBe(0);
    expect(clampStemGain(0)).toBe(0);
    expect(clampStemGain(0.75)).toBe(0.75);
    expect(clampStemGain(2.4)).toBe(1.5);
    expect(clampStemGain(Number.NaN)).toBe(1);
    expect(clampStemGain(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('applies solo and mute precedence properly', () => {
    const mixer = createDefaultStemMixerState();
    mixer.vocals.solo = true;
    mixer.drums.gain = 1.2;
    mixer.bass.muted = true;

    expect(computeEffectiveStemGains(mixer)).toEqual({
      vocals: 1,
      drums: 0,
      bass: 0,
      other: 0,
    });

    mixer.drums.solo = true;
    expect(computeEffectiveStemGains(mixer)).toEqual({
      vocals: 1,
      drums: 1.2,
      bass: 0,
      other: 0,
    });

    mixer.vocals.muted = true;
    expect(computeEffectiveStemGains(mixer)).toEqual({
      vocals: 0,
      drums: 1.2,
      bass: 0,
      other: 0,
    });
  });

  it('supports Nightcore-focused quick presets', () => {
    const vocalsOnly = getStemMixerPresetState('vocals-only');
    expect(computeEffectiveStemGains(vocalsOnly)).toEqual({
      vocals: 1,
      drums: 0,
      bass: 0,
      other: 0,
    });

    const instrumental = getStemMixerPresetState('instrumental');
    expect(computeEffectiveStemGains(instrumental)).toEqual({
      vocals: 0,
      drums: 1,
      bass: 1,
      other: 1,
    });

    const vocalBoost = getStemMixerPresetState('vocal-boost');
    expect(vocalBoost.vocals.gain).toBeCloseTo(1.41, 2);
    expect(vocalBoost.drums.gain).toBeCloseTo(0.92, 2);

    const focus = getStemMixerPresetState('nightcore-vocal-focus');
    expect(focus.vocals.gain).toBeCloseTo(1.26, 2);
    expect(focus.drums.gain).toBeCloseTo(1.12, 2);
  });

  it('mixes stems cleanly and soft-clips peaks above 0.95 into [-1, 1]', () => {
    const stems = createFixtureStems();
    const instrumental = getStemMixerPresetState('instrumental');
    const [left, right] = mixStemsToStereo(stems, instrumental);

    expect(left[0]).toBeCloseTo(0.3 + 0.2 + 0.1, 5);
    expect(right[0]).toBeCloseTo(0.2 + 0.2 - 0.1, 5);

    const hotMixer = createDefaultStemMixerState();
    hotMixer.vocals.gain = 1.5;
    hotMixer.drums.gain = 1.5;
    hotMixer.bass.gain = 1.5;
    hotMixer.other.gain = 1.5;
    const [hotLeft, hotRight] = mixStemsToStereo(stems, hotMixer);

    for (let i = 0; i < hotLeft.length; i++) {
      expect(hotLeft[i]).toBeGreaterThanOrEqual(-1);
      expect(hotLeft[i]).toBeLessThanOrEqual(1);
      expect(hotRight[i]).toBeGreaterThanOrEqual(-1);
      expect(hotRight[i]).toBeLessThanOrEqual(1);
    }
    expect(hotLeft[0]).toBeGreaterThan(0.95);
  });

  it('extractSingleStem returns independent copies', () => {
    const stems = createFixtureStems();
    const [left, right] = extractSingleStem(stems, 'vocals');

    expect(Array.from(left)).toEqual(Array.from(stems.stems.vocals[0]));
    expect(Array.from(right)).toEqual(Array.from(stems.stems.vocals[1]));

    left[0] = 0.99;
    expect(stems.stems.vocals[0][0]).toBeCloseTo(0.4, 5);
  });
});
