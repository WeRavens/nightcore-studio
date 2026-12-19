// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as offlineRenderer from '../audio/offlineRenderer';
import { DEFAULT_EDITOR_PARAMS } from '../audio/presets';
import type { EditorParams, VideoConfig, VisualizerConfig } from '../types/studio';
import {
  detectVideoExportStrategy,
  getVideoDimensions,
  resolveWebCodecsConfigs,
} from './videoCapabilities';
import {
  exportMusicVideo,
  VideoExportCancelledError,
} from './videoExporter';

function createMockAudioBuffer(sampleRate = 44100, length = 4410): AudioBuffer {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    left[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.4;
    right[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.4;
  }

  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: 2,
    getChannelData: (ch: number) => (ch === 0 ? left : right),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

function createMockCanvasContext(): CanvasRenderingContext2D {
  const makeGradient = () => ({ addColorStop: vi.fn() });
  return {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    arc: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 50 })),
    drawImage: vi.fn(),
    setLineDash: vi.fn(),
    createLinearGradient: vi.fn(makeGradient),
    createRadialGradient: vi.fn(makeGradient),
    fillStyle: '#000000',
    strokeStyle: '#000000',
    shadowColor: 'rgba(0,0,0,0)',
    filter: 'none',
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowBlur: 0,
    font: '16px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
}

function makeParams(): EditorParams {
  return { ...DEFAULT_EDITOR_PARAMS, activePresetId: null };
}

function makeVisualizerConfig(overrides: Partial<VisualizerConfig> = {}): VisualizerConfig {
  return {
    mode: 'spectrum',
    colorScheme: 'electric-blue',
    dimPercent: 35,
    blurPx: 4,
    beatZoom: true,
    ...overrides,
  };
}

function makeVideoConfig(overrides: Partial<VideoConfig> = {}): VideoConfig {
  return {
    aspectRatio: '16:9',
    resolution: '720p',
    fps: 30,
    title: 'Nightcore Test',
    subtitle: '1.25x Speed',
    textPosition: 'bottom',
    ...overrides,
  };
}

function installWebCodecsMocks() {
  const videoFramesCreated: Array<{ close: ReturnType<typeof vi.fn>; timestamp: number }> = [];
  const audioDataCreated: Array<{ close: ReturnType<typeof vi.fn>; timestamp: number }> = [];
  const videoEncodersCreated: Array<{
    close: ReturnType<typeof vi.fn>;
    encode: ReturnType<typeof vi.fn>;
    flush: ReturnType<typeof vi.fn>;
    configure: ReturnType<typeof vi.fn>;
    state: string;
  }> = [];
  const audioEncodersCreated: Array<{
    close: ReturnType<typeof vi.fn>;
    encode: ReturnType<typeof vi.fn>;
    flush: ReturnType<typeof vi.fn>;
    configure: ReturnType<typeof vi.fn>;
    state: string;
  }> = [];

  class MockEncodedVideoChunk {
    readonly type: 'key' | 'delta';
    readonly timestamp: number;
    readonly duration: number;
    readonly byteLength: number;
    private readonly bytes: Uint8Array;

    constructor(init: { type: 'key' | 'delta'; timestamp: number; duration: number; data: Uint8Array }) {
      this.type = init.type;
      this.timestamp = init.timestamp;
      this.duration = init.duration;
      this.bytes = init.data;
      this.byteLength = init.data.byteLength;
    }

    copyTo(dest: ArrayBufferView | ArrayBuffer): void {
      const target =
        dest instanceof ArrayBuffer
          ? new Uint8Array(dest)
          : new Uint8Array(dest.buffer, dest.byteOffset, dest.byteLength);
      target.set(this.bytes);
    }
  }

  class MockEncodedAudioChunk {
    readonly type: 'key' | 'delta';
    readonly timestamp: number;
    readonly duration: number;
    readonly byteLength: number;
    private readonly bytes: Uint8Array;

    constructor(init: { type: 'key' | 'delta'; timestamp: number; duration: number; data: Uint8Array }) {
      this.type = init.type;
      this.timestamp = init.timestamp;
      this.duration = init.duration;
      this.bytes = init.data;
      this.byteLength = init.data.byteLength;
    }

    copyTo(dest: ArrayBufferView | ArrayBuffer): void {
      const target =
        dest instanceof ArrayBuffer
          ? new Uint8Array(dest)
          : new Uint8Array(dest.buffer, dest.byteOffset, dest.byteLength);
      target.set(this.bytes);
    }
  }

  class MockVideoFrame {
    readonly timestamp: number;
    readonly duration: number;
    readonly close = vi.fn();

    constructor(_source: unknown, init: { timestamp: number; duration?: number }) {
      this.timestamp = init.timestamp;
      this.duration = init.duration ?? 33333;
      videoFramesCreated.push(this);
    }
  }

  class MockAudioData {
    readonly timestamp: number;
    readonly numberOfFrames: number;
    readonly sampleRate: number;
    readonly close = vi.fn();

    constructor(init: { timestamp: number; numberOfFrames: number; sampleRate: number }) {
      this.timestamp = init.timestamp;
      this.numberOfFrames = init.numberOfFrames;
      this.sampleRate = init.sampleRate;
      audioDataCreated.push(this);
    }
  }

  class MockVideoEncoder {
    static isConfigSupported = vi.fn(async (config: VideoEncoderConfig) => ({
      supported: true,
      config,
    }));

    state = 'unconfigured';
    encodeQueueSize = 0;
    private readonly output: EncodedVideoChunkOutputCallback;
    private emittedDecoderConfig = false;

    readonly configure = vi.fn((_config: VideoEncoderConfig) => {
      this.state = 'configured';
    });

    protected emitVideo(
      frame: { timestamp: number; duration: number },
      options?: VideoEncoderEncodeOptions,
    ): void {
      const chunk = new MockEncodedVideoChunk({
        type: options?.keyFrame ? 'key' : 'delta',
        timestamp: frame.timestamp,
        duration: frame.duration,
        data: new Uint8Array([0x00, 0x00, 0x00, 0x02, 0x65, 0x88]),
      }) as unknown as EncodedVideoChunk;

      const meta: EncodedVideoChunkMetadata | undefined = !this.emittedDecoderConfig
        ? {
            decoderConfig: {
              codec: 'avc1.42001f',
              description: new Uint8Array([
                0x01, 0x42, 0x00, 0x1f, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x42, 0x00, 0x1f, 0x01, 0x00,
                0x02, 0x68, 0xce,
              ]),
            },
          }
        : undefined;
      this.emittedDecoderConfig = true;
      this.output(chunk, meta);
    }

    readonly encode = vi.fn(
      (
        frame: { timestamp: number; duration: number },
        options?: VideoEncoderEncodeOptions,
      ) => {
        this.emitVideo(frame, options);
      },
    );

    readonly flush = vi.fn(async () => {});
    readonly close = vi.fn(() => {
      this.state = 'closed';
    });
    readonly addEventListener = vi.fn();
    readonly removeEventListener = vi.fn();

    constructor(init: VideoEncoderInit) {
      this.output = init.output;
      videoEncodersCreated.push(this);
    }
  }

  class MockAudioEncoder {
    static isConfigSupported = vi.fn(async (config: AudioEncoderConfig) => ({
      supported: true,
      config,
    }));

    state = 'unconfigured';
    encodeQueueSize = 0;
    private readonly output: EncodedAudioChunkOutputCallback;
    private emittedDecoderConfig = false;

    readonly configure = vi.fn((_config: AudioEncoderConfig) => {
      this.state = 'configured';
    });

    protected emitAudio(data: {
      timestamp: number;
      numberOfFrames: number;
      sampleRate: number;
    }): void {
      const chunk = new MockEncodedAudioChunk({
        type: 'key',
        timestamp: data.timestamp,
        duration: Math.round((data.numberOfFrames / data.sampleRate) * 1_000_000),
        data: new Uint8Array([0x21, 0x10, 0x04, 0x60]),
      }) as unknown as EncodedAudioChunk;

      const meta: EncodedAudioChunkMetadata | undefined = !this.emittedDecoderConfig
        ? {
            decoderConfig: {
              codec: 'mp4a.40.2',
              sampleRate: data.sampleRate,
              numberOfChannels: 2,
              description: new Uint8Array([0x12, 0x10]),
            },
          }
        : undefined;
      this.emittedDecoderConfig = true;
      this.output(chunk, meta);
    }

    readonly encode = vi.fn(
      (data: { timestamp: number; numberOfFrames: number; sampleRate: number }) => {
        this.emitAudio(data);
      },
    );

    readonly flush = vi.fn(async () => {});
    readonly close = vi.fn(() => {
      this.state = 'closed';
    });
    readonly addEventListener = vi.fn();
    readonly removeEventListener = vi.fn();

    constructor(init: AudioEncoderInit) {
      this.output = init.output;
      audioEncodersCreated.push(this);
    }
  }

  vi.stubGlobal('EncodedVideoChunk', MockEncodedVideoChunk);
  vi.stubGlobal('EncodedAudioChunk', MockEncodedAudioChunk);
  vi.stubGlobal('VideoFrame', MockVideoFrame);
  vi.stubGlobal('AudioData', MockAudioData);
  vi.stubGlobal('VideoEncoder', MockVideoEncoder);
  vi.stubGlobal('AudioEncoder', MockAudioEncoder);

  return {
    videoFramesCreated,
    audioDataCreated,
    videoEncodersCreated,
    audioEncodersCreated,
    MockVideoEncoder,
    MockAudioEncoder,
  };
}

describe('videoCapabilities & videoExporter', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() =>
      createMockCanvasContext(),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('computes exact pixel dimensions for 16:9 and 9:16 at 720p and 1080p', () => {
    expect(getVideoDimensions('16:9', '720p')).toEqual({ width: 1280, height: 720 });
    expect(getVideoDimensions('16:9', '1080p')).toEqual({ width: 1920, height: 1080 });
    expect(getVideoDimensions('9:16', '720p')).toEqual({ width: 720, height: 1280 });
    expect(getVideoDimensions('9:16', '1080p')).toEqual({ width: 1080, height: 1920 });
  });

  it('detectVideoExportStrategy returns mediarecorder-webm when VideoEncoder is undefined and MediaRecorder exists', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    vi.stubGlobal('AudioEncoder', undefined);
    vi.stubGlobal('VideoFrame', undefined);
    vi.stubGlobal('AudioData', undefined);

    class MockMediaRecorder {
      static isTypeSupported = vi.fn((mime: string) => mime.startsWith('video/webm'));
    }
    vi.stubGlobal('MediaRecorder', MockMediaRecorder);

    const strategy = await detectVideoExportStrategy(1280, 720, 30, 44100);
    expect(strategy).toBe('mediarecorder-webm');
  });

  it('detectVideoExportStrategy returns webcodecs-mp4 when H.264 + AAC are supported, and unsupported when neither exists', async () => {
    installWebCodecsMocks();
    expect(await detectVideoExportStrategy(1920, 1080, 60, 48000)).toBe('webcodecs-mp4');

    vi.stubGlobal('VideoEncoder', undefined);
    vi.stubGlobal('AudioEncoder', undefined);
    vi.stubGlobal('MediaRecorder', undefined);
    expect(await detectVideoExportStrategy(1280, 720, 30, 44100)).toBe('unsupported');
  });

  it('exports an MP4 via WebCodecs + mp4-muxer and closes all frames and encoders', async () => {
    const mocks = installWebCodecsMocks();
    const rendered = createMockAudioBuffer(44100, 8820); // 0.2s -> 6 frames @ 30fps
    const renderSpy = vi
      .spyOn(offlineRenderer, 'renderTransformedAudio')
      .mockResolvedValue(rendered);

    const progressValues: number[] = [];
    const result = await exportMusicVideo({
      buffer: createMockAudioBuffer(44100, 8820),
      params: makeParams(),
      visualizerConfig: makeVisualizerConfig(),
      videoConfig: makeVideoConfig({ aspectRatio: '16:9', resolution: '720p', fps: 30 }),
      sampleRate: 44100,
      onProgress: (p) => progressValues.push(p),
    });

    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(result.format).toBe('mp4');
    expect(result.width).toBe(1280);
    expect(result.height).toBe(720);
    expect(result.blob).toBeInstanceOf(Blob);
    expect(result.blob.type).toBe('video/mp4');
    expect(result.blob.size).toBeGreaterThan(0);

    expect(mocks.videoFramesCreated.length).toBe(6);
    for (const frame of mocks.videoFramesCreated) {
      expect(frame.close).toHaveBeenCalledTimes(1);
    }
    expect(mocks.audioDataCreated.length).toBeGreaterThanOrEqual(1);
    for (const audioData of mocks.audioDataCreated) {
      expect(audioData.close).toHaveBeenCalledTimes(1);
    }

    expect(mocks.videoEncodersCreated[0].flush).toHaveBeenCalledTimes(1);
    expect(mocks.audioEncodersCreated[0].flush).toHaveBeenCalledTimes(1);
    expect(mocks.videoEncodersCreated[0].close).toHaveBeenCalledTimes(1);
    expect(mocks.audioEncodersCreated[0].close).toHaveBeenCalledTimes(1);
    expect(progressValues[progressValues.length - 1]).toBe(1);
  });

  it('aborts cleanly with VideoExportCancelledError when AbortSignal is aborted mid-render, closing encoders without returning a partial blob', async () => {
    const mocks = installWebCodecsMocks();
    const rendered = createMockAudioBuffer(44100, 22050); // 0.5s -> 15 frames @ 30fps
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);

    const controller = new AbortController();

    const resultPromise = exportMusicVideo({
      buffer: createMockAudioBuffer(44100, 22050),
      params: makeParams(),
      visualizerConfig: makeVisualizerConfig(),
      videoConfig: makeVideoConfig({ aspectRatio: '9:16', resolution: '1080p', fps: 30 }),
      sampleRate: 44100,
      signal: controller.signal,
      onProgress: (_progress, stage) => {
        if (stage === 'encoding-video' && mocks.videoFramesCreated.length === 3) {
          controller.abort();
        }
      },
    });

    await expect(resultPromise).rejects.toBeInstanceOf(VideoExportCancelledError);

    expect(mocks.videoFramesCreated.length).toBe(3);
    for (const frame of mocks.videoFramesCreated) {
      expect(frame.close).toHaveBeenCalledTimes(1);
    }
    expect(mocks.videoEncodersCreated[0].close).toHaveBeenCalledTimes(1);
    expect(mocks.audioEncodersCreated[0].close).toHaveBeenCalledTimes(1);
    expect(mocks.videoEncodersCreated[0].flush).not.toHaveBeenCalled();
    expect(mocks.audioEncodersCreated[0].flush).not.toHaveBeenCalled();
  });

  it('throws VideoExportCancelledError immediately when AbortSignal is already aborted and handles MediaRecorder abort cleanup', async () => {
    installWebCodecsMocks();
    const renderSpy = vi.spyOn(offlineRenderer, 'renderTransformedAudio');
    const preAborted = new AbortController();
    preAborted.abort();

    await expect(
      exportMusicVideo({
        buffer: createMockAudioBuffer(44100, 4410),
        params: makeParams(),
        visualizerConfig: makeVisualizerConfig(),
        videoConfig: makeVideoConfig(),
        signal: preAborted.signal,
      }),
    ).rejects.toBeInstanceOf(VideoExportCancelledError);
    expect(renderSpy).not.toHaveBeenCalled();

    // Verify detectVideoExportStrategy falls back to mediarecorder-webm when VideoEncoder reports unsupported.
    vi.stubGlobal('VideoEncoder', {
      isConfigSupported: vi.fn(async () => ({ supported: false })),
    });
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: vi.fn(async () => ({ supported: true })),
    });
    const mockVideoTrack = { stop: vi.fn() };
    const mockAudioTrack = { stop: vi.fn() };
    const mockStream = {
      getVideoTracks: () => [mockVideoTrack],
      getAudioTracks: () => [mockAudioTrack],
      getTracks: () => [mockVideoTrack, mockAudioTrack],
    };
    Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
      configurable: true,
      writable: true,
      value: vi.fn(() => mockStream),
    });
    vi.stubGlobal(
      'MediaStream',
      class {
        private tracks: unknown[];
        constructor(tracks: unknown[] = []) {
          this.tracks = tracks;
        }
        getTracks() {
          return this.tracks;
        }
      },
    );
    const sourceNode = {
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      onended: null as (() => void) | null,
      start: vi.fn(),
      stop: vi.fn(),
    };
    const mockAudioCtx = {
      state: 'running',
      currentTime: 0,
      resume: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      createMediaStreamDestination: vi.fn(() => ({ stream: mockStream })),
      createBufferSource: vi.fn(() => sourceNode),
    };
    vi.stubGlobal('AudioContext', vi.fn(() => mockAudioCtx));

    class AbortingMockMediaRecorder {
      static isTypeSupported = vi.fn((mime: string) => mime === 'video/webm');
      state: 'inactive' | 'recording' = 'inactive';
      mimeType = 'video/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      start = vi.fn(() => {
        this.state = 'recording';
      });
      stop = vi.fn(() => {
        this.state = 'inactive';
        this.onstop?.();
      });
    }
    vi.stubGlobal('MediaRecorder', AbortingMockMediaRecorder);

    expect(await detectVideoExportStrategy(1280, 720, 30, 44100)).toBe('mediarecorder-webm');

    const fallbackAbort = new AbortController();
    class MidRecordingAbortMediaRecorder extends AbortingMockMediaRecorder {
      override start = vi.fn(() => {
        this.state = 'recording';
        setTimeout(() => fallbackAbort.abort(), 5);
      });
    }
    vi.stubGlobal('MediaRecorder', MidRecordingAbortMediaRecorder);

    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(
      createMockAudioBuffer(44100, 44100),
    );
    const fallbackPromise = exportMusicVideo({
      buffer: createMockAudioBuffer(44100, 44100),
      params: makeParams(),
      visualizerConfig: makeVisualizerConfig(),
      videoConfig: makeVideoConfig(),
      signal: fallbackAbort.signal,
    });

    await expect(fallbackPromise).rejects.toBeInstanceOf(VideoExportCancelledError);
    expect(sourceNode.stop).toHaveBeenCalled();
    expect(mockVideoTrack.stop).toHaveBeenCalled();
    expect(mockAudioTrack.stop).toHaveBeenCalled();
    expect(mockAudioCtx.close).toHaveBeenCalled();
  });

  it('closes decoded artwork ImageBitmap and propagates encoder error callbacks cleanly', async () => {
    const mocks = installWebCodecsMocks();
    const bitmapClose = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({
        width: 512,
        height: 512,
        close: bitmapClose,
      })),
    );
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(
      createMockAudioBuffer(44100, 4410),
    );

    const okResult = await exportMusicVideo({
      buffer: createMockAudioBuffer(44100, 4410),
      params: makeParams(),
      visualizerConfig: makeVisualizerConfig(),
      videoConfig: makeVideoConfig(),
      artwork: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
    });
    expect(okResult.format).toBe('mp4');
    expect(bitmapClose).toHaveBeenCalledTimes(1);

    // Propagate async encoder error and still close resources.
    vi.stubGlobal(
      'VideoEncoder',
      class ErroringVideoEncoder extends mocks.MockVideoEncoder {
        constructor(init: VideoEncoderInit) {
          super(init);
          setTimeout(() => {
            init.error(new DOMException('Hardware encoder lost', 'EncodingError'));
          }, 0);
        }
        override encode = vi.fn(() => {});
        override flush = vi.fn(
          () => new Promise<void>((resolve) => setTimeout(resolve, 10)),
        );
      },
    );

    await expect(
      exportMusicVideo({
        buffer: createMockAudioBuffer(44100, 4410),
        params: makeParams(),
        visualizerConfig: makeVisualizerConfig(),
        videoConfig: makeVideoConfig(),
      }),
    ).rejects.toThrow(/Hardware encoder lost/);
  });

  it('falls back to MediaRecorder WebM when WebCodecs is unavailable', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    vi.stubGlobal('AudioEncoder', undefined);
    vi.stubGlobal('VideoFrame', undefined);
    vi.stubGlobal('AudioData', undefined);

    const rendered = createMockAudioBuffer(44100, 2205); // 0.05s
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);

    const mockVideoTrack = { stop: vi.fn() };
    const mockAudioTrack = { stop: vi.fn() };
    const mockStream = {
      getVideoTracks: () => [mockVideoTrack],
      getAudioTracks: () => [mockAudioTrack],
      getTracks: () => [mockVideoTrack, mockAudioTrack],
    };

    Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
      configurable: true,
      writable: true,
      value: vi.fn(() => mockStream),
    });

    vi.stubGlobal(
      'MediaStream',
      class MockMediaStream {
        private tracks: unknown[];
        constructor(tracks: unknown[] = []) {
          this.tracks = tracks;
        }
        getTracks() {
          return this.tracks;
        }
      },
    );

    const sourceNode = {
      buffer: null as AudioBuffer | null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      onended: null as (() => void) | null,
      start: vi.fn(() => {
        setTimeout(() => {
          sourceNode.onended?.();
        }, 5);
      }),
      stop: vi.fn(),
    };

    const mockAudioCtx = {
      state: 'running',
      currentTime: 0,
      resume: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      createMediaStreamDestination: vi.fn(() => ({ stream: mockStream })),
      createBufferSource: vi.fn(() => sourceNode),
    };
    vi.stubGlobal('AudioContext', vi.fn(() => mockAudioCtx));

    class MockMediaRecorder {
      static isTypeSupported = vi.fn((mime: string) => mime === 'video/webm;codecs=vp9,opus');
      state: 'inactive' | 'recording' = 'inactive';
      mimeType: string;
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;

      constructor(_stream: unknown, options?: { mimeType?: string }) {
        this.mimeType = options?.mimeType ?? 'video/webm';
      }

      start = vi.fn(() => {
        this.state = 'recording';
      });

      stop = vi.fn(() => {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: this.mimeType }) });
        this.onstop?.();
      });
    }
    vi.stubGlobal('MediaRecorder', MockMediaRecorder);

    const result = await exportMusicVideo({
      buffer: createMockAudioBuffer(44100, 2205),
      params: makeParams(),
      visualizerConfig: makeVisualizerConfig(),
      videoConfig: makeVideoConfig({ aspectRatio: '9:16', resolution: '720p', fps: 30 }),
      sampleRate: 44100,
    });

    expect(result.format).toBe('webm');
    expect(result.width).toBe(720);
    expect(result.height).toBe(1280);
    expect(result.blob.type).toContain('video/webm');
    expect(result.blob.size).toBeGreaterThan(0);
    expect(mockVideoTrack.stop).toHaveBeenCalled();
    expect(mockAudioTrack.stop).toHaveBeenCalled();
    expect(mockAudioCtx.close).toHaveBeenCalled();
  });

  it('prioritizes Constrained Baseline avc1.42002a with latencyMode realtime for 1080p/60fps', async () => {
    const mocks = installWebCodecsMocks();

    const configs1080p60 = await resolveWebCodecsConfigs(1920, 1080, 60, 48000);
    expect(configs1080p60).not.toBeNull();
    expect(configs1080p60!.video.codec).toBe('avc1.42002a');
    expect(configs1080p60!.video.latencyMode).toBe('realtime');
    expect(configs1080p60!.video.avc).toEqual({ format: 'avc' });
    expect(mocks.MockVideoEncoder.isConfigSupported).toHaveBeenCalledWith(
      expect.objectContaining({
        codec: 'avc1.42002a',
        latencyMode: 'realtime',
      }),
    );

    const configs720p30 = await resolveWebCodecsConfigs(1280, 720, 30, 44100);
    expect(configs720p30).not.toBeNull();
    expect(configs720p30!.video.codec).toBe('avc1.42001f');
    expect(configs720p30!.video.latencyMode).toBe('realtime');
  });

  it('loops on encoder queue backpressure while encodeQueueSize remains at or above the cap', async () => {
    const mocks = installWebCodecsMocks();
    let maxVideoQueueSeenDuringEncode = 0;
    let maxAudioQueueSeenDuringEncode = 0;
    let videoDequeueWaitCount = 0;
    let audioDequeueWaitCount = 0;

    class BackpressureVideoEncoder extends mocks.MockVideoEncoder {
      private listeners = new Map<string, Set<() => void>>();

      override addEventListener = vi.fn((type: string, cb: () => void) => {
        if (!this.listeners.has(type)) {
          this.listeners.set(type, new Set());
        }
        this.listeners.get(type)!.add(cb);

        // First dequeue event fires while queue is still >= 8 so a single-pass `if` would fail,
        // then second event drains the queue to 4 so the `while` loop lets encoding proceed.
        if (type === 'dequeue') {
          videoDequeueWaitCount++;
          if (videoDequeueWaitCount === 1) {
            setTimeout(() => {
              this.encodeQueueSize = 8;
              this.emit('dequeue');
            }, 0);
          } else {
            setTimeout(() => {
              this.encodeQueueSize = 4;
              this.emit('dequeue');
            }, 0);
          }
        }
      });

      override removeEventListener = vi.fn((type: string, cb: () => void) => {
        this.listeners.get(type)?.delete(cb);
      });

      private emit(type: string) {
        const cbs = Array.from(this.listeners.get(type) ?? []);
        for (const cb of cbs) {
          this.listeners.get(type)?.delete(cb);
          cb();
        }
      }

      override encode = vi.fn(
        (
          frame: { timestamp: number; duration: number },
          options?: VideoEncoderEncodeOptions,
        ) => {
          if (this.encodeQueueSize > maxVideoQueueSeenDuringEncode) {
            maxVideoQueueSeenDuringEncode = this.encodeQueueSize;
          }
          this.encodeQueueSize += 4;
          this.emitVideo(frame, options);
        },
      );
    }

    class BackpressureAudioEncoder extends mocks.MockAudioEncoder {
      private listeners = new Map<string, Set<() => void>>();

      override addEventListener = vi.fn((type: string, cb: () => void) => {
        if (!this.listeners.has(type)) {
          this.listeners.set(type, new Set());
        }
        this.listeners.get(type)!.add(cb);

        if (type === 'dequeue') {
          audioDequeueWaitCount++;
          if (audioDequeueWaitCount === 1) {
            setTimeout(() => {
              this.encodeQueueSize = 32;
              this.emit('dequeue');
            }, 0);
          } else {
            setTimeout(() => {
              this.encodeQueueSize = 16;
              this.emit('dequeue');
            }, 0);
          }
        }
      });

      override removeEventListener = vi.fn((type: string, cb: () => void) => {
        this.listeners.get(type)?.delete(cb);
      });

      private emit(type: string) {
        const cbs = Array.from(this.listeners.get(type) ?? []);
        for (const cb of cbs) {
          this.listeners.get(type)?.delete(cb);
          cb();
        }
      }

      override encode = vi.fn(
        (data: { timestamp: number; numberOfFrames: number; sampleRate: number }) => {
          if (this.encodeQueueSize > maxAudioQueueSeenDuringEncode) {
            maxAudioQueueSeenDuringEncode = this.encodeQueueSize;
          }
          this.encodeQueueSize += 16;
          this.emitAudio(data);
        },
      );
    }

    vi.stubGlobal('VideoEncoder', BackpressureVideoEncoder);
    vi.stubGlobal('AudioEncoder', BackpressureAudioEncoder);

    // 0.2s @ 44100 Hz -> 6 video frames (hits >= 8 after 2 frames) and 3 audio chunks (>= 32 after 2 chunks)
    const rendered = createMockAudioBuffer(44100, 8820);
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);

    const result = await exportMusicVideo({
      buffer: createMockAudioBuffer(44100, 8820),
      params: makeParams(),
      visualizerConfig: makeVisualizerConfig(),
      videoConfig: makeVideoConfig({ fps: 30 }),
      sampleRate: 44100,
    });

    expect(result.format).toBe('mp4');
    expect(videoDequeueWaitCount).toBeGreaterThanOrEqual(2);
    expect(audioDequeueWaitCount).toBeGreaterThanOrEqual(2);
    expect(maxVideoQueueSeenDuringEncode).toBeLessThan(8);
    expect(maxAudioQueueSeenDuringEncode).toBeLessThan(32);
  });

  it('exports an MP4 cleanly with sparks particle effect and synced lyricsText on WebCodecs', async () => {
    const mockCtx = createMockCanvasContext();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => mockCtx);
    const mocks = installWebCodecsMocks();
    const rendered = createMockAudioBuffer(44100, 17640); // 0.4s -> 12 frames @ 30fps
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);

    const result = await exportMusicVideo({
      buffer: createMockAudioBuffer(44100, 17640),
      params: { ...makeParams(), speed: 1.0 },
      visualizerConfig: makeVisualizerConfig({ mode: 'bars', colorScheme: 'dual-glow' }),
      videoConfig: makeVideoConfig({
        aspectRatio: '16:9',
        resolution: '720p',
        fps: 30,
        particleEffect: 'sparks',
        particleIntensity: 75,
        lyricsText: '[00:00.20]Hello Nightcore',
        lyricsSyncToSpeed: true,
        lyricsPosition: 'bottom',
      }),
      sampleRate: 44100,
    });

    expect(result.format).toBe('mp4');
    expect(result.width).toBe(1280);
    expect(result.height).toBe(720);
    expect(result.blob.size).toBeGreaterThan(0);
    expect(mocks.videoFramesCreated.length).toBe(12);
    const fillTextMock = mockCtx.fillText as ReturnType<typeof vi.fn>;
    const drewLyric = fillTextMock.mock.calls.some((args) => args[0] === 'Hello Nightcore');
    expect(drewLyric).toBe(true);
  });
});
