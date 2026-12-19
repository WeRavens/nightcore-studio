// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VideoSettingsPanel } from '../components/video/VideoSettingsPanel';
import { useUiStore } from '../stores/uiStore';
import { useVideoMakerStore } from '../stores/videoMakerStore';
import { useVisualizerStore } from '../stores/visualizerStore';
import { VisualizerRenderer } from '../visualizer/visualizerRenderer';
import { applyVideoTemplate } from './videoTemplates';

function createMockCanvasContext() {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    quadraticCurveTo: vi.fn(),
    drawImage: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    measureText: vi.fn(() => ({ width: 40 })),
    fillText: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    globalAlpha: 1,
    filter: 'none',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    shadowBlur: 0,
    shadowColor: '',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
}

describe('Watermark / Channel Logo Overlay', () => {
  beforeEach(() => {
    useVideoMakerStore.getState().resetConfig();
    useVisualizerStore.getState().resetConfig();
    useUiStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('draws watermark in the configured corner with preserved aspect ratio and opacity', () => {
    const ctx = createMockCanvasContext();
    const renderer = new VisualizerRenderer();
    const logo = { width: 200, height: 100, complete: true } as unknown as HTMLImageElement;

    renderer.renderFrame(ctx, {
      width: 1000,
      height: 500,
      frequencyData: new Uint8Array(64),
      timeDomainData: new Uint8Array(64).fill(128),
      config: useVisualizerStore.getState().config,
      watermark: logo,
      watermarkPosition: 'bottom-left',
      watermarkOpacity: 50,
      watermarkSizePercent: 20,
    });

    const drawCalls = (ctx.drawImage as ReturnType<typeof vi.fn>).mock.calls;
    expect(drawCalls.length).toBeGreaterThanOrEqual(1);
    const lastCall = drawCalls[drawCalls.length - 1];
    expect(lastCall[0]).toBe(logo);
    // 20% of 1000 = 200px wide, 2:1 aspect => 100px tall
    expect(lastCall[3]).toBeCloseTo(200, 1);
    expect(lastCall[4]).toBeCloseTo(100, 1);
    // bottom-left margin = max(16, 500 * 0.035 = 17.5)
    expect(lastCall[1]).toBeCloseTo(17.5, 1);
    expect(lastCall[2]).toBeCloseTo(500 - 100 - 17.5, 1);
  });

  it('preserves watermark config across 1-click Video Maker templates and revokes old object URLs', () => {
    const createSpy = vi.fn().mockReturnValueOnce('blob:logo-1').mockReturnValueOnce('blob:logo-2');
    const revokeSpy = vi.fn();
    const origCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const origRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createSpy });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeSpy });

    try {
      useVideoMakerStore.getState().setWatermark(new Blob(['a'], { type: 'image/png' }));
      expect(useVideoMakerStore.getState().watermarkUrl).toBe('blob:logo-1');
      useVideoMakerStore.getState().setWatermark(new Blob(['b'], { type: 'image/png' }));
      expect(revokeSpy).toHaveBeenCalledWith('blob:logo-1');
      expect(useVideoMakerStore.getState().watermarkUrl).toBe('blob:logo-2');
      expect(createSpy).toHaveBeenCalledTimes(2);
    } finally {
      if (origCreate) {
        Object.defineProperty(URL, 'createObjectURL', origCreate);
      } else {
        Reflect.deleteProperty(URL, 'createObjectURL');
      }
      if (origRevoke) {
        Object.defineProperty(URL, 'revokeObjectURL', origRevoke);
      } else {
        Reflect.deleteProperty(URL, 'revokeObjectURL');
      }
    }

    const applied = applyVideoTemplate(
      'slowed-rain',
      {
        ...useVideoMakerStore.getState().config,
        watermarkPosition: 'bottom-left',
        watermarkOpacity: 40,
        watermarkSizePercent: 18,
      },
      useVisualizerStore.getState().config,
    );
    expect(applied.videoConfig.watermarkPosition).toBe('bottom-left');
    expect(applied.videoConfig.watermarkOpacity).toBe(40);
    expect(applied.videoConfig.watermarkSizePercent).toBe(18);
  });

  it('switches corner position and rejects files larger than 5 MB in VideoSettingsPanel', () => {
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

    const posGroup = screen.getByRole('group', { name: /watermark position/i });
    fireEvent.click(within(posGroup).getByRole('button', { name: /bottom left/i }));
    expect(useVideoMakerStore.getState().config.watermarkPosition).toBe('bottom-left');

    const input = screen.getByLabelText(/upload channel logo watermark/i);
    const oversized = { name: 'huge.png', size: 6 * 1024 * 1024, type: 'image/png' } as File;
    fireEvent.change(input, { target: { files: [oversized] } });
    expect(useUiStore.getState().toasts.some((t) => t.message.includes('max 5 MB'))).toBe(true);
  });
});
