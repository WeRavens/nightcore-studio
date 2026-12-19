import { create } from 'zustand';
import type { VideoConfig } from '../types/studio';

export interface VideoMakerState {
  config: VideoConfig;
  isRendering: boolean;
  renderProgress: number;
  setConfig: (partial: Partial<VideoConfig>) => void;
  replaceConfig: (config: VideoConfig) => void;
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

/** Video Maker export configuration and offline render progress state. */
export const useVideoMakerStore = create<VideoMakerState>()((set) => ({
  config: { ...DEFAULT_VIDEO_CONFIG },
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
    };
    set({ config: next });
  },

  setRendering: (isRendering, progress) =>
    set((state) => ({
      isRendering: Boolean(isRendering),
      renderProgress:
        progress !== undefined ? clampProgress(progress) : state.renderProgress,
    })),

  setRenderProgress: (progress) =>
    set({ renderProgress: clampProgress(progress) }),

  resetConfig: () =>
    set({
      config: { ...DEFAULT_VIDEO_CONFIG },
      isRendering: false,
      renderProgress: 0,
    }),
}));
