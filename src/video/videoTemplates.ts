import type { VisualizerStateConfig } from '../stores/visualizerStore';
import type { VideoConfig, VisualizerConfig } from '../types/studio';

export type VideoTemplateId =
  | 'classic-youtube'
  | 'tiktok-vertical-lyrics'
  | 'slowed-rain';

export interface VideoTemplateDefinition {
  id: VideoTemplateId;
  name: string;
  subtitle: string;
  badge: string;
  video: Pick<
    VideoConfig,
    | 'aspectRatio'
    | 'resolution'
    | 'fps'
    | 'textPosition'
    | 'particleEffect'
    | 'particleIntensity'
    | 'lyricsPosition'
  >;
  visualizer: VisualizerConfig;
}

export const VIDEO_TEMPLATES: ReadonlyArray<VideoTemplateDefinition> = [
  {
    id: 'classic-youtube',
    name: 'Classic YouTube',
    subtitle: 'Circular glow with soft sparks',
    badge: '16:9 · 30 fps',
    video: {
      aspectRatio: '16:9',
      resolution: '1080p',
      fps: 30,
      textPosition: 'bottom',
      particleEffect: 'sparks',
      particleIntensity: 45,
      lyricsPosition: 'bottom',
    },
    visualizer: {
      mode: 'circular',
      colorScheme: 'electric-blue',
      dimPercent: 35,
      blurPx: 4,
      beatZoom: true,
    },
  },
  {
    id: 'tiktok-vertical-lyrics',
    name: 'TikTok Vertical Lyrics',
    subtitle: 'Centered lyrics, 60fps dual bars',
    badge: '9:16 · 60 fps',
    video: {
      aspectRatio: '9:16',
      resolution: '1080p',
      fps: 60,
      textPosition: 'top',
      particleEffect: 'sparks',
      particleIntensity: 35,
      lyricsPosition: 'center',
    },
    visualizer: {
      mode: 'bars',
      colorScheme: 'dual-glow',
      dimPercent: 40,
      blurPx: 6,
      beatZoom: true,
    },
  },
  {
    id: 'slowed-rain',
    name: 'Slowed + Rain',
    subtitle: 'Moody cyan waveform with rain',
    badge: '16:9 · 30 fps',
    video: {
      aspectRatio: '16:9',
      resolution: '1080p',
      fps: 30,
      textPosition: 'bottom',
      particleEffect: 'rain',
      particleIntensity: 75,
      lyricsPosition: 'bottom',
    },
    visualizer: {
      mode: 'waveform',
      colorScheme: 'cyan-ice',
      dimPercent: 55,
      blurPx: 8,
      beatZoom: false,
    },
  },
];

export function getVideoTemplateById(
  id: VideoTemplateId,
): VideoTemplateDefinition | undefined {
  return VIDEO_TEMPLATES.find((template) => template.id === id);
}

/**
 * Applies a Video Maker template while strictly preserving user-supplied
 * title, subtitle, lyrics text/sync/offset, and cover artwork.
 */
export function applyVideoTemplate(
  templateId: VideoTemplateId,
  currentVideoConfig: VideoConfig,
  currentVisualizerConfig: VisualizerStateConfig,
): { videoConfig: VideoConfig; visualizerConfig: VisualizerStateConfig } {
  const template = getVideoTemplateById(templateId);
  if (!template) {
    return {
      videoConfig: { ...currentVideoConfig },
      visualizerConfig: { ...currentVisualizerConfig },
    };
  }

  return {
    videoConfig: {
      ...currentVideoConfig,
      ...template.video,
      title: currentVideoConfig.title,
      subtitle: currentVideoConfig.subtitle,
      lyricsText: currentVideoConfig.lyricsText,
      lyricsSyncToSpeed: currentVideoConfig.lyricsSyncToSpeed,
      lyricsOffsetSec: currentVideoConfig.lyricsOffsetSec,
      watermarkPosition: currentVideoConfig.watermarkPosition,
      watermarkOpacity: currentVideoConfig.watermarkOpacity,
      watermarkSizePercent: currentVideoConfig.watermarkSizePercent,
    },
    visualizerConfig: {
      ...currentVisualizerConfig,
      ...template.visualizer,
      artworkUrl: currentVisualizerConfig.artworkUrl,
      artworkBlob: currentVisualizerConfig.artworkBlob,
    },
  };
}

/**
 * Returns the matching template ID when current video & visualizer settings
 * align with one of the built-in Quick Templates, or `null` otherwise.
 */
export function detectActiveVideoTemplate(
  videoConfig: VideoConfig,
  visualizerConfig: VisualizerConfig,
): VideoTemplateId | null {
  for (const template of VIDEO_TEMPLATES) {
    const v = template.video;
    const vis = template.visualizer;
    const videoMatches =
      videoConfig.aspectRatio === v.aspectRatio &&
      videoConfig.resolution === v.resolution &&
      videoConfig.fps === v.fps &&
      videoConfig.textPosition === v.textPosition &&
      (videoConfig.particleEffect ?? 'none') === v.particleEffect &&
      (videoConfig.particleIntensity ?? 60) === v.particleIntensity &&
      (videoConfig.lyricsPosition ?? 'bottom') === v.lyricsPosition;
    const visMatches =
      visualizerConfig.mode === vis.mode &&
      visualizerConfig.colorScheme === vis.colorScheme &&
      visualizerConfig.dimPercent === vis.dimPercent &&
      visualizerConfig.blurPx === vis.blurPx &&
      visualizerConfig.beatZoom === vis.beatZoom;
    if (videoMatches && visMatches) {
      return template.id;
    }
  }
  return null;
}
