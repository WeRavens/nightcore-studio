import { create } from 'zustand';
import { detectBpmFromPcm } from '../audio/bpmDetector';
import type { BpmWorkerRequest, BpmWorkerResponse } from '../audio/bpmWorker';
import { generateDemoTrackBuffer } from '../audio/demoTrackGenerator';
import { getAudioEngine } from '../audio/hybridAudioEngine';
import { detectMusicalKeyFromPcm } from '../audio/keyDetector';
import { clampSourceTime } from '../audio/math';
import { clampManualBpm } from '../audio/tapTempo';
import { extractWaveformPeaks } from '../audio/waveformPeaks';
import { encodeWav16Bit } from '../export/wavEncoder';
import type { DetectedMusicalKey, LoopRegion } from '../types/studio';
import { useEditorStore } from './editorStore';

const WAVEFORM_BAR_COUNT = 200;
const MIN_LOOP_SPAN_SECONDS = 0.25;

export interface AudioState {
  buffer: AudioBuffer | null;
  originalBuffer: AudioBuffer | null;
  originalAudioBlob: Blob | null;
  originalDetectedBpm: number | null;
  isBufferModified: boolean;
  audioBlob: Blob | null;
  fileName: string | null;
  duration: number;
  originalBpm: number | null;
  originalKey: DetectedMusicalKey | null;
  originalDetectedKey: DetectedMusicalKey | null;
  isBpmDetecting: boolean;
  isBpmManual: boolean;
  isPlaying: boolean;
  isLooping: boolean;
  loopRegion: LoopRegion | null;
  loopMarkerA: number | null;
  currentTime: number;
  peaks: Float32Array;
  loadAudioFile: (file: File | Blob, fileName?: string) => Promise<void>;
  loadDemoTrack: () => Promise<void>;
  loadProjectAudio: (
    audioBlob: Blob,
    fileName: string,
    fallbackDuration: number,
    fallbackBpm: number | null,
  ) => Promise<void>;
  replaceActiveBuffer: (newBuffer: AudioBuffer) => Promise<void>;
  restoreOriginalBuffer: () => Promise<void>;
  setManualBpm: (bpm: number) => void;
  resetDetectedBpm: () => void;
  togglePlay: () => Promise<void>;
  play: () => Promise<void>;
  pause: () => void;
  seek: (timeSeconds: number) => void;
  setLoop: (loop: boolean) => void;
  setLoopMarkerA: (timeSeconds?: number) => void;
  setLoopMarkerB: (timeSeconds?: number) => void;
  setLoopRegion: (region: LoopRegion | null) => void;
  clearLoopRegion: () => void;
  reset: () => void;
}

let loadGeneration = 0;
let activeBpmWorker: Worker | null = null;
let resolveActiveBpmWorker: ((result: BpmWorkerResponse) => void) | null = null;
let rafHandle: number | null = null;
const trackEndedListeners = new Set<() => void>();

/** Register a listener invoked when playback reaches the end of a non-looping track. */
export function registerTrackEndedListener(listener: () => void): () => void {
  trackEndedListeners.add(listener);
  return () => {
    trackEndedListeners.delete(listener);
  };
}

function notifyTrackEnded(): void {
  for (const listener of trackEndedListeners) {
    try {
      listener();
    } catch {
      // Isolate listener errors from playback state teardown.
    }
  }
}

function stopTimePolling(): void {
  if (
    rafHandle !== null &&
    typeof cancelAnimationFrame === 'function'
  ) {
    cancelAnimationFrame(rafHandle);
  }
  rafHandle = null;
}

function terminateActiveBpmWorker(): void {
  const settle = resolveActiveBpmWorker;
  const worker = activeBpmWorker;
  resolveActiveBpmWorker = null;
  activeBpmWorker = null;
  if (settle) {
    settle({ bpm: null, musicalKey: null });
  } else if (worker) {
    worker.terminate();
  }
}

function hasAudioContext(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    (typeof globalThis.AudioContext === 'function' ||
      typeof (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext === 'function')
  );
}

async function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read audio blob.'));
      reader.readAsArrayBuffer(blob);
    });
  }
  return new Response(blob).arrayBuffer();
}

function extractChannels(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }
  return channels;
}

function mixBufferToMono(buffer: AudioBuffer): Float32Array {
  const { numberOfChannels, length } = buffer;
  if (numberOfChannels <= 0 || length <= 0) {
    return new Float32Array(0);
  }
  if (numberOfChannels === 1) {
    return new Float32Array(buffer.getChannelData(0));
  }

  const mono = new Float32Array(length);
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += channelData[i];
    }
  }
  const scale = 1 / numberOfChannels;
  for (let i = 0; i < length; i++) {
    mono[i] *= scale;
  }
  return mono;
}

async function detectBpmAndKeyWithWorkerOrFallback(
  monoSamples: Float32Array,
  sampleRate: number,
): Promise<BpmWorkerResponse> {
  if (typeof Worker === 'undefined') {
    return {
      bpm: detectBpmFromPcm(monoSamples, sampleRate),
      musicalKey: detectMusicalKeyFromPcm(monoSamples, sampleRate),
    };
  }

  terminateActiveBpmWorker();

  return new Promise<BpmWorkerResponse>((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('../audio/bpmWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve({
        bpm: detectBpmFromPcm(monoSamples, sampleRate),
        musicalKey: detectMusicalKeyFromPcm(monoSamples, sampleRate),
      });
      return;
    }

    let settled = false;
    const settle = (result: BpmWorkerResponse) => {
      if (settled) {
        return;
      }
      settled = true;
      if (activeBpmWorker === worker) {
        activeBpmWorker = null;
        resolveActiveBpmWorker = null;
      }
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      resolve(result);
    };

    activeBpmWorker = worker;
    resolveActiveBpmWorker = settle;

    worker.onmessage = (event: MessageEvent<BpmWorkerResponse>) => {
      settle({
        bpm: event.data?.bpm ?? null,
        musicalKey: event.data?.musicalKey ?? null,
      });
    };

    worker.onerror = () => {
      if (activeBpmWorker === worker) {
        activeBpmWorker = null;
        resolveActiveBpmWorker = null;
      }
      if (settled) {
        return;
      }
      settled = true;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      resolve({
        bpm: detectBpmFromPcm(monoSamples, sampleRate),
        musicalKey: detectMusicalKeyFromPcm(monoSamples, sampleRate),
      });
    };

    const payload: BpmWorkerRequest = { monoSamples, sampleRate };
    worker.postMessage(payload);
  });
}

/** Audio buffer, transport playback, waveform peaks, and async BPM detection store. */
export const useAudioStore = create<AudioState>()((set, get) => {
  const startTimePolling = () => {
    stopTimePolling();
    if (typeof requestAnimationFrame !== 'function') {
      return;
    }

    const tick = () => {
      if (!get().isPlaying) {
        rafHandle = null;
        return;
      }
      const engine = getAudioEngine();
      set({ currentTime: engine.getSourceTimeSeconds() });
      rafHandle = requestAnimationFrame(tick);
    };
    rafHandle = requestAnimationFrame(tick);
  };

  const applyBufferToEngineAndStore = async (options: {
    buffer: AudioBuffer;
    audioBlob: Blob | null;
    fileName?: string;
    originalBuffer?: AudioBuffer | null;
    originalAudioBlob?: Blob | null;
    originalDetectedBpm?: number | null;
    knownKey?: DetectedMusicalKey | null;
    isBufferModified: boolean;
    knownBpm?: number | null;
    pauseBeforeLoad?: boolean;
    expectedGeneration?: number;
  }) => {
    const gen = options.expectedGeneration ?? ++loadGeneration;
    if (gen !== loadGeneration) {
      return;
    }
    terminateActiveBpmWorker();
    stopTimePolling();

    const engine = getAudioEngine();
    if (options.pauseBeforeLoad) {
      try {
        engine.pause();
      } catch {
        // Guarded when AudioContext is absent.
      }
    }
    engine.loadBuffer(options.buffer);
    engine.setLoop(get().isLooping);
    engine.setOnEnded(() => {
      stopTimePolling();
      set({ isPlaying: false, currentTime: get().duration });
      if (!get().isLooping) {
        notifyTrackEnded();
      }
    });

    const channels = extractChannels(options.buffer);
    const peaks = extractWaveformPeaks(channels, WAVEFORM_BAR_COUNT);
    const duration =
      Number.isFinite(options.buffer.duration) && options.buffer.duration > 0
        ? options.buffer.duration
        : 0;

    const basePatch: Partial<AudioState> = {
      buffer: options.buffer,
      audioBlob: options.audioBlob,
      isBufferModified: options.isBufferModified,
      duration,
      isPlaying: false,
      loopRegion: null,
      loopMarkerA: null,
      currentTime: 0,
      peaks,
      ...(options.fileName !== undefined ? { fileName: options.fileName } : {}),
      ...(options.originalBuffer !== undefined ? { originalBuffer: options.originalBuffer } : {}),
      ...(options.originalAudioBlob !== undefined
        ? { originalAudioBlob: options.originalAudioBlob }
        : {}),
      ...(options.originalDetectedBpm !== undefined
        ? { originalDetectedBpm: options.originalDetectedBpm }
        : {}),
    };

    const knownBpm = options.knownBpm ?? null;
    const knownKey = options.knownKey ?? null;
    if (knownBpm !== null) {
      set({
        ...basePatch,
        originalBpm: knownBpm,
        originalKey: knownKey,
        originalDetectedKey: knownKey,
        isBpmDetecting: false,
        isBpmManual: false,
      });
      if (knownKey === null && options.buffer.length >= 2048) {
        const monoSamples = mixBufferToMono(options.buffer);
        const { musicalKey: detectedKey } = await detectBpmAndKeyWithWorkerOrFallback(
          monoSamples,
          options.buffer.sampleRate,
        );
        if (gen === loadGeneration && detectedKey) {
          set({
            originalKey: detectedKey,
            ...(!options.isBufferModified ? { originalDetectedKey: detectedKey } : {}),
          });
        }
      }
      return;
    }

    set({
      ...basePatch,
      originalBpm: null,
      originalKey: null,
      ...(options.isBufferModified ? {} : { originalDetectedKey: null }),
      isBpmDetecting: true,
      isBpmManual: false,
    });

    const monoSamples = mixBufferToMono(options.buffer);
    const { bpm: detectedBpm, musicalKey: detectedKey } =
      await detectBpmAndKeyWithWorkerOrFallback(
        monoSamples,
        options.buffer.sampleRate,
      );
    if (gen !== loadGeneration) {
      return;
    }

    if (get().isBpmManual) {
      if (detectedKey) {
        set({
          originalKey: detectedKey,
          ...(!options.isBufferModified ? { originalDetectedKey: detectedKey } : {}),
        });
      }
      return;
    }

    set({
      originalBpm: detectedBpm,
      originalKey: detectedKey,
      isBpmDetecting: false,
      ...(!options.isBufferModified
        ? { originalDetectedBpm: detectedBpm, originalDetectedKey: detectedKey }
        : {}),
    });
  };

  const applyDecodedBuffer = async (
    buffer: AudioBuffer,
    audioBlob: Blob | null,
    fileName: string,
    knownBpm: number | null = null,
    expectedGeneration?: number,
  ) =>
    applyBufferToEngineAndStore({
      buffer,
      audioBlob,
      fileName,
      originalBuffer: buffer,
      originalAudioBlob: audioBlob,
      originalDetectedBpm: knownBpm,
      isBufferModified: false,
      knownBpm,
      expectedGeneration,
    });

  return {
    buffer: null,
    originalBuffer: null,
    originalAudioBlob: null,
    originalDetectedBpm: null,
    isBufferModified: false,
    audioBlob: null,
    fileName: null,
    duration: 0,
    originalBpm: null,
    originalKey: null,
    originalDetectedKey: null,
    isBpmDetecting: false,
    isBpmManual: false,
    isPlaying: false,
    isLooping: false,
    loopRegion: null,
    loopMarkerA: null,
    currentTime: 0,
    peaks: new Float32Array(0),

    loadAudioFile: async (file, explicitName) => {
      const gen = ++loadGeneration;
      terminateActiveBpmWorker();
      const resolvedName =
        explicitName ??
        ('name' in file && typeof file.name === 'string' && file.name
          ? file.name
          : 'Untitled Track');
      const arrayBuffer = await readBlobAsArrayBuffer(file);
      if (gen !== loadGeneration) {
        return;
      }
      const buffer = await getAudioEngine().decodeAudioData(arrayBuffer);
      if (gen !== loadGeneration) {
        return;
      }
      await applyDecodedBuffer(buffer, file, resolvedName, null, gen);
    },

    loadDemoTrack: async () => {
      const gen = ++loadGeneration;
      terminateActiveBpmWorker();
      const buffer = await generateDemoTrackBuffer();
      if (gen !== loadGeneration) {
        return;
      }
      await applyDecodedBuffer(buffer, null, 'Nightcore Demo (128 BPM)', null, gen);
    },

    loadProjectAudio: async (audioBlob, fileName, fallbackDuration, fallbackBpm) => {
      const gen = ++loadGeneration;
      terminateActiveBpmWorker();
      if (!hasAudioContext()) {
        stopTimePolling();
        set({
          buffer: null,
          originalBuffer: null,
          originalAudioBlob: audioBlob,
          originalDetectedBpm: fallbackBpm,
          isBufferModified: false,
          audioBlob,
          fileName,
          duration: fallbackDuration,
          originalBpm: fallbackBpm,
          originalKey: null,
          originalDetectedKey: null,
          isBpmDetecting: false,
          isBpmManual: false,
          isPlaying: false,
          loopRegion: null,
          loopMarkerA: null,
          currentTime: 0,
          peaks: new Float32Array(0),
        });
        return;
      }

      const arrayBuffer = await readBlobAsArrayBuffer(audioBlob);
      if (gen !== loadGeneration) {
        return;
      }
      const buffer = await getAudioEngine().decodeAudioData(arrayBuffer);
      if (gen !== loadGeneration) {
        return;
      }
      await applyDecodedBuffer(buffer, audioBlob, fileName, fallbackBpm, gen);
    },

    replaceActiveBuffer: async (newBuffer) => {
      const channels = extractChannels(newBuffer);
      const audioBlob = encodeWav16Bit(channels, newBuffer.sampleRate);
      await applyBufferToEngineAndStore({
        buffer: newBuffer,
        audioBlob,
        isBufferModified: true,
        pauseBeforeLoad: true,
      });
    },

    restoreOriginalBuffer: async () => {
      const { originalBuffer, originalAudioBlob, originalDetectedBpm, originalDetectedKey } = get();
      if (!originalBuffer) {
        return;
      }
      const audioBlob =
        originalAudioBlob ??
        encodeWav16Bit(extractChannels(originalBuffer), originalBuffer.sampleRate);
      await applyBufferToEngineAndStore({
        buffer: originalBuffer,
        audioBlob,
        isBufferModified: false,
        knownBpm: originalDetectedBpm,
        knownKey: originalDetectedKey,
        pauseBeforeLoad: true,
      });
    },

    setManualBpm: (bpm) => {
      if (!Number.isFinite(bpm)) {
        return;
      }
      // Keep an in-flight worker alive so musical key detection still finishes;
      // isBpmManual guards against overwriting the user's manual BPM.
      if (get().originalKey !== null) {
        terminateActiveBpmWorker();
      }
      set({
        originalBpm: clampManualBpm(bpm),
        isBpmManual: true,
        isBpmDetecting: false,
      });
    },

    resetDetectedBpm: () => {
      set({
        originalBpm: get().originalDetectedBpm,
        isBpmManual: false,
      });
    },

    togglePlay: async () => {
      const { isPlaying, buffer, isLooping } = get();
      const engine = getAudioEngine();

      if (isPlaying) {
        engine.pause();
        stopTimePolling();
        set({
          isPlaying: false,
          currentTime: engine.getSourceTimeSeconds(),
        });
        return;
      }

      if (!buffer) {
        return;
      }

      const editorState = useEditorStore.getState();
      engine.updateParams(editorState.params);
      engine.setABMode(editorState.abMode);
      engine.setLoop(isLooping);
      engine.setOnEnded(() => {
        stopTimePolling();
        set({ isPlaying: false, currentTime: get().duration });
        if (!get().isLooping) {
          notifyTrackEnded();
        }
      });

      await engine.play();
      if (engine.getIsPlaying()) {
        set({ isPlaying: true });
        startTimePolling();
      }
    },

    play: async () => {
      const { isPlaying, buffer, isLooping } = get();
      if (isPlaying || !buffer) {
        return;
      }
      const engine = getAudioEngine();
      const editorState = useEditorStore.getState();
      engine.updateParams(editorState.params);
      engine.setABMode(editorState.abMode);
      engine.setLoop(isLooping);
      engine.setOnEnded(() => {
        stopTimePolling();
        set({ isPlaying: false, currentTime: get().duration });
        if (!get().isLooping) {
          notifyTrackEnded();
        }
      });

      await engine.play();
      if (engine.getIsPlaying()) {
        set({ isPlaying: true });
        startTimePolling();
      }
    },

    pause: () => {
      if (!get().isPlaying) {
        return;
      }
      const engine = getAudioEngine();
      engine.pause();
      stopTimePolling();
      set({
        isPlaying: false,
        currentTime: engine.getSourceTimeSeconds(),
      });
    },

    seek: (timeSeconds) => {
      const clamped = clampSourceTime(timeSeconds, get().duration);
      const engine = getAudioEngine();
      engine.seek(clamped);
      set({
        currentTime: get().buffer ? engine.getSourceTimeSeconds() : clamped,
      });
    },

    setLoop: (loop) => {
      const nextLoop = Boolean(loop);
      getAudioEngine().setLoop(nextLoop);
      set({ isLooping: nextLoop });
    },

    setLoopMarkerA: (timeSeconds) => {
      const { duration, currentTime, loopRegion } = get();
      if (duration <= MIN_LOOP_SPAN_SECONDS) {
        return;
      }
      const a = clampSourceTime(timeSeconds ?? currentTime, duration);
      if (loopRegion && loopRegion.endSec - a >= MIN_LOOP_SPAN_SECONDS) {
        const nextRegion: LoopRegion = { startSec: a, endSec: loopRegion.endSec };
        getAudioEngine().setLoopRegion(nextRegion);
        set({ loopMarkerA: a, loopRegion: nextRegion });
      } else {
        getAudioEngine().setLoopRegion(null);
        set({ loopMarkerA: a, loopRegion: null });
      }
    },

    setLoopMarkerB: (timeSeconds) => {
      const { duration, currentTime, loopMarkerA, loopRegion } = get();
      if (duration <= MIN_LOOP_SPAN_SECONDS) {
        return;
      }
      const b = clampSourceTime(timeSeconds ?? currentTime, duration);
      const anchorA = loopMarkerA ?? loopRegion?.startSec ?? 0;
      const startSec = Math.min(anchorA, b);
      const endSec = Math.max(anchorA, b);
      if (endSec - startSec < MIN_LOOP_SPAN_SECONDS) {
        return;
      }
      const nextRegion: LoopRegion = { startSec, endSec };
      const engine = getAudioEngine();
      engine.setLoop(true);
      engine.setLoopRegion(nextRegion);
      set({
        loopMarkerA: startSec,
        loopRegion: nextRegion,
        isLooping: true,
      });
    },

    setLoopRegion: (region) => {
      const { duration } = get();
      if (!region || duration <= MIN_LOOP_SPAN_SECONDS) {
        getAudioEngine().setLoopRegion(null);
        set({ loopRegion: null, loopMarkerA: null });
        return;
      }
      const startSec = clampSourceTime(Math.min(region.startSec, region.endSec), duration);
      const endSec = clampSourceTime(Math.max(region.startSec, region.endSec), duration);
      if (endSec - startSec < MIN_LOOP_SPAN_SECONDS) {
        getAudioEngine().setLoopRegion(null);
        set({ loopRegion: null, loopMarkerA: null });
        return;
      }
      const nextRegion: LoopRegion = { startSec, endSec };
      getAudioEngine().setLoopRegion(nextRegion);
      set({ loopRegion: nextRegion, loopMarkerA: startSec });
    },

    clearLoopRegion: () => {
      getAudioEngine().setLoopRegion(null);
      set({ loopRegion: null, loopMarkerA: null });
    },

    reset: () => {
      loadGeneration++;
      terminateActiveBpmWorker();
      stopTimePolling();
      try {
        const engine = getAudioEngine();
        engine.pause();
        engine.setLoopRegion(null);
      } catch {
        // Guarded when AudioContext is absent.
      }
      set({
        buffer: null,
        originalBuffer: null,
        originalAudioBlob: null,
        originalDetectedBpm: null,
        isBufferModified: false,
        audioBlob: null,
        fileName: null,
        duration: 0,
        originalBpm: null,
        originalKey: null,
        originalDetectedKey: null,
        isBpmDetecting: false,
        isBpmManual: false,
        isPlaying: false,
        isLooping: false,
        loopRegion: null,
        loopMarkerA: null,
        currentTime: 0,
        peaks: new Float32Array(0),
      });
    },
  };
});
