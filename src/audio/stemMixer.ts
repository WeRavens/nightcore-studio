export type StemName = 'vocals' | 'drums' | 'bass' | 'other';

export const STEM_NAMES: readonly StemName[] = ['vocals', 'drums', 'bass', 'other'];

export type StemChannelPair = [Float32Array, Float32Array];

export interface SeparatedStems {
  sampleRate: number;
  length: number;
  stems: Record<StemName, StemChannelPair>;
}

export interface StemTrackControl {
  gain: number;
  muted: boolean;
  solo: boolean;
}

export type StemMixerState = Record<StemName, StemTrackControl>;

export type StemMixPresetId =
  | 'full'
  | 'vocals-only'
  | 'instrumental'
  | 'vocal-boost'
  | 'nightcore-vocal-focus';

export interface StemMixPreset {
  id: StemMixPresetId;
  label: string;
  description: string;
  mixer: StemMixerState;
}

export const MIN_STEM_GAIN = 0;
export const MAX_STEM_GAIN = 1.5;

export const STEM_MIX_PRESETS: readonly StemMixPreset[] = [
  {
    id: 'full',
    label: 'Full Mix',
    description: 'All 4 stems at unity gain.',
    mixer: {
      vocals: { gain: 1, muted: false, solo: false },
      drums: { gain: 1, muted: false, solo: false },
      bass: { gain: 1, muted: false, solo: false },
      other: { gain: 1, muted: false, solo: false },
    },
  },
  {
    id: 'vocals-only',
    label: 'Vocals Only',
    description: 'Acapella isolation for custom nightcore remixes.',
    mixer: {
      vocals: { gain: 1, muted: false, solo: false },
      drums: { gain: 1, muted: true, solo: false },
      bass: { gain: 1, muted: true, solo: false },
      other: { gain: 1, muted: true, solo: false },
    },
  },
  {
    id: 'instrumental',
    label: 'Instrumental',
    description: 'Minus-one backing track without vocals.',
    mixer: {
      vocals: { gain: 1, muted: true, solo: false },
      drums: { gain: 1, muted: false, solo: false },
      bass: { gain: 1, muted: false, solo: false },
      other: { gain: 1, muted: false, solo: false },
    },
  },
  {
    id: 'vocal-boost',
    label: 'Vocal Boost (+3 dB)',
    description: 'Brings lead vocals forward over the mix.',
    mixer: {
      vocals: { gain: 1.41, muted: false, solo: false },
      drums: { gain: 0.92, muted: false, solo: false },
      bass: { gain: 0.92, muted: false, solo: false },
      other: { gain: 0.92, muted: false, solo: false },
    },
  },
  {
    id: 'nightcore-vocal-focus',
    label: 'Nightcore Vocal Focus',
    description: 'Vocals +2 dB and crisp drums +1 dB for sped-up energy.',
    mixer: {
      vocals: { gain: 1.26, muted: false, solo: false },
      drums: { gain: 1.12, muted: false, solo: false },
      bass: { gain: 0.95, muted: false, solo: false },
      other: { gain: 0.9, muted: false, solo: false },
    },
  },
];

function cloneMixerState(source: StemMixerState): StemMixerState {
  return {
    vocals: { ...source.vocals },
    drums: { ...source.drums },
    bass: { ...source.bass },
    other: { ...source.other },
  };
}

/** Create default unity-gain unmuted mixer controls for all 4 stems. */
export function createDefaultStemMixerState(): StemMixerState {
  return cloneMixerState(STEM_MIX_PRESETS[0].mixer);
}

/** Return a fresh copy of the mixer state for a named preset ID. */
export function getStemMixerPresetState(presetId: StemMixPresetId): StemMixerState {
  const preset = STEM_MIX_PRESETS.find((item) => item.id === presetId) ?? STEM_MIX_PRESETS[0];
  return cloneMixerState(preset.mixer);
}

/** Clamp a stem gain multiplier safely into `[0, 1.5]`. */
export function clampStemGain(gain: number): number {
  if (!Number.isFinite(gain)) {
    return 1;
  }
  return Math.min(MAX_STEM_GAIN, Math.max(MIN_STEM_GAIN, gain));
}

/** Compute effective linear gain per stem applying solo/mute precedence. */
export function computeEffectiveStemGains(mixer: StemMixerState): Record<StemName, number> {
  const hasSolo = STEM_NAMES.some((stem) => mixer[stem].solo);
  const result = {} as Record<StemName, number>;
  for (const stem of STEM_NAMES) {
    const control = mixer[stem];
    if (hasSolo && !control.solo) {
      result[stem] = 0;
    } else if (control.muted) {
      result[stem] = 0;
    } else {
      result[stem] = clampStemGain(control.gain);
    }
  }
  return result;
}

const SOFT_CLIP_THRESHOLD = 0.95;
const SOFT_CLIP_HEADROOM = 0.05;

function softClipSample(sample: number): number {
  const abs = Math.abs(sample);
  if (abs <= SOFT_CLIP_THRESHOLD) {
    return sample;
  }
  const excess = (abs - SOFT_CLIP_THRESHOLD) / SOFT_CLIP_HEADROOM;
  return Math.sign(sample) * (SOFT_CLIP_THRESHOLD + SOFT_CLIP_HEADROOM * Math.tanh(excess));
}

/**
 * Sum all 4 stems according to the active mixer state into a soft-clipped stereo pair
 * guaranteed to remain within `[-1, 1]`.
 */
export function mixStemsToStereo(
  separated: SeparatedStems,
  mixer: StemMixerState,
): StemChannelPair {
  const length = Math.max(0, separated.length);
  const leftOut = new Float32Array(length);
  const rightOut = new Float32Array(length);
  const gains = computeEffectiveStemGains(mixer);

  for (const stem of STEM_NAMES) {
    const gain = gains[stem];
    if (gain === 0) {
      continue;
    }
    const [stemLeft, stemRight] = separated.stems[stem];
    const limit = Math.min(length, stemLeft.length, stemRight.length);
    for (let i = 0; i < limit; i++) {
      leftOut[i] += stemLeft[i] * gain;
      rightOut[i] += stemRight[i] * gain;
    }
  }

  for (let i = 0; i < length; i++) {
    leftOut[i] = softClipSample(leftOut[i]);
    rightOut[i] = softClipSample(rightOut[i]);
  }

  return [leftOut, rightOut];
}

/** Return fresh copied stereo PCM arrays for a single isolated stem. */
export function extractSingleStem(separated: SeparatedStems, stem: StemName): StemChannelPair {
  const [left, right] = separated.stems[stem];
  return [new Float32Array(left), new Float32Array(right)];
}
