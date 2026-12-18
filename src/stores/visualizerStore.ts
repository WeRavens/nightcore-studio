import { create } from 'zustand';
import type {
  VisualizerColorScheme,
  VisualizerConfig,
  VisualizerMode,
} from '../types/studio';

export interface VisualizerStateConfig extends VisualizerConfig {
  artworkUrl: string | null;
  artworkBlob: Blob | null;
}

export interface VisualizerState {
  config: VisualizerStateConfig;
  setMode: (mode: VisualizerMode) => void;
  setColorScheme: (colorScheme: VisualizerColorScheme) => void;
  setDimPercent: (dimPercent: number) => void;
  setBlurPx: (blurPx: number) => void;
  setBeatZoom: (beatZoom: boolean) => void;
  setArtwork: (blob: Blob | null) => void;
  setConfig: (partial: Partial<VisualizerStateConfig>) => void;
  resetConfig: () => void;
}

const DEFAULT_VISUALIZER_CONFIG: VisualizerStateConfig = {
  mode: 'spectrum',
  colorScheme: 'electric-blue',
  artworkUrl: null,
  artworkBlob: null,
  dimPercent: 35,
  blurPx: 4,
  beatZoom: true,
};

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function revokeBlobUrl(url: string | null): void {
  if (
    url &&
    url.startsWith('blob:') &&
    typeof URL !== 'undefined' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    URL.revokeObjectURL(url);
  }
}

function createBlobUrl(blob: Blob | null): string | null {
  if (
    blob &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    return URL.createObjectURL(blob);
  }
  return null;
}

/** Reactive audio visualizer configuration and cover-artwork backdrop state. */
export const useVisualizerStore = create<VisualizerState>()((set, get) => ({
  config: { ...DEFAULT_VISUALIZER_CONFIG },

  setMode: (mode) =>
    set((state) => ({
      config: { ...state.config, mode },
    })),

  setColorScheme: (colorScheme) =>
    set((state) => ({
      config: { ...state.config, colorScheme },
    })),

  setDimPercent: (dimPercent) =>
    set((state) => ({
      config: {
        ...state.config,
        dimPercent: clampNumber(dimPercent, 0, 100, state.config.dimPercent),
      },
    })),

  setBlurPx: (blurPx) =>
    set((state) => ({
      config: {
        ...state.config,
        blurPx: clampNumber(blurPx, 0, 40, state.config.blurPx),
      },
    })),

  setBeatZoom: (beatZoom) =>
    set((state) => ({
      config: { ...state.config, beatZoom: Boolean(beatZoom) },
    })),

  setArtwork: (blob) => {
    const prevUrl = get().config.artworkUrl;
    revokeBlobUrl(prevUrl);
    const nextUrl = createBlobUrl(blob);
    set((state) => ({
      config: {
        ...state.config,
        artworkBlob: blob,
        artworkUrl: nextUrl,
      },
    }));
  },

  setConfig: (partial) => {
    const prev = get().config;
    let nextArtworkUrl = partial.artworkUrl !== undefined ? partial.artworkUrl : prev.artworkUrl;
    let nextArtworkBlob = partial.artworkBlob !== undefined ? partial.artworkBlob : prev.artworkBlob;

    if (partial.artworkBlob !== undefined && partial.artworkUrl === undefined) {
      revokeBlobUrl(prev.artworkUrl);
      nextArtworkUrl = createBlobUrl(partial.artworkBlob);
      nextArtworkBlob = partial.artworkBlob;
    }

    set({
      config: {
        ...prev,
        ...partial,
        dimPercent:
          partial.dimPercent !== undefined
            ? clampNumber(partial.dimPercent, 0, 100, prev.dimPercent)
            : prev.dimPercent,
        blurPx:
          partial.blurPx !== undefined
            ? clampNumber(partial.blurPx, 0, 40, prev.blurPx)
            : prev.blurPx,
        artworkUrl: nextArtworkUrl,
        artworkBlob: nextArtworkBlob,
      },
    });
  },

  resetConfig: () => {
    revokeBlobUrl(get().config.artworkUrl);
    set({ config: { ...DEFAULT_VISUALIZER_CONFIG } });
  },
}));
