import { create } from 'zustand';
import { detectBpmFromPcm } from '../audio/bpmDetector';
import type { BpmWorkerRequest, BpmWorkerResponse } from '../audio/bpmWorker';
import { generateDemoTrackBuffer } from '../audio/demoTrackGenerator';
import { getAudioEngine } from '../audio/hybridAudioEngine';
import { clampSourceTime } from '../audio/math';
import { extractWaveformPeaks } from '../audio/waveformPeaks';
import { useEditorStore } from './editorStore';

const WAVEFORM_BAR_COUNT = 200;

export interface AudioState {
  buffer: AudioBuffer | null;
  audioBlob: Blob | null;
  fileName: string | null;
  duration: number;
  originalBpm: number | null;
  isBpmDetecting: boolean;
  isPlaying: boolean;
  isLooping: boolean;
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
  togglePlay: () => Promise<void>;
  pause: () => void;
  seek: (timeSeconds: number) => void;
  setLoop: (loop: boolean) => void;
  reset: () => void;
}

let loadGeneration = 0;
let activeBpmWorker: Worker | null = null;
let rafHandle: number | null = null;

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
  if (activeBpmWorker) {
    activeBpmWorker.terminate();
    activeBpmWorker = null;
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

async function detectBpmWithWorkerOrFallback(
  monoSamples: Float32Array,
  sampleRate: number,
): Promise<number | null> {
  if (typeof Worker === 'undefined') {
    return detectBpmFromPcm(monoSamples, sampleRate);
  }

  return new Promise<number | null>((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('../audio/bpmWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve(detectBpmFromPcm(monoSamples, sampleRate));
      return;
    }

    activeBpmWorker = worker;
    const cleanup = () => {
      if (activeBpmWorker === worker) {
        activeBpmWorker = null;
      }
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<BpmWorkerResponse>) => {
      cleanup();
      resolve(event.data?.bpm ?? null);
    };

    worker.onerror = () => {
      cleanup();
      resolve(detectBpmFromPcm(monoSamples, sampleRate));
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

  const applyDecodedBuffer = async (
    buffer: AudioBuffer,
    audioBlob: Blob | null,
    fileName: string,
    knownBpm: number | null = null,
  ) => {
    const gen = ++loadGeneration;
    terminateActiveBpmWorker();
    stopTimePolling();

    const engine = getAudioEngine();
    engine.loadBuffer(buffer);
    engine.setLoop(get().isLooping);
    engine.setOnEnded(() => {
      stopTimePolling();
      set({ isPlaying: false, currentTime: get().duration });
    });

    const channels = extractChannels(buffer);
    const peaks = extractWaveformPeaks(channels, WAVEFORM_BAR_COUNT);
    const duration =
      Number.isFinite(buffer.duration) && buffer.duration > 0 ? buffer.duration : 0;

    if (knownBpm !== null) {
      set({
        buffer,
        audioBlob,
        fileName,
        duration,
        originalBpm: knownBpm,
        isBpmDetecting: false,
        isPlaying: false,
        currentTime: 0,
        peaks,
      });
      return;
    }

    set({
      buffer,
      audioBlob,
      fileName,
      duration,
      originalBpm: null,
      isBpmDetecting: true,
      isPlaying: false,
      currentTime: 0,
      peaks,
    });

    const monoSamples = mixBufferToMono(buffer);
    const detectedBpm = await detectBpmWithWorkerOrFallback(monoSamples, buffer.sampleRate);
    if (gen !== loadGeneration) {
      return;
    }

    set({
      originalBpm: detectedBpm,
      isBpmDetecting: false,
    });
  };

  return {
    buffer: null,
    audioBlob: null,
    fileName: null,
    duration: 0,
    originalBpm: null,
    isBpmDetecting: false,
    isPlaying: false,
    isLooping: false,
    currentTime: 0,
    peaks: new Float32Array(0),

    loadAudioFile: async (file, explicitName) => {
      const resolvedName =
        explicitName ??
        ('name' in file && typeof file.name === 'string' && file.name
          ? file.name
          : 'Untitled Track');
      const arrayBuffer = await readBlobAsArrayBuffer(file);
      const buffer = await getAudioEngine().decodeAudioData(arrayBuffer);
      await applyDecodedBuffer(buffer, file, resolvedName);
    },

    loadDemoTrack: async () => {
      const buffer = await generateDemoTrackBuffer();
      await applyDecodedBuffer(buffer, null, 'Nightcore Demo (128 BPM)');
    },

    loadProjectAudio: async (audioBlob, fileName, fallbackDuration, fallbackBpm) => {
      if (!hasAudioContext()) {
        stopTimePolling();
        set({
          buffer: null,
          audioBlob,
          fileName,
          duration: fallbackDuration,
          originalBpm: fallbackBpm,
          isBpmDetecting: false,
          isPlaying: false,
          currentTime: 0,
          peaks: new Float32Array(0),
        });
        return;
      }

      const arrayBuffer = await readBlobAsArrayBuffer(audioBlob);
      const buffer = await getAudioEngine().decodeAudioData(arrayBuffer);
      await applyDecodedBuffer(buffer, audioBlob, fileName, fallbackBpm);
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
      getAudioEngine().seek(clamped);
      set({ currentTime: clamped });
    },

    setLoop: (loop) => {
      const nextLoop = Boolean(loop);
      getAudioEngine().setLoop(nextLoop);
      set({ isLooping: nextLoop });
    },

    reset: () => {
      loadGeneration++;
      terminateActiveBpmWorker();
      stopTimePolling();
      try {
        getAudioEngine().pause();
      } catch {
        // Guarded when AudioContext is absent.
      }
      set({
        buffer: null,
        audioBlob: null,
        fileName: null,
        duration: 0,
        originalBpm: null,
        isBpmDetecting: false,
        isPlaying: false,
        isLooping: false,
        currentTime: 0,
        peaks: new Float32Array(0),
      });
    },
  };
});
