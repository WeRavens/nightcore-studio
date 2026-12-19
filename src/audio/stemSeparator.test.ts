import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_HTDEMUCS_MODEL_URL,
  deleteCachedStemModel,
  downloadAndCacheStemModel,
  getCachedModelArrayBuffer,
  getCachedModelInfo,
  readLocalOnnxFile,
} from './stemModelCache';
import {
  ORT_WASM_CDN_BASE,
  detectAiAccelerator,
  resampleBufferToStereo44100,
  separateAudioStems,
  type StemRuntimeModules,
} from './stemSeparator';

function createMockCacheStorage() {
  const store = new Map<string, Response>();
  const cache = {
    match: vi.fn(async (key: string) => {
      const entry = store.get(key);
      return entry ? entry.clone() : undefined;
    }),
    put: vi.fn(async (key: string, value: Response) => {
      store.set(key, value.clone());
    }),
    delete: vi.fn(async (key: string) => store.delete(key)),
  };
  const caches = {
    open: vi.fn(async () => cache),
  };
  return { caches, cache, store };
}

function createFakeAudioBuffer(
  channels: Float32Array[],
  sampleRate = 44100,
): AudioBuffer {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
    duration: channels[0].length / sampleRate,
    getChannelData: (ch: number) => channels[ch],
  } as unknown as AudioBuffer;
}

describe('stemModelCache', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('streams download with monotonic progress, caches model, reports info, and deletes cleanly', async () => {
    const { caches, cache } = createMockCacheStorage();
    vi.stubGlobal('caches', caches);

    const chunkA = new Uint8Array([1, 2, 3, 4]);
    const chunkB = new Uint8Array([5, 6, 7, 8]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunkA);
        controller.enqueue(chunkB);
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(stream, {
          status: 200,
          headers: { 'Content-Length': '8' },
        }),
      ),
    );

    const progressEvents: number[] = [];
    const result = await downloadAndCacheStemModel(DEFAULT_HTDEMUCS_MODEL_URL, {
      onProgress: (p) => progressEvents.push(p.progress),
    });

    expect(result.cached).toBe(true);
    expect(result.buffer.byteLength).toBe(8);
    expect(Array.from(new Uint8Array(result.buffer))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(progressEvents[progressEvents.length - 1]).toBe(1);
    for (let i = 1; i < progressEvents.length; i++) {
      expect(progressEvents[i]).toBeGreaterThanOrEqual(progressEvents[i - 1]);
    }
    expect(cache.put).toHaveBeenCalledTimes(1);

    const info = await getCachedModelInfo(DEFAULT_HTDEMUCS_MODEL_URL);
    expect(info).toEqual({ supported: true, cached: true, sizeBytes: 8 });

    const cachedBuf = await getCachedModelArrayBuffer(DEFAULT_HTDEMUCS_MODEL_URL);
    expect(cachedBuf?.byteLength).toBe(8);

    const deleted = await deleteCachedStemModel(DEFAULT_HTDEMUCS_MODEL_URL);
    expect(deleted).toBe(true);

    const afterDelete = await getCachedModelInfo(DEFAULT_HTDEMUCS_MODEL_URL);
    expect(afterDelete).toEqual({ supported: true, cached: false, sizeBytes: null });
  });

  it('returns downloaded buffer gracefully even if cache.put fails (quota exceeded)', async () => {
    const { caches, cache } = createMockCacheStorage();
    cache.put.mockRejectedValueOnce(new Error('QuotaExceededError'));
    vi.stubGlobal('caches', caches);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([9, 8, 7]), { status: 200 })),
    );

    const result = await downloadAndCacheStemModel(DEFAULT_HTDEMUCS_MODEL_URL);
    expect(result.cached).toBe(false);
    expect(result.buffer.byteLength).toBe(3);
  });

  it('aborts download cleanly when AbortSignal is triggered', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      downloadAndCacheStemModel(DEFAULT_HTDEMUCS_MODEL_URL, {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('validates local .onnx file extension and size', async () => {
    const badExt = new File([new Uint8Array([1, 2])], 'model.bin');
    await expect(readLocalOnnxFile(badExt)).rejects.toThrow(/\.onnx/i);

    const empty = new File([], 'empty.onnx');
    await expect(readLocalOnnxFile(empty)).rejects.toThrow(/empty/i);

    const validBytes = new Uint8Array([10, 20, 30]);
    const valid = new File([validBytes], 'htdemucs.onnx');
    Object.defineProperty(valid, 'arrayBuffer', {
      value: async () => validBytes.buffer.slice(0),
    });
    const buf = await readLocalOnnxFile(valid);
    expect(Array.from(new Uint8Array(buf))).toEqual([10, 20, 30]);
  });
});

describe('stemSeparator', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('detects WebGPU when available and falls back to WASM otherwise', async () => {
    vi.stubGlobal('navigator', {
      gpu: {
        requestAdapter: vi.fn(async () => ({ name: 'mock-gpu' })),
      },
    });
    expect(await detectAiAccelerator()).toBe('webgpu');

    vi.stubGlobal('navigator', {
      gpu: {
        requestAdapter: vi.fn(async () => null),
      },
    });
    expect(await detectAiAccelerator()).toBe('wasm');

    vi.stubGlobal('navigator', {});
    expect(await detectAiAccelerator()).toBe('wasm');
  });

  it('passes through 44.1 kHz stereo, duplicates mono, and resamples other sample rates', async () => {
    const mono = createFakeAudioBuffer([new Float32Array([0.1, 0.2, 0.3])], 44100);
    const monoRes = await resampleBufferToStereo44100(mono);
    expect(monoRes.sampleRate).toBe(44100);
    expect(Array.from(monoRes.left)).toEqual(Array.from(monoRes.right));

    vi.stubGlobal('OfflineAudioContext', undefined);
    const lowRate = createFakeAudioBuffer(
      [new Float32Array([0, 1]), new Float32Array([0, -1])],
      22050,
    );
    const resampled = await resampleBufferToStereo44100(lowRate);
    expect(resampled.sampleRate).toBe(44100);
    expect(resampled.left.length).toBe(4);
    expect(resampled.right.length).toBe(4);
  });

  it('configures single-threaded WASM, falls back WebGPU -> WASM on load error, and separates 4 stems', async () => {
    vi.stubGlobal('navigator', {
      gpu: {
        requestAdapter: vi.fn(async () => ({ name: 'mock-gpu' })),
      },
    });

    const ort = {
      env: {
        wasm: {
          numThreads: 4,
          wasmPaths: '',
          proxy: true,
        },
      },
    };

    const loadAttempts: string[][] = [];
    const releaseSpy = vi.fn(async () => {});

    const demucs = {
      DemucsProcessor: class {
        session: { release?: () => Promise<void> } | null = null;
        private providers: string[];
        private onProgress?: (event: {
          progress: number;
          currentSegment: number;
          totalSegments: number;
        }) => void;

        constructor(options: {
          sessionOptions?: { executionProviders?: string[] };
          onProgress?: (event: {
            progress: number;
            currentSegment: number;
            totalSegments: number;
          }) => void;
        }) {
          this.providers = options.sessionOptions?.executionProviders ?? ['wasm'];
          this.onProgress = options.onProgress;
        }

        async loadModel() {
          loadAttempts.push(this.providers);
          if (this.providers.includes('webgpu')) {
            throw new Error('WebGPU session init failed');
          }
          this.session = { release: releaseSpy };
          return this.session;
        }

        async separate(left: Float32Array, right: Float32Array) {
          this.onProgress?.({ progress: 0.5, currentSegment: 1, totalSegments: 2 });
          this.onProgress?.({ progress: 1, currentSegment: 2, totalSegments: 2 });
          return {
            vocals: { left: left.map((v) => v * 0.5), right: right.map((v) => v * 0.5) },
            drums: { left: left.map((v) => v * 0.2), right: right.map((v) => v * 0.2) },
            bass: { left: left.map((v) => v * 0.15), right: right.map((v) => v * 0.15) },
            other: { left: left.map((v) => v * 0.15), right: right.map((v) => v * 0.15) },
          };
        }
      },
    } as unknown as StemRuntimeModules['demucs'];

    const input = createFakeAudioBuffer(
      [new Float32Array([0.4, -0.4, 0.2, 0]), new Float32Array([0.4, -0.4, 0.2, 0])],
      44100,
    );

    const modelBuffer = new Uint8Array([1, 2, 3, 4]).buffer;
    const progressStages: string[] = [];
    const result = await separateAudioStems(input, {
      modelBuffer,
      loadRuntime: async () => ({ ort, demucs }),
      onProgress: (p) => progressStages.push(p.stage),
    });

    expect(ort.env.wasm.numThreads).toBe(1);
    expect(ort.env.wasm.wasmPaths).toBe(ORT_WASM_CDN_BASE);
    expect(ort.env.wasm.proxy).toBe(false);
    expect(loadAttempts).toEqual([['webgpu', 'wasm'], ['wasm']]);
    expect(result.accelerator).toBe('wasm');
    expect(result.stems.sampleRate).toBe(44100);
    expect(result.stems.length).toBe(4);
    expect(result.stems.stems.vocals[0][0]).toBeCloseTo(0.2, 5);
    expect(releaseSpy).toHaveBeenCalledTimes(1);
    expect(progressStages).toContain('separating');
    expect(progressStages).toContain('finalizing');
  });

  it('disposes ONNX input and output tensors per segment and stops between segments on abort', async () => {
    vi.stubGlobal('navigator', {});
    const inputDisposeSpy = vi.fn();
    const outputDisposeSpy = vi.fn();
    const runSpy = vi.fn(async () => ({
      out: {
        dims: [1, 4, 2, 4],
        data: new Float32Array(32).fill(0.25),
        dispose: outputDisposeSpy,
      },
    }));

    const ort = {
      Tensor: class {
        dims: number[];
        data: Float32Array;
        constructor(_type: string, data: Float32Array, dims: number[]) {
          this.data = data;
          this.dims = dims;
        }
        dispose = inputDisposeSpy;
      },
      env: { wasm: { numThreads: 4, wasmPaths: '', proxy: true } },
    };

    const demucs = {
      CONSTANTS: {
        TRAINING_SAMPLES: 4,
        MODEL_SPEC_BINS: 2,
        MODEL_SPEC_FRAMES: 2,
        SEGMENT_OVERLAP: 0.25,
        TRACKS: ['drums', 'bass', 'other', 'vocals'] as const,
      },
      prepareModelInput: () => ({
        waveform: new Float32Array(8),
        magSpec: new Float32Array(16),
      }),
      DemucsProcessor: class {
        session = {
          inputNames: ['wave', 'spec'],
          outputNames: ['out'],
          run: runSpy,
          release: vi.fn(async () => {}),
        };
        async loadModel() {
          return this.session;
        }
        async separate() {
          throw new Error('Should use manual tensor-disposing loop');
        }
      },
    } as unknown as StemRuntimeModules['demucs'];

    const input = createFakeAudioBuffer(
      [new Float32Array([0.4, -0.4, 0.2, 0, 0.1, 0.2]), new Float32Array([0.4, -0.4, 0.2, 0, 0.1, 0.2])],
      44100,
    );

    const controller = new AbortController();
    await expect(
      separateAudioStems(input, {
        modelBuffer: new ArrayBuffer(4),
        signal: controller.signal,
        loadRuntime: async () => ({ ort, demucs }),
        onProgress: (p) => {
          if (p.stage === 'separating' && p.progress > 0) {
            controller.abort();
          }
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(inputDisposeSpy).toHaveBeenCalledTimes(2);
    expect(outputDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back from WebGPU to WASM when separate() throws on WebGPU', async () => {
    vi.stubGlobal('navigator', {
      gpu: {
        requestAdapter: vi.fn(async () => ({ name: 'mock-gpu' })),
      },
    });

    const ort = { env: { wasm: { numThreads: 4, wasmPaths: '', proxy: true } } };
    const separateAttempts: string[][] = [];

    const demucs = {
      DemucsProcessor: class {
        session = { release: vi.fn(async () => {}) };
        private providers: string[];
        constructor(options: { sessionOptions?: { executionProviders?: string[] } }) {
          this.providers = options.sessionOptions?.executionProviders ?? ['wasm'];
        }
        async loadModel() {
          return this.session;
        }
        async separate(left: Float32Array, right: Float32Array) {
          separateAttempts.push(this.providers);
          if (this.providers.includes('webgpu')) {
            throw new Error('WebGPU device lost');
          }
          return {
            vocals: { left, right },
            drums: { left, right },
            bass: { left, right },
            other: { left, right },
          };
        }
      },
    } as unknown as StemRuntimeModules['demucs'];

    const input = createFakeAudioBuffer([new Float32Array([0.1, 0.2]), new Float32Array([0.1, 0.2])], 44100);
    const result = await separateAudioStems(input, {
      modelBuffer: new ArrayBuffer(4),
      loadRuntime: async () => ({ ort, demucs }),
    });

    expect(separateAttempts).toEqual([['webgpu', 'wasm'], ['wasm']]);
    expect(result.accelerator).toBe('wasm');
  });

  it('respects AbortSignal before separation begins', async () => {
    const controller = new AbortController();
    controller.abort();

    const input = createFakeAudioBuffer([new Float32Array([0.1, 0.2])], 44100);
    await expect(
      separateAudioStems(input, {
        modelBuffer: new ArrayBuffer(4),
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
