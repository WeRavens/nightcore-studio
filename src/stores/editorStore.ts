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
  past: EditorParams[];
  future: EditorParams[];
  canUndo: boolean;
  canRedo: boolean;
  setSpeed: (speed: number) => void;
  setPitch: (pitchSemitones: number) => void;
  toggleLink: () => void;
  setVolume: (volume: number) => void;
  setBass: (bassDb: number) => void;
  setTreble: (trebleDb: number) => void;
  setReverbMix: (reverbMix: number) => void;
  setReverbDecay: (reverbDecay: number) => void;
  setEqBand: (index: number, gainDb: number) => void;
  setStereoWidth: (widthPercent: number) => void;
  setFormantShift: (shift: number) => void;
  toggleEqBypass: () => void;
  resetEq: () => void;
  applyPreset: (presetOrId: string | PresetDefinition | CustomPresetRecord) => void;
  setABMode: (mode: ABMode) => void;
  toggleABMode: () => void;
  setParams: (params: EditorParams) => void;
  undo: () => void;
  redo: () => void;
  clearHistory: () => void;
  resetAll: () => void;
}

const MAX_HISTORY = 50;
const COALESCE_MS = 400;

let lastActionKey: string | null = null;
let lastActionAt = 0;

function resetHistoryCoalesce(): void {
  lastActionKey = null;
  lastActionAt = 0;
}

function areParamsEqual(a: EditorParams, b: EditorParams): boolean {
  return (
    a.linked === b.linked &&
    a.speed === b.speed &&
    a.pitchSemitones === b.pitchSemitones &&
    a.volume === b.volume &&
    a.bassDb === b.bassDb &&
    a.trebleDb === b.trebleDb &&
    a.reverbMix === b.reverbMix &&
    a.reverbDecay === b.reverbDecay &&
    a.eqEnabled === b.eqEnabled &&
    (a.stereoWidth ?? 100) === (b.stereoWidth ?? 100) &&
    (a.formantShift ?? 0) === (b.formantShift ?? 0) &&
    a.activePresetId === b.activePresetId &&
    a.eqBands[0] === b.eqBands[0] &&
    a.eqBands[1] === b.eqBands[1] &&
    a.eqBands[2] === b.eqBands[2] &&
    a.eqBands[3] === b.eqBands[3] &&
    a.eqBands[4] === b.eqBands[4]
  );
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
  const cloned: EditorParams = {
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
  if (params.stereoWidth !== undefined) {
    cloned.stereoWidth = clampRange(params.stereoWidth, 0, 200, 100);
  }
  if (params.formantShift !== undefined) {
    cloned.formantShift = clampRange(params.formantShift, -100, 100, 0);
  }
  return cloned;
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
  const commitParams = (nextParams: EditorParams, actionKey?: string) => {
    const current = get().params;
    const cloned = cloneEditorParams(nextParams);
    if (areParamsEqual(current, cloned)) {
      return;
    }

    const now = Date.now();
    const state = get();
    const shouldCoalesce =
      Boolean(actionKey) &&
      actionKey === lastActionKey &&
      now - lastActionAt < COALESCE_MS &&
      state.past.length > 0;

    if (shouldCoalesce) {
      lastActionAt = now;
      const lastPast = state.past[state.past.length - 1];
      if (areParamsEqual(lastPast, cloned)) {
        const trimmedPast = state.past.slice(0, -1);
        resetHistoryCoalesce();
        set({
          params: cloned,
          past: trimmedPast,
          canUndo: trimmedPast.length > 0,
        });
      } else {
        set({ params: cloned });
      }
    } else {
      const nextPast = [...state.past, cloneEditorParams(current)];
      if (nextPast.length > MAX_HISTORY) {
        nextPast.splice(0, nextPast.length - MAX_HISTORY);
      }
      lastActionKey = actionKey ?? null;
      lastActionAt = now;
      set({
        params: cloned,
        past: nextPast,
        future: [],
        canUndo: nextPast.length > 0,
        canRedo: false,
      });
    }
    syncEngineParams(cloned);
  };

  return {
    params: cloneEditorParams(DEFAULT_EDITOR_PARAMS),
    abMode: 'B',
    past: [],
    future: [],
    canUndo: false,
    canRedo: false,

    setSpeed: (speed) => {
      const current = get().params;
      const nextSpeed = clampSpeed(speed);
      const nextPitch = current.linked
        ? roundLinkedPitch(nextSpeed)
        : current.pitchSemitones;
      commitParams(
        {
          ...current,
          speed: nextSpeed,
          pitchSemitones: nextPitch,
          activePresetId: null,
        },
        'speed',
      );
    },

    setPitch: (pitchSemitones) => {
      const current = get().params;
      const nextPitch = clampPitch(pitchSemitones);
      const nextSpeed = current.linked
        ? clampSpeed(pitchToSpeed(nextPitch))
        : current.speed;
      commitParams(
        {
          ...current,
          speed: nextSpeed,
          pitchSemitones: nextPitch,
          activePresetId: null,
        },
        'pitch',
      );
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
      commitParams(
        {
          ...current,
          volume: clampRange(volume, 0, 150, current.volume),
          activePresetId: null,
        },
        'volume',
      );
    },

    setBass: (bassDb) => {
      const current = get().params;
      commitParams(
        {
          ...current,
          bassDb: clampRange(bassDb, -12, 12, current.bassDb),
          activePresetId: null,
        },
        'bass',
      );
    },

    setTreble: (trebleDb) => {
      const current = get().params;
      commitParams(
        {
          ...current,
          trebleDb: clampRange(trebleDb, -12, 12, current.trebleDb),
          activePresetId: null,
        },
        'treble',
      );
    },

    setReverbMix: (reverbMix) => {
      const current = get().params;
      commitParams(
        {
          ...current,
          reverbMix: clampRange(reverbMix, 0, 100, current.reverbMix),
          activePresetId: null,
        },
        'reverbMix',
      );
    },

    setReverbDecay: (reverbDecay) => {
      const current = get().params;
      commitParams(
        {
          ...current,
          reverbDecay: clampRange(reverbDecay, 1.5, 3.8, current.reverbDecay),
          activePresetId: null,
        },
        'reverbDecay',
      );
    },

    setEqBand: (index, gainDb) => {
      if (!Number.isInteger(index) || index < 0 || index >= 5) {
        return;
      }
      const current = get().params;
      const nextBands = [...current.eqBands] as [number, number, number, number, number];
      nextBands[index] = clampRange(gainDb, -12, 12, nextBands[index]);
      commitParams(
        {
          ...current,
          eqBands: nextBands,
          activePresetId: null,
        },
        `eq-${index}`,
      );
    },

    setStereoWidth: (widthPercent) => {
      const current = get().params;
      commitParams(
        {
          ...current,
          stereoWidth: clampRange(widthPercent, 0, 200, current.stereoWidth ?? 100),
          activePresetId: null,
        },
        'stereoWidth',
      );
    },

    setFormantShift: (shift) => {
      const current = get().params;
      commitParams(
        {
          ...current,
          formantShift: clampRange(shift, -100, 100, current.formantShift ?? 0),
          activePresetId: null,
        },
        'formantShift',
      );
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

    undo: () => {
      const state = get();
      if (state.past.length === 0) {
        return;
      }
      const nextPast = state.past.slice(0, -1);
      const previous = cloneEditorParams(state.past[state.past.length - 1]);
      const nextFuture = [cloneEditorParams(state.params), ...state.future].slice(0, MAX_HISTORY);
      resetHistoryCoalesce();
      set({
        params: previous,
        past: nextPast,
        future: nextFuture,
        canUndo: nextPast.length > 0,
        canRedo: nextFuture.length > 0,
      });
      syncEngineParams(previous);
    },

    redo: () => {
      const state = get();
      if (state.future.length === 0) {
        return;
      }
      const next = cloneEditorParams(state.future[0]);
      const nextFuture = state.future.slice(1);
      const nextPast = [...state.past, cloneEditorParams(state.params)].slice(-MAX_HISTORY);
      resetHistoryCoalesce();
      set({
        params: next,
        past: nextPast,
        future: nextFuture,
        canUndo: nextPast.length > 0,
        canRedo: nextFuture.length > 0,
      });
      syncEngineParams(next);
    },

    clearHistory: () => {
      resetHistoryCoalesce();
      set({
        past: [],
        future: [],
        canUndo: false,
        canRedo: false,
      });
    },

    resetAll: () => {
      const resetParams = cloneEditorParams(DEFAULT_EDITOR_PARAMS);
      resetHistoryCoalesce();
      set({
        params: resetParams,
        abMode: 'B',
        past: [],
        future: [],
        canUndo: false,
        canRedo: false,
      });
      syncEngineParams(resetParams);
      syncEngineABMode('B');
    },
  };
});
