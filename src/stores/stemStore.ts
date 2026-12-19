import { create } from 'zustand';
import {
  DEFAULT_HTDEMUCS_MODEL_URL,
  deleteCachedStemModel,
  downloadAndCacheStemModel,
  getCachedModelInfo,
  readLocalOnnxFile,
} from '../audio/stemModelCache';
import {
  clampStemGain,
  createDefaultStemMixerState,
  getStemMixerPresetState,
  type SeparatedStems,
  type StemMixerState,
  type StemMixPresetId,
  type StemName,
} from '../audio/stemMixer';
import {
  detectAiAccelerator,
  separateAudioStems,
  type AiAccelerator,
  type StemSeparationStage,
} from '../audio/stemSeparator';

let downloadAbortController: AbortController | null = null;
let separationAbortController: AbortController | null = null;
let cacheMutationGeneration = 0;

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export interface StemState {
  accelerator: AiAccelerator | null;
  isCacheSupported: boolean;
  isModelCached: boolean;
  cachedModelSizeBytes: number | null;
  localModelName: string | null;
  localModelBuffer: ArrayBuffer | null;

  isDownloadingModel: boolean;
  downloadProgress: number;
  downloadLoadedBytes: number;
  downloadTotalBytes: number | null;

  isSeparating: boolean;
  separationStage: StemSeparationStage | null;
  separationProgress: number;
  separationMessage: string;
  error: string | null;

  sourceTrackRef: AudioBuffer | null;
  sourceFileName: string | null;
  separatedStems: SeparatedStems | null;
  mixer: StemMixerState;
  activePresetId: StemMixPresetId | null;

  initEnvironment: () => Promise<void>;
  downloadModel: () => Promise<boolean>;
  cancelDownload: () => void;
  clearCachedModel: () => Promise<void>;
  loadLocalModel: (file: File) => Promise<void>;
  clearLocalModel: () => void;

  separateTrack: (
    buffer: AudioBuffer,
    originalBuffer: AudioBuffer | null,
    fileName: string | null,
  ) => Promise<boolean>;
  cancelSeparation: () => void;

  setStemGain: (stem: StemName, gain: number) => void;
  toggleStemMute: (stem: StemName) => void;
  toggleStemSolo: (stem: StemName) => void;
  applyMixPreset: (presetId: StemMixPresetId) => void;
  resetMixer: () => void;
  clearStems: () => void;
  clearError: () => void;
}

/**
 * Zustand store managing on-demand AI model caching, WebGPU/WASM stem separation jobs,
 * and the 4-stem Nightcore mixer state.
 */
export const useStemStore = create<StemState>()((set, get) => ({
  accelerator: null,
  isCacheSupported: true,
  isModelCached: false,
  cachedModelSizeBytes: null,
  localModelName: null,
  localModelBuffer: null,

  isDownloadingModel: false,
  downloadProgress: 0,
  downloadLoadedBytes: 0,
  downloadTotalBytes: null,

  isSeparating: false,
  separationStage: null,
  separationProgress: 0,
  separationMessage: '',
  error: null,

  sourceTrackRef: null,
  sourceFileName: null,
  separatedStems: null,
  mixer: createDefaultStemMixerState(),
  activePresetId: 'full',

  initEnvironment: async () => {
    const [accelerator, cacheInfo] = await Promise.all([
      detectAiAccelerator(),
      getCachedModelInfo(DEFAULT_HTDEMUCS_MODEL_URL),
    ]);
    set({
      accelerator,
      isCacheSupported: cacheInfo.supported,
      isModelCached: cacheInfo.cached,
      cachedModelSizeBytes: cacheInfo.sizeBytes,
    });
  },

  downloadModel: async () => {
    if (get().isDownloadingModel || get().isSeparating) {
      return false;
    }

    const controller = new AbortController();
    downloadAbortController = controller;

    set({
      isDownloadingModel: true,
      downloadProgress: 0,
      downloadLoadedBytes: 0,
      downloadTotalBytes: null,
      error: null,
    });

    try {
      const result = await downloadAndCacheStemModel(DEFAULT_HTDEMUCS_MODEL_URL, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (controller.signal.aborted) {
            return;
          }
          set({
            downloadProgress: progress.progress,
            downloadLoadedBytes: progress.loadedBytes,
            downloadTotalBytes: progress.totalBytes,
          });
        },
      });
      if (controller.signal.aborted) {
        set({
          isDownloadingModel: false,
          downloadProgress: 0,
          downloadLoadedBytes: 0,
          downloadTotalBytes: null,
        });
        return false;
      }
      cacheMutationGeneration += 1;
      set({
        isDownloadingModel: false,
        downloadProgress: 1,
        downloadLoadedBytes: result.buffer.byteLength,
        downloadTotalBytes: result.buffer.byteLength,
        isModelCached: result.cached,
        cachedModelSizeBytes: result.cached ? result.buffer.byteLength : null,
        error: result.cached
          ? null
          : 'Model downloaded, but browser storage could not cache it for offline reuse.',
      });
      return true;
    } catch (error) {
      if (isAbortError(error)) {
        set({
          isDownloadingModel: false,
          downloadProgress: 0,
          downloadLoadedBytes: 0,
          downloadTotalBytes: null,
        });
        return false;
      }
      set({
        isDownloadingModel: false,
        downloadProgress: 0,
        error: error instanceof Error ? error.message : 'Failed to download AI model.',
      });
      return false;
    } finally {
      if (downloadAbortController === controller) {
        downloadAbortController = null;
      }
    }
  },

  cancelDownload: () => {
    downloadAbortController?.abort();
    downloadAbortController = null;
  },

  clearCachedModel: async () => {
    if (get().isDownloadingModel || get().isSeparating) {
      return;
    }
    cacheMutationGeneration += 1;
    const deleted = await deleteCachedStemModel(DEFAULT_HTDEMUCS_MODEL_URL);
    if (deleted) {
      set({
        isModelCached: false,
        cachedModelSizeBytes: null,
      });
    } else {
      const info = await getCachedModelInfo(DEFAULT_HTDEMUCS_MODEL_URL);
      set({
        isCacheSupported: info.supported,
        isModelCached: info.cached,
        cachedModelSizeBytes: info.sizeBytes,
      });
    }
  },

  loadLocalModel: async (file: File) => {
    set({ error: null });
    try {
      const buffer = await readLocalOnnxFile(file);
      set({
        localModelName: file.name,
        localModelBuffer: buffer,
        error: null,
      });
    } catch (error) {
      set({
        error: error instanceof Error ? error.message : 'Failed to load local .onnx model.',
      });
    }
  },

  clearLocalModel: () => {
    set({
      localModelName: null,
      localModelBuffer: null,
    });
  },

  separateTrack: async (buffer, originalBuffer, fileName) => {
    if (get().isSeparating || get().isDownloadingModel) {
      return false;
    }

    const sourceRef = originalBuffer ?? buffer;
    const controller = new AbortController();
    separationAbortController = controller;

    set({
      isSeparating: true,
      separationStage: 'resampling',
      separationProgress: 0.02,
      separationMessage: 'Preparing 44.1 kHz stereo audio…',
      error: null,
    });

    try {
      const result = await separateAudioStems(sourceRef, {
        modelBuffer: get().localModelBuffer ?? undefined,
        signal: controller.signal,
        onProgress: (p) => {
          if (controller.signal.aborted) {
            return;
          }
          set({
            separationStage: p.stage,
            separationProgress: p.progress,
            separationMessage: p.message,
          });
        },
      });

      if (controller.signal.aborted) {
        set({
          isSeparating: false,
          separationStage: null,
          separationProgress: 0,
          separationMessage: '',
        });
        return false;
      }

      const cacheUpdate =
        result.modelCached === true
          ? { isModelCached: true }
          : {};

      set({
        ...cacheUpdate,
        accelerator: result.accelerator,
        isSeparating: false,
        separationStage: null,
        separationProgress: 1,
        separationMessage: '',
        sourceTrackRef: sourceRef,
        sourceFileName: fileName,
        separatedStems: result.stems,
        mixer: createDefaultStemMixerState(),
        activePresetId: 'full',
      });

      if (result.modelCached === true && get().cachedModelSizeBytes === null) {
        const expectedGeneration = cacheMutationGeneration;
        void getCachedModelInfo(DEFAULT_HTDEMUCS_MODEL_URL).then((info) => {
          if (cacheMutationGeneration !== expectedGeneration) {
            return;
          }
          set({
            isCacheSupported: info.supported,
            isModelCached: info.cached,
            cachedModelSizeBytes: info.sizeBytes,
          });
        });
      }

      return true;
    } catch (error) {
      if (isAbortError(error)) {
        set({
          isSeparating: false,
          separationStage: null,
          separationProgress: 0,
          separationMessage: '',
        });
        return false;
      }
      set({
        isSeparating: false,
        separationStage: null,
        separationProgress: 0,
        separationMessage: '',
        error: error instanceof Error ? error.message : 'AI stem separation failed.',
      });
      return false;
    } finally {
      if (separationAbortController === controller) {
        separationAbortController = null;
      }
    }
  },

  cancelSeparation: () => {
    separationAbortController?.abort();
    separationAbortController = null;
  },

  setStemGain: (stem, gain) => {
    const safeGain = clampStemGain(gain);
    set((state) => ({
      activePresetId: null,
      mixer: {
        ...state.mixer,
        [stem]: {
          ...state.mixer[stem],
          gain: safeGain,
        },
      },
    }));
  },

  toggleStemMute: (stem) => {
    set((state) => {
      const current = state.mixer[stem];
      const nextMuted = !current.muted;
      return {
        activePresetId: null,
        mixer: {
          ...state.mixer,
          [stem]: {
            ...current,
            muted: nextMuted,
            solo: nextMuted ? false : current.solo,
          },
        },
      };
    });
  },

  toggleStemSolo: (stem) => {
    set((state) => {
      const current = state.mixer[stem];
      const nextSolo = !current.solo;
      return {
        activePresetId: null,
        mixer: {
          ...state.mixer,
          [stem]: {
            ...current,
            solo: nextSolo,
            muted: nextSolo ? false : current.muted,
          },
        },
      };
    });
  },

  applyMixPreset: (presetId) => {
    set({
      activePresetId: presetId,
      mixer: getStemMixerPresetState(presetId),
    });
  },

  resetMixer: () => {
    set({
      activePresetId: 'full',
      mixer: createDefaultStemMixerState(),
    });
  },

  clearStems: () => {
    set({
      sourceTrackRef: null,
      sourceFileName: null,
      separatedStems: null,
      mixer: createDefaultStemMixerState(),
      activePresetId: 'full',
    });
  },

  clearError: () => set({ error: null }),
}));
