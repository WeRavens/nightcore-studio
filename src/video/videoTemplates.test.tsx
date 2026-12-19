// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoSettingsPanel } from '../components/video/VideoSettingsPanel';
import { useUiStore } from '../stores/uiStore';
import { useVideoMakerStore } from '../stores/videoMakerStore';
import { useVisualizerStore } from '../stores/visualizerStore';
import {
  applyVideoTemplate,
  detectActiveVideoTemplate,
  VIDEO_TEMPLATES,
} from './videoTemplates';

describe('videoTemplates', () => {
  beforeEach(() => {
    useVideoMakerStore.getState().resetConfig();
    useVisualizerStore.getState().resetConfig();
    useUiStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it('applies each template while preserving title, subtitle, lyrics, and artwork', () => {
    const artworkBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const currentVideo = {
      ...useVideoMakerStore.getState().config,
      title: 'My Custom Title',
      subtitle: 'Remix Artist',
      lyricsText: '[00:01.00] Hello world',
      lyricsSyncToSpeed: false,
      lyricsOffsetSec: 1.5,
    };
    const currentVisualizer = {
      ...useVisualizerStore.getState().config,
      artworkUrl: 'blob:existing-art',
      artworkBlob,
    };

    for (const template of VIDEO_TEMPLATES) {
      const result = applyVideoTemplate(template.id, currentVideo, currentVisualizer);
      expect(result.videoConfig.aspectRatio).toBe(template.video.aspectRatio);
      expect(result.videoConfig.fps).toBe(template.video.fps);
      expect(result.videoConfig.particleEffect).toBe(template.video.particleEffect);
      expect(result.videoConfig.title).toBe('My Custom Title');
      expect(result.videoConfig.subtitle).toBe('Remix Artist');
      expect(result.videoConfig.lyricsText).toBe('[00:01.00] Hello world');
      expect(result.videoConfig.lyricsSyncToSpeed).toBe(false);
      expect(result.videoConfig.lyricsOffsetSec).toBe(1.5);

      expect(result.visualizerConfig.mode).toBe(template.visualizer.mode);
      expect(result.visualizerConfig.colorScheme).toBe(template.visualizer.colorScheme);
      expect(result.visualizerConfig.artworkUrl).toBe('blob:existing-art');
      expect(result.visualizerConfig.artworkBlob).toBe(artworkBlob);

      expect(detectActiveVideoTemplate(result.videoConfig, result.visualizerConfig)).toBe(
        template.id,
      );
    }
  });

  it('applies Quick Templates from VideoSettingsPanel and shows toast', () => {
    useVideoMakerStore.getState().setConfig({
      title: 'Keep Me',
      lyricsText: '[00:02.00] Lyric line',
    });

    render(
      <VideoSettingsPanel
        strategy="webcodecs-mp4"
        saveToLibrary={true}
        onToggleSaveToLibrary={vi.fn()}
        onRenderVideo={vi.fn()}
        onCancelRender={vi.fn()}
        renderStage={null}
        estimatedRemainingSeconds={null}
        errorMessage={null}
      />,
    );

    const group = screen.getByRole('group', { name: /video maker quick templates/i });
    const tiktokBtn = within(group).getByRole('button', { name: /tiktok vertical lyrics/i });
    fireEvent.click(tiktokBtn);

    expect(useVideoMakerStore.getState().config.aspectRatio).toBe('9:16');
    expect(useVideoMakerStore.getState().config.fps).toBe(60);
    expect(useVideoMakerStore.getState().config.title).toBe('Keep Me');
    expect(useVideoMakerStore.getState().config.lyricsText).toBe('[00:02.00] Lyric line');
    expect(useVisualizerStore.getState().config.mode).toBe('bars');
    expect(useVisualizerStore.getState().config.colorScheme).toBe('dual-glow');
    expect(tiktokBtn).toHaveAttribute('aria-pressed', 'true');
    expect(useUiStore.getState().toasts.some((t) => t.message.includes('TikTok Vertical Lyrics'))).toBe(
      true,
    );
  });
});
