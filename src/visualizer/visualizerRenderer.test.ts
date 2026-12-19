// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type {
  ParticleEffect,
  VisualizerColorScheme,
  VisualizerConfig,
  VisualizerMode,
} from '../types/studio';
import { VisualizerRenderer, type VisualizerFrameInput } from './visualizerRenderer';
import { drawParticleLayer } from './particleLayer';

interface RecordedCanvasMock {
  ctx: CanvasRenderingContext2D;
  colorsUsed: string[];
  fillTextCalls: Array<{ text: string; x: number; y: number; maxWidth?: number }>;
  callLog: string[];
  drawImageCalls: number;
  filterHistory: string[];
  saveDepth: () => number;
}

function createMockCanvasContext(): RecordedCanvasMock {
  const colorsUsed: string[] = [];
  const fillTextCalls: Array<{ text: string; x: number; y: number; maxWidth?: number }> = [];
  const callLog: string[] = [];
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
        callLog.push(`stop:${offset}:${color}`);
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
      callLog.push('save');
    }),
    restore: vi.fn(() => {
      restoreCount++;
      callLog.push('restore');
    }),
    translate: vi.fn((x: number, y: number) => {
      assertFiniteNumbers(x, y);
      callLog.push(`translate:${x}:${y}`);
    }),
    scale: vi.fn((x: number, y: number) => assertFiniteNumbers(x, y)),
    rotate: vi.fn((angle: number) => assertFiniteNumbers(angle)),
    beginPath: vi.fn(() => callLog.push('beginPath')),
    closePath: vi.fn(() => callLog.push('closePath')),
    moveTo: vi.fn((x: number, y: number) => {
      assertFiniteNumbers(x, y);
      callLog.push(`moveTo:${x}:${y}`);
    }),
    lineTo: vi.fn((x: number, y: number) => {
      assertFiniteNumbers(x, y);
      callLog.push(`lineTo:${x}:${y}`);
    }),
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
      callLog.push(`arc:${x}:${y}:${r}:${start}:${end}`);
    }),
    rect: vi.fn((x: number, y: number, w: number, h: number) =>
      assertFiniteNumbers(x, y, w, h),
    ),
    // Deliberately omit roundRect on some calls or include it? Include as a function to verify safe invocation,
    // and we also test without roundRect in a dedicated test.
    roundRect: vi.fn((x: number, y: number, w: number, h: number) => {
      assertFiniteNumbers(x, y, w, h);
      callLog.push(`roundRect:${x}:${y}:${w}:${h}`);
    }),
    clip: vi.fn(),
    fill: vi.fn(() => callLog.push('fill')),
    stroke: vi.fn(() => callLog.push('stroke')),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      assertFiniteNumbers(x, y, w, h);
      callLog.push(`fillRect:${x}:${y}:${w}:${h}`);
    }),
    clearRect: vi.fn((x: number, y: number, w: number, h: number) =>
      assertFiniteNumbers(x, y, w, h),
    ),
    fillText: vi.fn((text: string, x: number, y: number, maxWidth?: number) => {
      assertFiniteNumbers(x, y);
      fillTextCalls.push({ text, x, y, maxWidth });
      callLog.push(`fillText:${text}:${x}:${y}`);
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
      if (typeof val === 'string') {
        callLog.push(`fillStyle:${val}`);
      }
    },
    get strokeStyle() {
      return currentStrokeStyle;
    },
    set strokeStyle(val: string | CanvasGradient | CanvasPattern) {
      currentStrokeStyle = val;
      recordColor(val);
      if (typeof val === 'string') {
        callLog.push(`strokeStyle:${val}`);
      }
    },
    get shadowColor() {
      return currentShadowColor;
    },
    set shadowColor(val: string) {
      currentShadowColor = val;
      recordColor(val);
      callLog.push(`shadowColor:${val}`);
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
    callLog,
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

  it('renders rain, snow, and sparks particles deterministically without purple colors', () => {
    const freq = new Uint8Array(1024).fill(180);
    const wave = new Uint8Array(2048).fill(160);
    const purpleHexPattern = /#(a855f7|9333ea|7e22ce|8b5cf6|c084fc|d946ef|6366f1|4f46e5|a78bfa|7c3aed)/i;
    const effects: ParticleEffect[] = ['rain', 'snow', 'sparks'];

    const baselineMock = createMockCanvasContext();
    new VisualizerRenderer().renderFrame(baselineMock.ctx, {
      width: 1280,
      height: 720,
      frequencyData: freq,
      timeDomainData: wave,
      config: makeConfig({ mode: 'spectrum', colorScheme: 'dual-glow' }),
      timeSeconds: 3.4,
      particleEffect: 'none',
      particleIntensity: 80,
    });

    for (const effect of effects) {
      const firstMock = createMockCanvasContext();
      const secondMock = createMockCanvasContext();
      const frameInput: VisualizerFrameInput = {
        width: 1280,
        height: 720,
        frequencyData: freq,
        timeDomainData: wave,
        config: makeConfig({ mode: 'spectrum', colorScheme: 'dual-glow' }),
        timeSeconds: 3.4,
        particleEffect: effect,
        particleIntensity: 80,
      };

      expect(() => new VisualizerRenderer().renderFrame(firstMock.ctx, frameInput)).not.toThrow();
      expect(() => new VisualizerRenderer().renderFrame(secondMock.ctx, frameInput)).not.toThrow();

      expect(firstMock.saveDepth()).toBe(0);
      expect(secondMock.saveDepth()).toBe(0);
      expect(firstMock.callLog.length).toBeGreaterThan(baselineMock.callLog.length);
      expect(firstMock.callLog).toEqual(secondMock.callLog);

      for (const color of firstMock.colorsUsed) {
        expect(color).not.toMatch(purpleHexPattern);
      }
    }

    // Zero intensity should match 'none'.
    const zeroIntensityMock = createMockCanvasContext();
    new VisualizerRenderer().renderFrame(zeroIntensityMock.ctx, {
      width: 1280,
      height: 720,
      frequencyData: freq,
      timeDomainData: wave,
      config: makeConfig({ mode: 'spectrum', colorScheme: 'dual-glow' }),
      timeSeconds: 3.4,
      particleEffect: 'sparks',
      particleIntensity: 0,
    });
    expect(zeroIntensityMock.callLog).toEqual(baselineMock.callLog);
  });

  it('keeps shadowBlur at 0 for rain, snow, and sparks using two-pass halo rendering', () => {
    const effects: Array<'rain' | 'snow' | 'sparks'> = ['rain', 'snow', 'sparks'];
    for (const effect of effects) {
      const mock = createMockCanvasContext();
      let maxShadowBlur = 0;
      let shadowBlurVal = 8;
      Object.defineProperty(mock.ctx, 'shadowBlur', {
        get: () => shadowBlurVal,
        set: (value: number) => {
          shadowBlurVal = value;
          if (value > maxShadowBlur) {
            maxShadowBlur = value;
          }
        },
      });
      drawParticleLayer(mock.ctx, {
        width: 1280,
        height: 720,
        timeSeconds: 2.1,
        bassEnergy: 0.7,
        effect,
        intensity: 80,
        colorScheme: 'dual-glow',
      });
      expect(maxShadowBlur).toBe(0);
      expect(mock.ctx.shadowBlur).toBe(0);
      expect(mock.saveDepth()).toBe(0);
      expect(mock.callLog.length).toBeGreaterThan(0);
    }
  });

  it('renders multi-line activeLyric overlay cleanly on 16:9 and 9:16 with balanced save/restore and no purple colors', () => {
    const renderer = new VisualizerRenderer();
    const freq = new Uint8Array(1024).fill(150);
    const wave = new Uint8Array(2048).fill(150);
    const purpleHexPattern = /#(a855f7|9333ea|7e22ce|8b5cf6|c084fc|d946ef|6366f1|4f46e5|a78bfa|7c3aed)/i;

    const sizes: Array<{ width: number; height: number }> = [
      { width: 1280, height: 720 },
      { width: 720, height: 1280 },
    ];

    for (const { width, height } of sizes) {
      const mock = createMockCanvasContext();
      expect(() =>
        renderer.renderFrame(mock.ctx, {
          width,
          height,
          frequencyData: freq,
          timeDomainData: wave,
          config: makeConfig({ mode: 'circular', colorScheme: 'cyan-ice' }),
          title: 'Starlight Drive',
          subtitle: '165 BPM • 1.25x',
          textPosition: 'bottom',
          activeLyric: {
            currentText:
              'Running through the electric midnight sky\nChasing every neon echo as the rhythm starts to fly',
            nextText: 'We never slow down tonight',
            progress: 0.5,
          },
          lyricsPosition: 'bottom',
        }),
      ).not.toThrow();

      expect(mock.saveDepth()).toBe(0);
      for (const color of mock.colorsUsed) {
        expect(color).not.toMatch(purpleHexPattern);
      }

      const titleCall = mock.fillTextCalls.find((c) => c.text === 'Starlight Drive');
      const nextCall = mock.fillTextCalls.find((c) => c.text === 'We never slow down tonight');
      const lyricLineCalls = mock.fillTextCalls.filter(
        (c) =>
          c.text !== 'Starlight Drive' &&
          c.text !== '165 BPM • 1.25x' &&
          c.text !== 'We never slow down tonight',
      );

      expect(titleCall).toBeDefined();
      expect(nextCall).toBeDefined();
      expect(lyricLineCalls.length).toBeGreaterThanOrEqual(2);
      for (const line of lyricLineCalls) {
        expect(line.maxWidth).toBeLessThanOrEqual(width * 0.84);
      }
      // Next preview sits below active lyric lines, and the whole bottom lyrics pill clears the title block.
      expect(nextCall!.y).toBeGreaterThan(lyricLineCalls[lyricLineCalls.length - 1].y);
      expect(nextCall!.y).toBeLessThan(titleCall!.y);
    }

    // Verify top and center positions place lyrics above/around center respectively.
    const topMock = createMockCanvasContext();
    renderer.renderFrame(topMock.ctx, {
      width: 1280,
      height: 720,
      frequencyData: freq,
      timeDomainData: wave,
      config: makeConfig(),
      activeLyric: { currentText: 'Top Lyric Line' },
      lyricsPosition: 'top',
    });
    const topLyric = topMock.fillTextCalls.find((c) => c.text === 'Top Lyric Line');
    expect(topLyric).toBeDefined();
    expect(topLyric!.y).toBeLessThan(360);

    const centerMock = createMockCanvasContext();
    renderer.renderFrame(centerMock.ctx, {
      width: 1280,
      height: 720,
      frequencyData: freq,
      timeDomainData: wave,
      config: makeConfig(),
      activeLyric: { currentText: 'Center Lyric Line' },
      lyricsPosition: 'center',
    });
    const centerLyric = centerMock.fillTextCalls.find((c) => c.text === 'Center Lyric Line');
    expect(centerLyric).toBeDefined();
    expect(Math.abs(centerLyric!.y - 360)).toBeLessThan(40);
  });
});
