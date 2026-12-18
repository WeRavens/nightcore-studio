import { describe, it, expect } from 'vitest';
import {
  BUILTIN_PRESETS,
  DEFAULT_EDITOR_PARAMS,
  getPresetById,
} from './presets';

describe('built-in Nightcore presets and default editor params', () => {
  it('defines neutral DEFAULT_EDITOR_PARAMS in linked varispeed mode', () => {
    expect(DEFAULT_EDITOR_PARAMS).toEqual({
      linked: true,
      speed: 1.0,
      pitchSemitones: 0,
      volume: 100,
      bassDb: 0,
      trebleDb: 0,
      reverbMix: 0,
      reverbDecay: 1.5,
      eqEnabled: true,
      eqBands: [0, 0, 0, 0, 0],
      activePresetId: null,
    });
  });

  it('defines all 7 built-in presets in exact order and names', () => {
    expect(BUILTIN_PRESETS).toHaveLength(7);
    expect(BUILTIN_PRESETS.map((p) => p.name)).toEqual([
      'Classic Nightcore',
      'Anime Nightcore',
      'Hyper Speed',
      'Vocal Boost',
      'Dreamy Nightcore',
      'Slowed + Reverb',
      'Ultra Speed',
    ]);
    expect(BUILTIN_PRESETS.map((p) => p.id)).toEqual([
      'classic-nightcore',
      'anime-nightcore',
      'hyper-speed',
      'vocal-boost',
      'dreamy-nightcore',
      'slowed-reverb',
      'ultra-speed',
    ]);
  });

  it('matches exact Vocal Boost parameters (unlinked)', () => {
    const vocalBoost = getPresetById('vocal-boost');
    expect(vocalBoost).toBeDefined();
    expect(vocalBoost?.params).toEqual({
      linked: false,
      speed: 1.2,
      pitchSemitones: 4.0,
      volume: 100,
      bassDb: -2,
      trebleDb: 3,
      reverbMix: 10,
      reverbDecay: 1.5,
      eqEnabled: true,
      eqBands: [-2, -1, 4, 4, 2],
    });
  });

  it('matches exact Slowed + Reverb parameters', () => {
    const slowed = getPresetById('slowed-reverb');
    expect(slowed).toBeDefined();
    expect(slowed?.params).toEqual({
      linked: true,
      speed: 0.82,
      pitchSemitones: -3.44,
      volume: 100,
      bassDb: 4,
      trebleDb: -2,
      reverbMix: 55,
      reverbDecay: 3.8,
      eqEnabled: true,
      eqBands: [3, 1, -1, -2, -2],
    });
  });

  it('matches exact Classic Nightcore, Anime Nightcore, Hyper Speed, Dreamy Nightcore, and Ultra Speed parameters', () => {
    expect(getPresetById('classic-nightcore')?.params).toMatchObject({
      linked: true,
      speed: 1.25,
      pitchSemitones: 3.86,
      bassDb: 3,
      trebleDb: 2,
      reverbMix: 5,
      reverbDecay: 1.5,
      eqEnabled: true,
      eqBands: [1, 0, 1, 2, 1],
    });

    expect(getPresetById('anime-nightcore')?.params).toMatchObject({
      linked: true,
      speed: 1.3,
      pitchSemitones: 4.54,
      bassDb: 2,
      trebleDb: 4,
      reverbMix: 8,
      reverbDecay: 1.6,
      eqEnabled: true,
      eqBands: [1, -1, 2, 3, 2],
    });

    expect(getPresetById('hyper-speed')?.params).toMatchObject({
      linked: true,
      speed: 1.45,
      pitchSemitones: 6.43,
      bassDb: 4,
      trebleDb: 3,
      reverbMix: 0,
      eqEnabled: true,
      eqBands: [2, 0, 1, 2, 2],
    });

    expect(getPresetById('dreamy-nightcore')?.params).toMatchObject({
      linked: true,
      speed: 1.18,
      pitchSemitones: 2.87,
      bassDb: 1,
      trebleDb: -1,
      reverbMix: 45,
      reverbDecay: 3.2,
      eqEnabled: true,
      eqBands: [1, 1, 0, -1, -1],
    });

    expect(getPresetById('ultra-speed')?.params).toMatchObject({
      linked: true,
      speed: 1.6,
      pitchSemitones: 8.14,
      bassDb: 5,
      trebleDb: 4,
      reverbMix: 0,
      eqEnabled: true,
      eqBands: [3, 0, 1, 3, 3],
    });
  });

  it('returns undefined for unknown preset IDs', () => {
    expect(getPresetById('non-existent')).toBeUndefined();
  });
});
