import { create } from 'zustand';
import type { VideoConfig } from '../types/studio';

export interface VideoMakerState {
  config: VideoConfig;
  watermarkBlob: Blob | null;
  watermarkUrl: string | null;
  isRendering: boolean;
  renderProgress: number;
  setConfig: (partial: Partial<VideoConfig>) => void;
  replaceConfig: (config: VideoConfig) => void;
  setWatermark: (blob: Blob | null) => void;
  setRendering: (isRendering: boolean, progress?: number) => void;
  setRenderProgress: (progress: number) => void;
  resetConfig: () => void;
}

const DEFAULT_VIDEO_CONFIG: VideoConfig = {
  aspectRatio: '16:9',
  resolution: '1080p',
  fps: 30,
  title: '',
  subtitle: '',
  textPosition: 'bottom',
  particleEffect: 'none',
  particleIntensity: 60,
  lyricsText: '',
  lyricsSyncToSpeed: true,
  lyricsOffsetSec: 0,
  lyricsPosition: 'bottom',
  watermarkPosition: 'top-right',
  watermarkOpacity: 75,
  watermarkSizePercent: 12,
};

function clampRange(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function clampProgress(progress: number): number {
  return clampRange(progress, 0, 100, 0);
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
  if (blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return URL.createObjectURL(blob);
  }
  return null;
}

/** Video Maker export configuration and offline render progress state. */
export const useVideoMakerStore = create<VideoMakerState>()((set, get) => ({
  config: { ...DEFAULT_VIDEO_CONFIG },
  watermarkBlob: null,
  watermarkUrl: null,
  isRendering: false,
  renderProgress: 0,

  setConfig: (partial) =>
    set((state) => {
      const next: VideoConfig = { ...state.config, ...partial };
      if (partial.particleIntensity !== undefined) {
        next.particleIntensity = clampRange(partial.particleIntensity, 0, 100, 60);
      }
      if (partial.lyricsOffsetSec !== undefined) {
        next.lyricsOffsetSec = clampRange(partial.lyricsOffsetSec, -5, 5, 0);
      }
      if (partial.watermarkOpacity !== undefined) {
        next.watermarkOpacity = clampRange(partial.watermarkOpacity, 10, 100, 75);
      }
      if (partial.watermarkSizePercent !== undefined) {
        next.watermarkSizePercent = clampRange(partial.watermarkSizePercent, 5, 25, 12);
      }
      return { config: next };
    }),

  replaceConfig: (config) => {
    const next: VideoConfig = {
      ...DEFAULT_VIDEO_CONFIG,
      ...config,
      particleEffect: config.particleEffect ?? DEFAULT_VIDEO_CONFIG.particleEffect,
      particleIntensity: clampRange(
        config.particleIntensity ?? DEFAULT_VIDEO_CONFIG.particleIntensity ?? 60,
        0,
        100,
        60,
      ),
      lyricsText: config.lyricsText ?? DEFAULT_VIDEO_CONFIG.lyricsText,
      lyricsSyncToSpeed: config.lyricsSyncToSpeed ?? DEFAULT_VIDEO_CONFIG.lyricsSyncToSpeed,
      lyricsOffsetSec: clampRange(
        config.lyricsOffsetSec ?? DEFAULT_VIDEO_CONFIG.lyricsOffsetSec ?? 0,
        -5,
        5,
        0,
      ),
      lyricsPosition: config.lyricsPosition ?? DEFAULT_VIDEO_CONFIG.lyricsPosition,
      watermarkPosition: (
        ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
      ).includes(config.watermarkPosition as NonNullable<VideoConfig['watermarkPosition']>)
        ? config.watermarkPosition
        : DEFAULT_VIDEO_CONFIG.watermarkPosition,
      watermarkOpacity: clampRange(
        config.watermarkOpacity ?? DEFAULT_VIDEO_CONFIG.watermarkOpacity ?? 75,
        10,
        100,
        75,
      ),
      watermarkSizePercent: clampRange(
        config.watermarkSizePercent ?? DEFAULT_VIDEO_CONFIG.watermarkSizePercent ?? 12,
        5,
        25,
        12,
      ),
    };
    set({ config: next });
  },

  setWatermark: (blob) => {
    const prevUrl = get().watermarkUrl;
    revokeBlobUrl(prevUrl);
    const nextUrl = createBlobUrl(blob);
    set({
      watermarkBlob: blob,
      watermarkUrl: nextUrl,
    });
  },

  setRendering: (isRendering, progress) =>
    set((state) => ({
      isRendering: Boolean(isRendering),
      renderProgress:
        progress !== undefined ? clampProgress(progress) : state.renderProgress,
    })),

  setRenderProgress: (progress) =>
    set({ renderProgress: clampProgress(progress) }),

  resetConfig: () => {
    revokeBlobUrl(get().watermarkUrl);
    set({
      config: { ...DEFAULT_VIDEO_CONFIG },
      watermarkBlob: null,
      watermarkUrl: null,
      isRendering: false,
      renderProgress: 0,
    });
  },
}));
