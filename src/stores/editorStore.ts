import { create } from 'zustand';
import { getAudioEngine, type ABMode } from '../audio/hybridAudioEngine';
import { clampPitch, clampSpeed, pitchToSpeed, speedToPitch } from '../audio/math';
import { DEFAULT_EDITOR_PARAMS, getPresetById } from '../audio/presets';
import type {
  CustomPresetRecord,
  EditorParams,
  PresetDefinition,
} from '../types/studio';

export interface EditorState {
  params: EditorParams;
  abMode: ABMode;
  setSpeed: (speed: number) => void;
  setPitch: (pitchSemitones: number) => void;
  toggleLink: () => void;
  setVolume: (volume: number) => void;
  setBass: (bassDb: number) => void;
  setTreble: (trebleDb: number) => void;
  setReverbMix: (reverbMix: number) => void;
  setReverbDecay: (reverbDecay: number) => void;
  setEqBand: (index: number, gainDb: number) => void;
  toggleEqBypass: () => void;
  resetEq: () => void;
  applyPreset: (presetOrId: string | PresetDefinition | CustomPresetRecord) => void;
  setABMode: (mode: ABMode) => void;
  toggleABMode: () => void;
  setParams: (params: EditorParams) => void;
  resetAll: () => void;
}

function clampRange(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function roundLinkedPitch(speed: number): number {
  const rounded = Math.round(speedToPitch(speed) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/** Return a deep-cloned `EditorParams` object so preset arrays are never mutated. */
export function cloneEditorParams(params: EditorParams): EditorParams {
  return {
    ...params,
    speed: clampSpeed(params.speed),
    pitchSemitones: params.linked
      ? clampRange(params.pitchSemitones, -12, 12, 0)
      : clampPitch(params.pitchSemitones),
    volume: clampRange(params.volume, 0, 150, 100),
    bassDb: clampRange(params.bassDb, -12, 12, 0),
    trebleDb: clampRange(params.trebleDb, -12, 12, 0),
    reverbMix: clampRange(params.reverbMix, 0, 100, 0),
    reverbDecay: clampRange(params.reverbDecay, 1.5, 3.8, 1.5),
    eqEnabled: Boolean(params.eqEnabled),
    eqBands: [
      clampRange(params.eqBands[0], -12, 12, 0),
      clampRange(params.eqBands[1], -12, 12, 0),
      clampRange(params.eqBands[2], -12, 12, 0),
      clampRange(params.eqBands[3], -12, 12, 0),
      clampRange(params.eqBands[4], -12, 12, 0),
    ],
  };
}

function syncEngineParams(params: EditorParams): void {
  if (typeof globalThis === 'undefined') {
    return;
  }
  try {
    getAudioEngine().updateParams(params);
  } catch {
    // Guarded for non-browser environments where Web Audio is unavailable.
  }
}

function syncEngineABMode(mode: ABMode): void {
  if (typeof globalThis === 'undefined') {
    return;
  }
  try {
    getAudioEngine().setABMode(mode);
  } catch {
    // Guarded for non-browser environments where Web Audio is unavailable.
  }
}

/** Real-time Nightcore DSP parameter store synchronized with `HybridAudioEngine`. */
export const useEditorStore = create<EditorState>()((set, get) => {
  const commitParams = (nextParams: EditorParams) => {
    const cloned = cloneEditorParams(nextParams);
    set({ params: cloned });
    syncEngineParams(cloned);
  };

  return {
    params: cloneEditorParams(DEFAULT_EDITOR_PARAMS),
    abMode: 'B',

    setSpeed: (speed) => {
      const current = get().params;
      const nextSpeed = clampSpeed(speed);
      const nextPitch = current.linked
        ? roundLinkedPitch(nextSpeed)
        : current.pitchSemitones;
      commitParams({
        ...current,
        speed: nextSpeed,
        pitchSemitones: nextPitch,
        activePresetId: null,
      });
    },

    setPitch: (pitchSemitones) => {
      const current = get().params;
      const nextPitch = clampPitch(pitchSemitones);
      const nextSpeed = current.linked
        ? clampSpeed(pitchToSpeed(nextPitch))
        : current.speed;
      commitParams({
        ...current,
        speed: nextSpeed,
        pitchSemitones: nextPitch,
        activePresetId: null,
      });
    },

    toggleLink: () => {
      const current = get().params;
      const nextLinked = !current.linked;
      commitParams({
        ...current,
        linked: nextLinked,
        pitchSemitones: nextLinked
          ? roundLinkedPitch(current.speed)
          : current.pitchSemitones,
        activePresetId: null,
      });
    },

    setVolume: (volume) => {
      const current = get().params;
      commitParams({
        ...current,
        volume: clampRange(volume, 0, 150, current.volume),
        activePresetId: null,
      });
    },

    setBass: (bassDb) => {
      const current = get().params;
      commitParams({
        ...current,
        bassDb: clampRange(bassDb, -12, 12, current.bassDb),
        activePresetId: null,
      });
    },

    setTreble: (trebleDb) => {
      const current = get().params;
      commitParams({
        ...current,
        trebleDb: clampRange(trebleDb, -12, 12, current.trebleDb),
        activePresetId: null,
      });
    },

    setReverbMix: (reverbMix) => {
      const current = get().params;
      commitParams({
        ...current,
        reverbMix: clampRange(reverbMix, 0, 100, current.reverbMix),
        activePresetId: null,
      });
    },

    setReverbDecay: (reverbDecay) => {
      const current = get().params;
      commitParams({
        ...current,
        reverbDecay: clampRange(reverbDecay, 1.5, 3.8, current.reverbDecay),
        activePresetId: null,
      });
    },

    setEqBand: (index, gainDb) => {
      if (!Number.isInteger(index) || index < 0 || index >= 5) {
        return;
      }
      const current = get().params;
      const nextBands = [...current.eqBands] as [number, number, number, number, number];
      nextBands[index] = clampRange(gainDb, -12, 12, nextBands[index]);
      commitParams({
        ...current,
        eqBands: nextBands,
        activePresetId: null,
      });
    },

    toggleEqBypass: () => {
      const current = get().params;
      commitParams({
        ...current,
        eqEnabled: !current.eqEnabled,
        activePresetId: null,
      });
    },

    resetEq: () => {
      const current = get().params;
      commitParams({
        ...current,
        eqEnabled: true,
        eqBands: [0, 0, 0, 0, 0],
        activePresetId: null,
      });
    },

    applyPreset: (presetOrId) => {
      const resolved =
        typeof presetOrId === 'string' ? getPresetById(presetOrId) : presetOrId;
      if (!resolved) {
        return;
      }

      commitParams({
        ...resolved.params,
        eqBands: [...resolved.params.eqBands] as [number, number, number, number, number],
        activePresetId: resolved.id,
      });
    },

    setABMode: (abMode) => {
      set({ abMode });
      syncEngineABMode(abMode);
    },

    toggleABMode: () => {
      const nextMode: ABMode = get().abMode === 'B' ? 'A' : 'B';
      set({ abMode: nextMode });
      syncEngineABMode(nextMode);
    },

    setParams: (nextParams) => {
      commitParams(nextParams);
    },

    resetAll: () => {
      const resetParams = cloneEditorParams(DEFAULT_EDITOR_PARAMS);
      set({ params: resetParams, abMode: 'B' });
      syncEngineParams(resetParams);
      syncEngineABMode('B');
    },
  };
});
