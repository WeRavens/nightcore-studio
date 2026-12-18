import type { EditorParams, PresetDefinition } from '../types/studio';

/** Neutral starting parameters for the Nightcore Editor (Linked Classic Varispeed). */
export const DEFAULT_EDITOR_PARAMS: EditorParams = {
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
};

/** Seven built-in one-click Nightcore transformation presets from the studio specification. */
export const BUILTIN_PRESETS: PresetDefinition[] = [
  {
    id: 'classic-nightcore',
    name: 'Classic Nightcore',
    description: 'Signature 1.25x varispeed lift with crisp treble and punchy bass.',
    params: {
      linked: true,
      speed: 1.25,
      pitchSemitones: 3.86,
      volume: 100,
      bassDb: 3,
      trebleDb: 2,
      reverbMix: 5,
      reverbDecay: 1.5,
      eqEnabled: true,
      eqBands: [1, 0, 1, 2, 1],
    },
  },
  {
    id: 'anime-nightcore',
    name: 'Anime Nightcore',
    description: 'Bright 1.30x anime OP/ED energy with sparkling high frequencies.',
    params: {
      linked: true,
      speed: 1.3,
      pitchSemitones: 4.54,
      volume: 100,
      bassDb: 2,
      trebleDb: 4,
      reverbMix: 8,
      reverbDecay: 1.6,
      eqEnabled: true,
      eqBands: [1, -1, 2, 3, 2],
    },
  },
  {
    id: 'hyper-speed',
    name: 'Hyper Speed',
    description: 'High-octane 1.45x tempo boost with dry, tight club punch.',
    params: {
      linked: true,
      speed: 1.45,
      pitchSemitones: 6.43,
      volume: 100,
      bassDb: 4,
      trebleDb: 3,
      reverbMix: 0,
      reverbDecay: 1.5,
      eqEnabled: true,
      eqBands: [2, 0, 1, 2, 2],
    },
  },
  {
    id: 'vocal-boost',
    name: 'Vocal Boost',
    description: 'Unlinked 1.20x speed and +4.0 st pitch with forward presence EQ.',
    params: {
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
    },
  },
  {
    id: 'dreamy-nightcore',
    name: 'Dreamy Nightcore',
    description: 'Gentle 1.18x lift wrapped in lush, warm 3.2s atmospheric reverb.',
    params: {
      linked: true,
      speed: 1.18,
      pitchSemitones: 2.87,
      volume: 100,
      bassDb: 1,
      trebleDb: -1,
      reverbMix: 45,
      reverbDecay: 3.2,
      eqEnabled: true,
      eqBands: [1, 1, 0, -1, -1],
    },
  },
  {
    id: 'slowed-reverb',
    name: 'Slowed + Reverb',
    description: 'Deep 0.82x varispeed downshift with heavy bass and 3.8s hall tail.',
    params: {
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
    },
  },
  {
    id: 'ultra-speed',
    name: 'Ultra Speed',
    description: 'Maximum-intensity 1.60x rush with aggressive bass and top-end clarity.',
    params: {
      linked: true,
      speed: 1.6,
      pitchSemitones: 8.14,
      volume: 100,
      bassDb: 5,
      trebleDb: 4,
      reverbMix: 0,
      reverbDecay: 1.5,
      eqEnabled: true,
      eqBands: [3, 0, 1, 3, 3],
    },
  },
];

/** Look up a built-in preset definition by its kebab-case `id`. */
export function getPresetById(id: string): PresetDefinition | undefined {
  return BUILTIN_PRESETS.find((preset) => preset.id === id);
}
