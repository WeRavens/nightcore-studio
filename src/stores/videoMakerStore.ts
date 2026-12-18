import { create } from 'zustand';
import type { VideoConfig } from '../types/studio';

export interface VideoMakerState {
  config: VideoConfig;
  isRendering: boolean;
  renderProgress: number;
  setConfig: (partial: Partial<VideoConfig>) => void;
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
};

function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 0;
  }
  return Math.min(100, Math.max(0, progress));
}

/** Video Maker export configuration and offline render progress state. */
export const useVideoMakerStore = create<VideoMakerState>()((set) => ({
  config: { ...DEFAULT_VIDEO_CONFIG },
  isRendering: false,
  renderProgress: 0,

  setConfig: (partial) =>
    set((state) => ({
      config: { ...state.config, ...partial },
    })),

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
