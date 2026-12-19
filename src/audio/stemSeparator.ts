import {
  DEFAULT_HTDEMUCS_MODEL_URL,
  downloadAndCacheStemModel,
  getCachedModelArrayBuffer,
  type ModelDownloadProgress,
} from './stemModelCache';
import { STEM_NAMES, type SeparatedStems, type StemName } from './stemMixer';

export const DEMUCS_SAMPLE_RATE = 44100;
export const ORT_WEB_VERSION = '1.31.1';
export const ORT_WASM_CDN_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_WEB_VERSION}/dist/`;

export type AiAccelerator = 'webgpu' | 'wasm';

export type StemSeparationStage =
  | 'resampling'
  | 'downloading-model'
  | 'loading-runtime'
  | 'loading-model'
  | 'separating'
  | 'finalizing';

export interface StemSeparationProgress {
  stage: StemSeparationStage;
  progress: number;
  message: string;
}

export interface StereoPcm44100 {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
}

interface OrtTensorLike {
  dims: number[];
  data: Float32Array;
  dispose?: () => void;
}

interface OrtRuntimeLike {
  Tensor?: new (type: string, data: Float32Array, dims: number[]) => OrtTensorLike;
  env?: {
    wasm?: {
      numThreads?: number;
      wasmPaths?: string;
      proxy?: boolean;
    };
  };
}

interface DemucsResultStem {
  left: Float32Array;
  right: Float32Array;
}

interface DemucsSessionLike {
  inputNames?: string[];
  outputNames?: string[];
  run?: (feeds: Record<string, OrtTensorLike>) => Promise<Record<string, OrtTensorLike>>;
  release?: () => Promise<void> | void;
}

interface DemucsProcessorLike {
  session?: DemucsSessionLike | null;
  loadModel: (modelPathOrBuffer?: string | ArrayBuffer) => Promise<unknown>;
  separate: (
    leftChannel: Float32Array,
    rightChannel: Float32Array,
  ) => Promise<Record<StemName, DemucsResultStem>>;
}

interface DemucsModuleLike {
  CONSTANTS?: {
    TRAINING_SAMPLES: number;
    MODEL_SPEC_BINS: number;
    MODEL_SPEC_FRAMES: number;
    SEGMENT_OVERLAP: number;
    TRACKS: readonly StemName[];
  };
  prepareModelInput?: (
    leftChannel: Float32Array,
    rightChannel: Float32Array,
  ) => { waveform: Float32Array; magSpec: Float32Array };
  standaloneMask?: (freqOutput: Float32Array) => unknown[];
  standaloneIspec?: (
    trackSpec: unknown,
    targetLength: number,
  ) => { left: Float32Array; right: Float32Array };
  DemucsProcessor: new (options: {
    ort: unknown;
    sessionOptions?: Record<string, unknown>;
    onProgress?: (event: {
      progress: number;
      currentSegment: number;
      totalSegments: number;
    }) => void;
    onLog?: (stage: string, message: string) => void;
  }) => DemucsProcessorLike;
}

export interface StemRuntimeModules {
  ort: OrtRuntimeLike;
  demucs: DemucsModuleLike;
}

export interface SeparateAudioStemsOptions {
  modelBuffer?: ArrayBuffer;
  modelUrl?: string;
  signal?: AbortSignal;
  onProgress?: (progress: StemSeparationProgress) => void;
  loadRuntime?: () => Promise<StemRuntimeModules>;
}

export interface SeparateAudioStemsResult {
  stems: SeparatedStems;
  accelerator: AiAccelerator;
  modelCached: boolean | null;
}

function createAbortError(message = 'Stem separation canceled.'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

/** Detect whether WebGPU acceleration is available in the current browser/WebView. */
export async function detectAiAccelerator(): Promise<AiAccelerator> {
  if (typeof navigator === 'undefined') {
    return 'wasm';
  }
  const gpu = (
    navigator as Navigator & {
      gpu?: { requestAdapter?: () => Promise<unknown> };
    }
  ).gpu;
  if (!gpu || typeof gpu.requestAdapter !== 'function') {
    return 'wasm';
  }
  try {
    const adapter = await gpu.requestAdapter();
    return adapter ? 'webgpu' : 'wasm';
  } catch {
    return 'wasm';
  }
}

function linearResampleChannel(
  input: Float32Array,
  sourceRate: number,
  targetRate: number,
  targetLength: number,
): Float32Array {
  const output = new Float32Array(targetLength);
  if (input.length === 0 || targetLength === 0) {
    return output;
  }
  const ratio = sourceRate / targetRate;
  const maxIdx = input.length - 1;
  for (let i = 0; i < targetLength; i++) {
    const srcPos = i * ratio;
    const low = Math.floor(srcPos);
    const high = Math.min(maxIdx, low + 1);
    const frac = srcPos - low;
    const s0 = input[Math.min(maxIdx, low)];
    const s1 = input[high];
    output[i] = s0 + (s1 - s0) * frac;
  }
  return output;
}

/**
 * Resample any non-empty `AudioBuffer` into 44.1 kHz stereo PCM arrays required by HTDemucs.
 * Mono inputs are duplicated cleanly to both left and right channels.
 */
export async function resampleBufferToStereo44100(buffer: AudioBuffer): Promise<StereoPcm44100> {
  if (!buffer || buffer.length <= 0 || buffer.numberOfChannels <= 0) {
    throw new Error('Cannot separate an empty audio buffer.');
  }

  const srcLeft = buffer.getChannelData(0);
  const srcRight = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : srcLeft;

  if (buffer.sampleRate === DEMUCS_SAMPLE_RATE) {
    return {
      left: new Float32Array(srcLeft),
      right: new Float32Array(srcRight),
      sampleRate: DEMUCS_SAMPLE_RATE,
    };
  }

  const targetLength = Math.max(
    1,
    Math.round((buffer.length * DEMUCS_SAMPLE_RATE) / buffer.sampleRate),
  );

  const OfflineCtx =
    typeof globalThis !== 'undefined'
      ? (globalThis.OfflineAudioContext ??
        (globalThis as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
          .webkitOfflineAudioContext)
      : undefined;

  if (typeof OfflineCtx === 'function') {
    try {
      const offline = new OfflineCtx(2, targetLength, DEMUCS_SAMPLE_RATE);
      const sourceBuffer = offline.createBuffer(2, buffer.length, buffer.sampleRate);
      sourceBuffer.getChannelData(0).set(srcLeft);
      sourceBuffer.getChannelData(1).set(srcRight);

      const sourceNode = offline.createBufferSource();
      sourceNode.buffer = sourceBuffer;
      sourceNode.connect(offline.destination);
      sourceNode.start(0);

      const rendered = await offline.startRendering();
      return {
        left: new Float32Array(rendered.getChannelData(0)),
        right: new Float32Array(rendered.getChannelData(1)),
        sampleRate: DEMUCS_SAMPLE_RATE,
      };
    } catch {
      // Fall back to deterministic linear resampling below.
    }
  }

  return {
    left: linearResampleChannel(srcLeft, buffer.sampleRate, DEMUCS_SAMPLE_RATE, targetLength),
    right: linearResampleChannel(srcRight, buffer.sampleRate, DEMUCS_SAMPLE_RATE, targetLength),
    sampleRate: DEMUCS_SAMPLE_RATE,
  };
}

async function defaultLoadRuntime(): Promise<StemRuntimeModules> {
  const [ortModule, demucsModule] = await Promise.all([
    import('onnxruntime-web'),
    import('demucs-web'),
  ]);
  return {
    ort: ortModule as unknown as OrtRuntimeLike,
    demucs: demucsModule as unknown as DemucsModuleLike,
  };
}

function configureOrtEnvironment(ort: OrtRuntimeLike): void {
  if (ort.env?.wasm) {
    // Keep single-threaded WASM so zero COOP/COEP headers are required.
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = ORT_WASM_CDN_BASE;
    ort.env.wasm.proxy = false;
  }
}

function normalizeStemLength(
  left: Float32Array,
  right: Float32Array,
  targetLength: number,
): [Float32Array, Float32Array] {
  if (left.length === targetLength && right.length === targetLength) {
    // Return freshly allocated output arrays without extra copies.
    return [left, right];
  }
  const outLeft = new Float32Array(targetLength);
  const outRight = new Float32Array(targetLength);
  outLeft.set(left.subarray(0, targetLength));
  outRight.set(right.subarray(0, targetLength));
  return [outLeft, outRight];
}

function disposeTensor(tensor: OrtTensorLike | null | undefined): void {
  if (tensor && typeof tensor.dispose === 'function') {
    try {
      tensor.dispose();
    } catch {
      // Ignore double-dispose errors.
    }
  }
}

/**
 * Run HTDemucs segment-by-segment with per-segment `AbortSignal` checks and explicit
 * ONNX tensor `.dispose()` to prevent WebGPU/WASM heap accumulation on long tracks.
 */
async function separateWithTensorDisposal(
  ort: OrtRuntimeLike,
  demucs: DemucsModuleLike,
  session: DemucsSessionLike,
  leftChannel: Float32Array,
  rightChannel: Float32Array,
  signal: AbortSignal | undefined,
  emitProgress: (progress: number, currentSegment: number, totalSegments: number) => void,
): Promise<Record<StemName, DemucsResultStem>> {
  const constants = demucs.CONSTANTS!;
  const trainingSamples = constants.TRAINING_SAMPLES;
  const specBins = constants.MODEL_SPEC_BINS;
  const specFrames = constants.MODEL_SPEC_FRAMES;
  const overlap = constants.SEGMENT_OVERLAP;
  const tracks = constants.TRACKS;
  const totalSamples = leftChannel.length;
  const stride = Math.floor(trainingSamples * (1 - overlap));
  const numSegments = Math.max(1, Math.ceil((totalSamples - trainingSamples) / stride) + 1);

  const outputs = tracks.map(() => ({
    left: new Float32Array(totalSamples),
    right: new Float32Array(totalSamples),
  }));
  const weights = new Float32Array(totalSamples);
  const TensorCtor = ort.Tensor!;
  const inputNames = session.inputNames!;
  const outputNames = session.outputNames!;

  let segmentIdx = 0;
  for (let start = 0; start < totalSamples; start += stride) {
    assertNotAborted(signal);
    const end = Math.min(start + trainingSamples, totalSamples);
    const segmentLength = end - start;

    const segLeft = new Float32Array(trainingSamples);
    const segRight = new Float32Array(trainingSamples);
    segLeft.set(leftChannel.subarray(start, end));
    segRight.set(rightChannel.subarray(start, end));

    const input = demucs.prepareModelInput!(segLeft, segRight);
    const waveformTensor = new TensorCtor('float32', input.waveform, [1, 2, trainingSamples]);
    const magSpecTensor = new TensorCtor('float32', input.magSpec, [1, 4, specBins, specFrames]);
    const feeds: Record<string, OrtTensorLike> = {};
    feeds[inputNames[0]] = waveformTensor;
    if (inputNames.length > 1) {
      feeds[inputNames[1]] = magSpecTensor;
    }

    let inferResults: Record<string, OrtTensorLike> | null = null;
    try {
      inferResults = await session.run!(feeds);
      assertNotAborted(signal);

      let timeData: Float32Array | null = null;
      let timeShape: number[] | null = null;
      let freqData: Float32Array | null = null;

      for (const name of outputNames) {
        const tensor = inferResults[name];
        if (!tensor) continue;
        if (tensor.dims.length === 4 && tensor.dims[2] === 2) {
          timeData = tensor.data;
          timeShape = tensor.dims;
        } else if (tensor.dims.length === 5 && tensor.dims[2] === 4) {
          freqData = tensor.data;
        }
      }

      if (!timeData || !timeShape) {
        throw new Error('Could not find time-domain output tensor');
      }

      let combinedOutputs: Array<{ left: Float32Array; right: Float32Array }> | null = null;
      if (freqData && demucs.standaloneMask && demucs.standaloneIspec) {
        const trackSpecs = demucs.standaloneMask(freqData);
        combinedOutputs = [];
        const numChannels = timeShape[2];
        const samples = timeShape[3];
        for (let t = 0; t < tracks.length; t++) {
          const freqOutput = demucs.standaloneIspec(trackSpecs[t], trainingSamples);
          const left = new Float32Array(samples);
          const right = new Float32Array(samples);
          const base = t * numChannels * samples;
          for (let i = 0; i < samples; i++) {
            left[i] = timeData[base + i] + (freqOutput.left[i] || 0);
            right[i] = timeData[base + samples + i] + (freqOutput.right[i] || 0);
          }
          combinedOutputs.push({ left, right });
        }
      }

      const numTracks = timeShape[1];
      const numChannels = timeShape[2];
      const samples = timeShape[3];
      const overlapWindow = new Float32Array(segmentLength);
      for (let i = 0; i < segmentLength; i++) {
        const fadeIn = Math.min(i / (stride * 0.5), 1);
        const fadeOut = Math.min((segmentLength - i) / (stride * 0.5), 1);
        overlapWindow[i] = Math.min(fadeIn, fadeOut);
      }

      for (let t = 0; t < numTracks; t++) {
        const base = t * numChannels * samples;
        for (let i = 0; i < segmentLength && start + i < totalSamples; i++) {
          const w = overlapWindow[i];
          const lv = combinedOutputs ? combinedOutputs[t].left[i] : timeData[base + i];
          const rv = combinedOutputs ? combinedOutputs[t].right[i] : timeData[base + samples + i];
          outputs[t].left[start + i] += lv * w;
          outputs[t].right[start + i] += rv * w;
        }
      }
      for (let i = 0; i < segmentLength && start + i < totalSamples; i++) {
        weights[start + i] += overlapWindow[i];
      }
    } finally {
      disposeTensor(waveformTensor);
      disposeTensor(magSpecTensor);
      if (inferResults) {
        for (const name of Object.keys(inferResults)) {
          disposeTensor(inferResults[name]);
        }
      }
    }

    segmentIdx += 1;
    emitProgress(segmentIdx / numSegments, segmentIdx, numSegments);
  }

  for (let t = 0; t < tracks.length; t++) {
    for (let i = 0; i < totalSamples; i++) {
      if (weights[i] > 0) {
        outputs[t].left[i] /= weights[i];
        outputs[t].right[i] /= weights[i];
      }
    }
  }

  const mapped = {} as Record<StemName, DemucsResultStem>;
  for (let t = 0; t < tracks.length; t++) {
    mapped[tracks[t]] = outputs[t];
  }
  return mapped;
}

async function releaseProcessor(processor: DemucsProcessorLike | null): Promise<void> {
  const release = processor?.session?.release;
  if (typeof release === 'function') {
    try {
      await release.call(processor?.session);
    } catch {
      // Ignore cleanup errors on already-released sessions.
    }
  }
}

/**
 * Separate an `AudioBuffer` into 4 stereo stems (`vocals`, `drums`, `bass`, `other`)
 * using lazily imported ONNX Runtime Web + HTDemucs. Prefers WebGPU with automatic
 * single-threaded WASM fallback (no COOP/COEP headers required).
 */
export async function separateAudioStems(
  buffer: AudioBuffer,
  options: SeparateAudioStemsOptions = {},
): Promise<SeparateAudioStemsResult> {
  const {
    modelBuffer,
    modelUrl = DEFAULT_HTDEMUCS_MODEL_URL,
    signal,
    onProgress,
    loadRuntime = defaultLoadRuntime,
  } = options;

  assertNotAborted(signal);
  onProgress?.({
    stage: 'resampling',
    progress: 0.04,
    message: 'Preparing 44.1 kHz stereo audio…',
  });

  const stereo = await resampleBufferToStereo44100(buffer);
  assertNotAborted(signal);

  let resolvedModelBuffer: ArrayBuffer | null = modelBuffer ?? null;
  let modelCached: boolean | null = null;

  if (!resolvedModelBuffer) {
    resolvedModelBuffer = await getCachedModelArrayBuffer(modelUrl);
    if (resolvedModelBuffer) {
      modelCached = true;
    } else {
      assertNotAborted(signal);
      onProgress?.({
        stage: 'downloading-model',
        progress: 0,
        message: 'Downloading HTDemucs AI model…',
      });
      const download = await downloadAndCacheStemModel(modelUrl, {
        signal,
        onProgress: (p: ModelDownloadProgress) => {
          if (signal?.aborted) {
            return;
          }
          const mb = (p.loadedBytes / (1024 * 1024)).toFixed(1);
          const totalMb = p.totalBytes ? (p.totalBytes / (1024 * 1024)).toFixed(1) : '?';
          onProgress?.({
            stage: 'downloading-model',
            progress: p.progress,
            message: `Downloading AI model… ${mb} / ${totalMb} MB`,
          });
        },
      });
      resolvedModelBuffer = download.buffer;
      modelCached = download.cached;
    }
  }

  assertNotAborted(signal);
  onProgress?.({
    stage: 'loading-runtime',
    progress: 0.1,
    message: 'Initializing ONNX Runtime…',
  });

  const { ort, demucs } = await loadRuntime();
  configureOrtEnvironment(ort);
  assertNotAborted(signal);

  let accelerator: AiAccelerator = await detectAiAccelerator();
  let lastSepProgress = -1;

  const emitSeparationProgress = (
    progress: number,
    currentSegment: number,
    totalSegments: number,
  ) => {
    if (signal?.aborted) {
      return;
    }
    const safeProgress = Math.max(0, Math.min(1, progress));
    if (safeProgress < lastSepProgress) {
      return;
    }
    lastSepProgress = safeProgress;
    const pct = Math.round(safeProgress * 100);
    onProgress?.({
      stage: 'separating',
      progress: safeProgress,
      message: `Separating stems… segment ${currentSegment}/${totalSegments} (${pct}%)`,
    });
  };

  const createProcessor = (provider: AiAccelerator) =>
    new demucs.DemucsProcessor({
      ort,
      sessionOptions: {
        executionProviders: provider === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'],
        graphOptimizationLevel: 'basic',
      },
      onProgress: (event) => {
        emitSeparationProgress(event.progress, event.currentSegment, event.totalSegments);
      },
    });

  const canUseManualSegmentLoop = (proc: DemucsProcessorLike) =>
    Boolean(
      ort.Tensor &&
        demucs.CONSTANTS &&
        demucs.prepareModelInput &&
        proc.session?.run &&
        proc.session?.inputNames &&
        proc.session?.outputNames,
    );

  const runWithProcessor = async (proc: DemucsProcessorLike) => {
    if (canUseManualSegmentLoop(proc)) {
      return separateWithTensorDisposal(
        ort,
        demucs,
        proc.session!,
        stereo.left,
        stereo.right,
        signal,
        emitSeparationProgress,
      );
    }
    return proc.separate(stereo.left, stereo.right);
  };

  let processor: DemucsProcessorLike | null = createProcessor(accelerator);

  try {
    let rawResult: Record<StemName, DemucsResultStem>;
    try {
      onProgress?.({
        stage: 'loading-model',
        progress: 0.15,
        message:
          accelerator === 'webgpu'
            ? 'Loading HTDemucs onto WebGPU…'
            : 'Loading HTDemucs on WASM CPU…',
      });

      await processor.loadModel(resolvedModelBuffer);
      assertNotAborted(signal);
      onProgress?.({
        stage: 'separating',
        progress: 0,
        message: 'Separating Vocals, Drums, Bass & Other…',
      });

      rawResult = await runWithProcessor(processor);
    } catch (error) {
      if (accelerator !== 'webgpu' || (error instanceof Error && error.name === 'AbortError') || signal?.aborted) {
        throw error;
      }
      await releaseProcessor(processor);
      assertNotAborted(signal);
      accelerator = 'wasm';
      lastSepProgress = -1;
      processor = createProcessor('wasm');
      onProgress?.({
        stage: 'loading-model',
        progress: 0.15,
        message: 'WebGPU unavailable — switching to WASM CPU…',
      });
      await processor.loadModel(resolvedModelBuffer);
      assertNotAborted(signal);
      onProgress?.({
        stage: 'separating',
        progress: 0,
        message: 'Separating Vocals, Drums, Bass & Other…',
      });
      rawResult = await runWithProcessor(processor);
    }

    assertNotAborted(signal);

    onProgress?.({
      stage: 'finalizing',
      progress: 0.98,
      message: 'Finalizing stereo stems…',
    });

    const targetLength = stereo.left.length;
    const stems = {} as Record<StemName, [Float32Array, Float32Array]>;
    for (const stem of STEM_NAMES) {
      const pair = rawResult[stem];
      if (!pair) {
        throw new Error(`Model output is missing stem "${stem}".`);
      }
      stems[stem] = normalizeStemLength(pair.left, pair.right, targetLength);
    }

    return {
      stems: {
        sampleRate: DEMUCS_SAMPLE_RATE,
        length: targetLength,
        stems,
      },
      accelerator,
      modelCached,
    };
  } finally {
    await releaseProcessor(processor);
  }
}
