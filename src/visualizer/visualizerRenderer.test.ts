// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type {
  VisualizerColorScheme,
  VisualizerConfig,
  VisualizerMode,
} from '../types/studio';
import { VisualizerRenderer, type VisualizerFrameInput } from './visualizerRenderer';

interface RecordedCanvasMock {
  ctx: CanvasRenderingContext2D;
  colorsUsed: string[];
  fillTextCalls: Array<{ text: string; x: number; y: number; maxWidth?: number }>;
  drawImageCalls: number;
  filterHistory: string[];
  saveDepth: () => number;
}

function createMockCanvasContext(): RecordedCanvasMock {
  const colorsUsed: string[] = [];
  const fillTextCalls: Array<{ text: string; x: number; y: number; maxWidth?: number }> = [];
  const filterHistory: string[] = [];
  let drawImageCalls = 0;
  let saveCount = 0;
  let restoreCount = 0;

  let currentFillStyle: string | CanvasGradient | CanvasPattern = '#000000';
  let currentStrokeStyle: string | CanvasGradient | CanvasPattern = '#000000';
  let currentShadowColor = 'rgba(0, 0, 0, 0)';
  let currentFilter = 'none';

  const recordColor = (value: unknown) => {
    if (typeof value === 'string') {
      colorsUsed.push(value);
    }
  };

  const makeGradient = () => {
    const gradient = {
      addColorStop: vi.fn((offset: number, color: string) => {
        if (offset < 0 || offset > 1 || !Number.isFinite(offset)) {
          throw new RangeError(`Gradient offset out of range: ${offset}`);
        }
        recordColor(color);
      }),
    };
    return gradient as unknown as CanvasGradient;
  };

  const assertFiniteNumbers = (...nums: number[]) => {
    for (const n of nums) {
      if (!Number.isFinite(n)) {
        throw new Error(`Non-finite canvas coordinate/dimension detected: ${n}`);
      }
    }
  };

  const mock = {
    save: vi.fn(() => {
      saveCount++;
    }),
    restore: vi.fn(() => {
      restoreCount++;
    }),
    translate: vi.fn((x: number, y: number) => assertFiniteNumbers(x, y)),
    scale: vi.fn((x: number, y: number) => assertFiniteNumbers(x, y)),
    rotate: vi.fn((angle: number) => assertFiniteNumbers(angle)),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn((x: number, y: number) => assertFiniteNumbers(x, y)),
    lineTo: vi.fn((x: number, y: number) => assertFiniteNumbers(x, y)),
    quadraticCurveTo: vi.fn((cpx: number, cpy: number, x: number, y: number) =>
      assertFiniteNumbers(cpx, cpy, x, y),
    ),
    bezierCurveTo: vi.fn(
      (cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number) =>
        assertFiniteNumbers(cp1x, cp1y, cp2x, cp2y, x, y),
    ),
    arc: vi.fn((x: number, y: number, r: number, start: number, end: number) => {
      assertFiniteNumbers(x, y, r, start, end);
      if (r < 0) {
        throw new RangeError(`Negative arc radius: ${r}`);
      }
    }),
    rect: vi.fn((x: number, y: number, w: number, h: number) =>
      assertFiniteNumbers(x, y, w, h),
    ),
    // Deliberately omit roundRect on some calls or include it? Include as a function to verify safe invocation,
    // and we also test without roundRect in a dedicated test.
    roundRect: vi.fn((x: number, y: number, w: number, h: number) =>
      assertFiniteNumbers(x, y, w, h),
    ),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) =>
      assertFiniteNumbers(x, y, w, h),
    ),
    clearRect: vi.fn((x: number, y: number, w: number, h: number) =>
      assertFiniteNumbers(x, y, w, h),
    ),
    fillText: vi.fn((text: string, x: number, y: number, maxWidth?: number) => {
      assertFiniteNumbers(x, y);
      fillTextCalls.push({ text, x, y, maxWidth });
    }),
    measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
    drawImage: vi.fn((_img: CanvasImageSource, ...args: number[]) => {
      assertFiniteNumbers(...args);
      drawImageCalls++;
    }),
    setLineDash: vi.fn(),
    createLinearGradient: vi.fn((x0: number, y0: number, x1: number, y1: number) => {
      assertFiniteNumbers(x0, y0, x1, y1);
      return makeGradient();
    }),
    createRadialGradient: vi.fn(
      (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
        assertFiniteNumbers(x0, y0, r0, x1, y1, r1);
        if (r0 < 0 || r1 < 0) {
          throw new RangeError(`Negative radial gradient radius: ${r0}, ${r1}`);
        }
        return makeGradient();
      },
    ),
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowBlur: 0,
    font: '16px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    get fillStyle() {
      return currentFillStyle;
    },
    set fillStyle(val: string | CanvasGradient | CanvasPattern) {
      currentFillStyle = val;
      recordColor(val);
    },
    get strokeStyle() {
      return currentStrokeStyle;
    },
    set strokeStyle(val: string | CanvasGradient | CanvasPattern) {
      currentStrokeStyle = val;
      recordColor(val);
    },
    get shadowColor() {
      return currentShadowColor;
    },
    set shadowColor(val: string) {
      currentShadowColor = val;
      recordColor(val);
    },
    get filter() {
      return currentFilter;
    },
    set filter(val: string) {
      currentFilter = val;
      filterHistory.push(val);
    },
  };

  return {
    ctx: mock as unknown as CanvasRenderingContext2D,
    colorsUsed,
    fillTextCalls,
    get drawImageCalls() {
      return drawImageCalls;
    },
    filterHistory,
    saveDepth: () => saveCount - restoreCount,
  };
}

const ALL_MODES: VisualizerMode[] = ['spectrum', 'bars', 'circular', 'beat', 'waveform'];
const ALL_SCHEMES: VisualizerColorScheme[] = ['electric-blue', 'cyan-ice', 'dual-glow'];

function makeConfig(overrides: Partial<VisualizerConfig> = {}): VisualizerConfig {
  return {
    mode: 'spectrum',
    colorScheme: 'electric-blue',
    dimPercent: 35,
    blurPx: 4,
    beatZoom: true,
    ...overrides,
  };
}

describe('VisualizerRenderer', () => {
  it('renders all 5 modes across all 3 color schemes without throwing and balances save/restore', () => {
    const renderer = new VisualizerRenderer();
    const freq = new Uint8Array(1024);
    const wave = new Uint8Array(2048);
    for (let i = 0; i < freq.length; i++) {
      freq[i] = Math.round(120 + 100 * Math.sin(i * 0.08));
    }
    for (let i = 0; i < wave.length; i++) {
      wave[i] = Math.round(128 + 90 * Math.sin(i * 0.12));
    }

    for (const mode of ALL_MODES) {
      for (const colorScheme of ALL_SCHEMES) {
        const mock = createMockCanvasContext();
        const input: VisualizerFrameInput = {
          width: 1280,
          height: 720,
          frequencyData: freq,
          timeDomainData: wave,
          config: makeConfig({ mode, colorScheme }),
          timeSeconds: 1.5,
          isPlaying: true,
        };

        expect(() => renderer.renderFrame(mock.ctx, input)).not.toThrow();
        expect(mock.saveDepth()).toBe(0);
      }
    }
  });

  it('handles zeroed, max-255, and empty frequencyData/timeDomainData cleanly', () => {
    const renderer = new VisualizerRenderer();
    const zeroFreq = new Uint8Array(1024);
    const zeroWave = new Uint8Array(2048).fill(128);
    const maxFreq = new Uint8Array(1024).fill(255);
    const maxWave = new Uint8Array(2048).fill(255);
    const emptyFreq = new Uint8Array(0);
    const emptyWave = new Uint8Array(0);

    for (const mode of ALL_MODES) {
      for (const [freq, wave] of [
        [zeroFreq, zeroWave],
        [maxFreq, maxWave],
        [emptyFreq, emptyWave],
      ] as const) {
        const mock = createMockCanvasContext();
        expect(() =>
          renderer.renderFrame(mock.ctx, {
            width: 720,
            height: 1280,
            frequencyData: freq,
            timeDomainData: wave,
            config: makeConfig({ mode, colorScheme: 'dual-glow' }),
            timeSeconds: 2.25,
          }),
        ).not.toThrow();
        expect(mock.saveDepth()).toBe(0);
      }
    }
  });

  it('renders optional title and subtitle overlay at top and bottom positions', () => {
    const renderer = new VisualizerRenderer();
    const freq = new Uint8Array(1024).fill(140);
    const wave = new Uint8Array(2048).fill(160);

    const topMock = createMockCanvasContext();
    renderer.renderFrame(topMock.ctx, {
      width: 1280,
      height: 720,
      frequencyData: freq,
      timeDomainData: wave,
      config: makeConfig({ mode: 'bars' }),
      title: 'Nightcore Moonlight',
      subtitle: '165 BPM • 1.25x',
      textPosition: 'top',
    });

    const bottomMock = createMockCanvasContext();
    renderer.renderFrame(bottomMock.ctx, {
      width: 1280,
      height: 720,
      frequencyData: freq,
      timeDomainData: wave,
      config: makeConfig({ mode: 'bars' }),
      title: 'Nightcore Moonlight',
      subtitle: '165 BPM • 1.25x',
      textPosition: 'bottom',
    });

    const topTitle = topMock.fillTextCalls.find((c) => c.text === 'Nightcore Moonlight');
    const topSub = topMock.fillTextCalls.find((c) => c.text === '165 BPM • 1.25x');
    const bottomTitle = bottomMock.fillTextCalls.find((c) => c.text === 'Nightcore Moonlight');
    const bottomSub = bottomMock.fillTextCalls.find((c) => c.text === '165 BPM • 1.25x');

    expect(topTitle).toBeDefined();
    expect(topSub).toBeDefined();
    expect(bottomTitle).toBeDefined();
    expect(bottomSub).toBeDefined();
    expect(topTitle!.y).toBeLessThan(360);
    expect(bottomTitle!.y).toBeGreaterThan(360);
  });

  it('draws cover art with blur, dim, and beatZoom without leaking filter state, and skips incomplete images', () => {
    const renderer = new VisualizerRenderer();
    const freq = new Uint8Array(1024).fill(220);
    const wave = new Uint8Array(2048).fill(200);

    const readyArtwork = {
      complete: true,
      naturalWidth: 1000,
      naturalHeight: 1000,
      width: 1000,
      height: 1000,
    } as unknown as HTMLImageElement;

    const mockReady = createMockCanvasContext();
    renderer.renderFrame(mockReady.ctx, {
      width: 1280,
      height: 720,
      frequencyData: freq,
      timeDomainData: wave,
      config: makeConfig({ mode: 'circular', blurPx: 8, dimPercent: 45, beatZoom: true }),
      artwork: readyArtwork,
    });

    expect(mockReady.drawImageCalls).toBeGreaterThanOrEqual(1);
    expect(mockReady.filterHistory.some((f) => f.includes('blur(8px)'))).toBe(true);
    expect(mockReady.ctx.filter).toBe('none');
    expect(mockReady.saveDepth()).toBe(0);

    const loadingArtwork = {
      complete: false,
      naturalWidth: 0,
      naturalHeight: 0,
    } as unknown as HTMLImageElement;

    const mockLoading = createMockCanvasContext();
    renderer.renderFrame(mockLoading.ctx, {
      width: 1280,
      height: 720,
      frequencyData: freq,
      timeDomainData: wave,
      config: makeConfig({ mode: 'circular' }),
      artwork: loadingArtwork,
    });

    expect(mockLoading.drawImageCalls).toBe(0);
    expect(mockLoading.saveDepth()).toBe(0);
  });

  it('works cleanly on minimal contexts without roundRect or setLineDash and ignores non-positive dimensions', () => {
    const renderer = new VisualizerRenderer();
    const mock = createMockCanvasContext();
    delete (mock.ctx as unknown as Record<string, unknown>).roundRect;
    delete (mock.ctx as unknown as Record<string, unknown>).setLineDash;

    expect(() =>
      renderer.renderFrame(mock.ctx, {
        width: 800,
        height: 450,
        frequencyData: new Uint8Array(1024).fill(180),
        timeDomainData: new Uint8Array(2048).fill(140),
        config: makeConfig({ mode: 'bars' }),
      }),
    ).not.toThrow();
    expect(mock.saveDepth()).toBe(0);

    expect(() =>
      renderer.renderFrame(mock.ctx, {
        width: 0,
        height: 0,
        frequencyData: new Uint8Array(1024),
        timeDomainData: new Uint8Array(2048),
        config: makeConfig(),
      }),
    ).not.toThrow();
  });

  it('uses only Deep Black / Navy / Electric Blue / Cyan colors (no purple hex)', () => {
    const renderer = new VisualizerRenderer();
    const freq = new Uint8Array(1024).fill(190);
    const wave = new Uint8Array(2048).fill(180);
    const purpleHexPattern = /#(a855f7|9333ea|7e22ce|8b5cf6|c084fc|d946ef|6366f1|4f46e5|a78bfa|7c3aed)/i;

    for (const mode of ALL_MODES) {
      for (const colorScheme of ALL_SCHEMES) {
        const mock = createMockCanvasContext();
        renderer.renderFrame(mock.ctx, {
          width: 1280,
          height: 720,
          frequencyData: freq,
          timeDomainData: wave,
          config: makeConfig({ mode, colorScheme }),
          title: 'Palette Check',
          subtitle: 'No Purple Allowed',
          textPosition: 'bottom',
        });

        expect(mock.colorsUsed.length).toBeGreaterThan(0);
        for (const color of mock.colorsUsed) {
          expect(color).not.toMatch(purpleHexPattern);
        }
      }
    }
  });
});
