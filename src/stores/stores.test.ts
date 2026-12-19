// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_PRESETS, getPresetById } from '../audio/presets';
import * as bpmDetectorModule from '../audio/bpmDetector';
import * as demoTrackGeneratorModule from '../audio/demoTrackGenerator';
import * as hybridAudioEngineModule from '../audio/hybridAudioEngine';
import * as wavEncoderModule from '../export/wavEncoder';
import { db } from '../storage/db';
import { saveCustomPreset, saveLibraryItem, saveProject } from '../storage/studioStorage';
import { useAudioStore } from './audioStore';
import { useEditorStore } from './editorStore';
import { useLibraryStore } from './libraryStore';
import { useUiStore } from './uiStore';
import { useVideoMakerStore } from './videoMakerStore';
import { useVisualizerStore } from './visualizerStore';

function createMockAudioBuffer(durationSeconds = 4, sampleRate = 44100): AudioBuffer {
  const length = Math.round(durationSeconds * sampleRate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);

  // Create a rhythmic 120 BPM pulse (beat every 0.5s) so BPM detection can evaluate PCM.
  const beatSamples = Math.round(0.5 * sampleRate);
  for (let i = 0; i < length; i++) {
    const posInBeat = i % beatSamples;
    const env = posInBeat < 2000 ? Math.exp(-posInBeat / 400) : 0.02;
    const sample = env * Math.sin((2 * Math.PI * 110 * i) / sampleRate);
    left[i] = sample;
    right[i] = sample;
  }

  return {
    sampleRate,
    length,
    duration: durationSeconds,
    numberOfChannels: 2,
    getChannelData: (channel: number) => (channel === 0 ? left : right),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

describe('Zustand Studio Stores', () => {
  beforeEach(async () => {
    await db.open();
    await db.transaction(
      'rw',
      [db.projects, db.libraryItems, db.customPresets, db.mediaBlobs],
      async () => {
        await Promise.all([
          db.projects.clear(),
          db.libraryItems.clear(),
          db.customPresets.clear(),
          db.mediaBlobs.clear(),
        ]);
      },
    );

    useEditorStore.getState().resetAll();
    useVisualizerStore.getState().resetConfig();
    useVideoMakerStore.getState().resetConfig();
    useUiStore.setState({
      activeRoute: 'dashboard',
      projectId: null,
      projectName: 'Untitled Project',
      isExportModalOpen: false,
      exportOverride: null,
      toasts: [],
    });
    useLibraryStore.setState({
      projects: [],
      libraryItems: [],
      customPresets: [],
      storageUsage: { usedBytes: 0, quotaBytes: 0 },
      isLoading: false,
    });
    useAudioStore.setState({
      buffer: null,
      originalBuffer: null,
      originalAudioBlob: null,
      originalDetectedBpm: null,
      isBufferModified: false,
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('useEditorStore', () => {
    it('links speed and pitch in varispeed mode: setSpeed(1.25) -> ~3.86 st, setPitch(0) -> speed 1.0', () => {
      const store = useEditorStore.getState();
      expect(store.params.linked).toBe(true);

      store.setSpeed(1.25);
      expect(useEditorStore.getState().params.speed).toBe(1.25);
      expect(useEditorStore.getState().params.pitchSemitones).toBeCloseTo(3.86, 2);

      useEditorStore.getState().setPitch(0);
      expect(useEditorStore.getState().params.pitchSemitones).toBe(0);
      expect(useEditorStore.getState().params.speed).toBe(1.0);
    });

    it('toggleLink() switches linked: false and keeps speed and pitch independent', () => {
      const store = useEditorStore.getState();
      store.setSpeed(1.25);
      store.toggleLink();

      expect(useEditorStore.getState().params.linked).toBe(false);
      const pitchBefore = useEditorStore.getState().params.pitchSemitones;

      useEditorStore.getState().setSpeed(1.5);
      expect(useEditorStore.getState().params.speed).toBe(1.5);
      expect(useEditorStore.getState().params.pitchSemitones).toBe(pitchBefore);

      useEditorStore.getState().setPitch(-2.5);
      expect(useEditorStore.getState().params.pitchSemitones).toBe(-2.5);
      expect(useEditorStore.getState().params.speed).toBe(1.5);
    });

    it('applyPreset("vocal-boost") sets unlinked speed 1.2 / pitch +4.0 without mutating BUILTIN_PRESETS', () => {
      const originalBands = [...getPresetById('vocal-boost')!.params.eqBands];

      useEditorStore.getState().applyPreset('vocal-boost');

      const { params } = useEditorStore.getState();
      expect(params.activePresetId).toBe('vocal-boost');
      expect(params.linked).toBe(false);
      expect(params.speed).toBe(1.2);
      expect(params.pitchSemitones).toBe(4.0);
      expect(params.eqBands).toEqual([-2, -1, 4, 4, 2]);

      // Mutate store EQ band and verify BUILTIN_PRESETS remains untouched.
      useEditorStore.getState().setEqBand(0, 9);
      expect(useEditorStore.getState().params.eqBands[0]).toBe(9);
      expect(useEditorStore.getState().params.activePresetId).toBeNull();
      expect(BUILTIN_PRESETS.find((p) => p.id === 'vocal-boost')?.params.eqBands).toEqual(
        originalBands,
      );
    });

    it('toggleABMode() flips B <-> A and safely wires updates to HybridAudioEngine without AudioContext', () => {
      const mockEngine = {
        updateParams: vi.fn(),
        setABMode: vi.fn(),
      } as unknown as hybridAudioEngineModule.HybridAudioEngine;
      vi.spyOn(hybridAudioEngineModule, 'getAudioEngine').mockReturnValue(mockEngine);

      expect(useEditorStore.getState().abMode).toBe('B');

      useEditorStore.getState().toggleABMode();
      expect(useEditorStore.getState().abMode).toBe('A');
      expect(mockEngine.setABMode).toHaveBeenCalledWith('A');

      useEditorStore.getState().toggleABMode();
      expect(useEditorStore.getState().abMode).toBe('B');
      expect(mockEngine.setABMode).toHaveBeenCalledWith('B');

      useEditorStore.getState().setVolume(130);
      expect(mockEngine.updateParams).toHaveBeenCalled();
    });

    it('clamps volume, bass, treble, reverb, and EQ parameters and supports toggleEqBypass / resetEq', () => {
      const store = useEditorStore.getState();
      store.setVolume(200);
      store.setBass(-20);
      store.setTreble(25);
      store.setReverbMix(120);
      store.setReverbDecay(5.0);
      store.setEqBand(2, 18);
      store.toggleEqBypass();

      const updated = useEditorStore.getState().params;
      expect(updated.volume).toBe(150);
      expect(updated.bassDb).toBe(-12);
      expect(updated.trebleDb).toBe(12);
      expect(updated.reverbMix).toBe(100);
      expect(updated.reverbDecay).toBe(3.8);
      expect(updated.eqBands[2]).toBe(12);
      expect(updated.eqEnabled).toBe(false);

      useEditorStore.getState().resetEq();
      expect(useEditorStore.getState().params.eqBands).toEqual([0, 0, 0, 0, 0]);
      expect(useEditorStore.getState().params.eqEnabled).toBe(true);
    });
  });

  describe('useAudioStore', () => {
    it('loads an audio file, extracts peaks, and falls back to detectBpmFromPcm when Worker is undefined', async () => {
      vi.stubGlobal('Worker', undefined);
      const mockBuffer = createMockAudioBuffer(4, 44100);
      const mockEngine = {
        decodeAudioData: vi.fn().mockResolvedValue(mockBuffer),
        loadBuffer: vi.fn(),
        setOnEnded: vi.fn(),
        setLoop: vi.fn(),
        seek: vi.fn(),
        pause: vi.fn(),
        play: vi.fn(),
        updateParams: vi.fn(),
        setABMode: vi.fn(),
        getIsPlaying: vi.fn().mockReturnValue(false),
        getSourceTimeSeconds: vi.fn().mockReturnValue(0),
      } as unknown as hybridAudioEngineModule.HybridAudioEngine;
      vi.spyOn(hybridAudioEngineModule, 'getAudioEngine').mockReturnValue(mockEngine);

      const file = new File([new Uint8Array([1, 2, 3, 4])], 'nightcore-test.mp3', {
        type: 'audio/mpeg',
      });
      await useAudioStore.getState().loadAudioFile(file);

      const state = useAudioStore.getState();
      expect(state.buffer).toBe(mockBuffer);
      expect(state.fileName).toBe('nightcore-test.mp3');
      expect(state.duration).toBe(4);
      expect(state.peaks.length).toBeGreaterThan(0);
      expect(state.isBpmDetecting).toBe(false);
      expect(state.originalBpm).toBeGreaterThanOrEqual(60);
      expect(mockEngine.loadBuffer).toHaveBeenCalledWith(mockBuffer);
    });

    it('supports seek clamping and setLoop', () => {
      const mockEngine = {
        seek: vi.fn(),
        setLoop: vi.fn(),
      } as unknown as hybridAudioEngineModule.HybridAudioEngine;
      vi.spyOn(hybridAudioEngineModule, 'getAudioEngine').mockReturnValue(mockEngine);

      useAudioStore.setState({ duration: 100 });
      useAudioStore.getState().seek(150);
      expect(useAudioStore.getState().currentTime).toBe(100);
      expect(mockEngine.seek).toHaveBeenCalledWith(100);

      useAudioStore.getState().setLoop(true);
      expect(useAudioStore.getState().isLooping).toBe(true);
      expect(mockEngine.setLoop).toHaveBeenCalledWith(true);
    });

    it('uses Worker for BPM detection when Worker is available and handles togglePlay', async () => {
      const terminateSpy = vi.fn();
      class MockWorker {
        onmessage: ((event: MessageEvent<{ bpm: number | null }>) => void) | null = null;
        onerror: (() => void) | null = null;
        postMessage = vi.fn(() => {
          queueMicrotask(() => {
            this.onmessage?.({ data: { bpm: 132 } } as MessageEvent<{ bpm: number | null }>);
          });
        });
        terminate = terminateSpy;
      }
      vi.stubGlobal('Worker', MockWorker);

      const mockBuffer = createMockAudioBuffer(4, 44100);
      let playing = false;
      const callbacks: { onEnded: (() => void) | null } = { onEnded: null };
      const mockEngine = {
        decodeAudioData: vi.fn().mockResolvedValue(mockBuffer),
        loadBuffer: vi.fn(),
        setOnEnded: vi.fn((cb: (() => void) | null) => {
          callbacks.onEnded = cb;
        }),
        setLoop: vi.fn(),
        seek: vi.fn(),
        pause: vi.fn(() => {
          playing = false;
        }),
        play: vi.fn(async () => {
          playing = true;
        }),
        updateParams: vi.fn(),
        setABMode: vi.fn(),
        getIsPlaying: vi.fn(() => playing),
        getSourceTimeSeconds: vi.fn(() => 1.5),
      } as unknown as hybridAudioEngineModule.HybridAudioEngine;
      vi.spyOn(hybridAudioEngineModule, 'getAudioEngine').mockReturnValue(mockEngine);

      const file = new File([new Uint8Array([1, 2, 3])], 'worker-bpm.mp3', {
        type: 'audio/mpeg',
      });
      await useAudioStore.getState().loadAudioFile(file);

      expect(useAudioStore.getState().originalBpm).toBe(132);
      expect(terminateSpy).toHaveBeenCalled();

      await useAudioStore.getState().togglePlay();
      expect(useAudioStore.getState().isPlaying).toBe(true);
      expect(mockEngine.play).toHaveBeenCalled();

      await useAudioStore.getState().togglePlay();
      expect(useAudioStore.getState().isPlaying).toBe(false);
      expect(useAudioStore.getState().currentTime).toBe(1.5);

      await useAudioStore.getState().togglePlay();
      callbacks.onEnded?.();
      expect(useAudioStore.getState().isPlaying).toBe(false);
      expect(useAudioStore.getState().currentTime).toBe(4);
    });

    it('cancels stale loadAudioFile when superseded by loadDemoTrack and settles pending BPM worker cleanly', async () => {
      let resolveWorkerBpm: (() => void) | null = null;
      const terminateSpy = vi.fn();
      class HangingThenRespondingWorker {
        onmessage: ((event: MessageEvent<{ bpm: number | null }>) => void) | null = null;
        onerror: (() => void) | null = null;
        postMessage = vi.fn(() => {
          resolveWorkerBpm = () => {
            this.onmessage?.({ data: { bpm: 140 } } as MessageEvent<{ bpm: number | null }>);
          };
        });
        terminate = terminateSpy;
      }
      vi.stubGlobal('Worker', HangingThenRespondingWorker);

      const slowBuffer = createMockAudioBuffer(6, 44100);
      const demoBuffer = createMockAudioBuffer(4, 44100);

      let resolveSlowDecode!: (buf: AudioBuffer) => void;
      const slowDecodePromise = new Promise<AudioBuffer>((resolve) => {
        resolveSlowDecode = resolve;
      });

      const mockEngine = {
        decodeAudioData: vi.fn().mockReturnValueOnce(slowDecodePromise),
        loadBuffer: vi.fn(),
        setOnEnded: vi.fn(),
        setLoop: vi.fn(),
        seek: vi.fn(),
        pause: vi.fn(),
        play: vi.fn(),
        updateParams: vi.fn(),
        setABMode: vi.fn(),
        getIsPlaying: vi.fn().mockReturnValue(false),
        getSourceTimeSeconds: vi.fn().mockReturnValue(0),
      } as unknown as hybridAudioEngineModule.HybridAudioEngine;
      vi.spyOn(hybridAudioEngineModule, 'getAudioEngine').mockReturnValue(mockEngine);
      vi.spyOn(demoTrackGeneratorModule, 'generateDemoTrackBuffer').mockResolvedValue(demoBuffer);

      // Start slow file decode, then immediately supersede with loadDemoTrack.
      const slowFile = new File([new Uint8Array([1, 2, 3])], 'slow-track.mp3', {
        type: 'audio/mpeg',
      });
      const slowLoadPromise = useAudioStore.getState().loadAudioFile(slowFile);
      const demoLoadPromise = useAudioStore.getState().loadDemoTrack();

      // Wait until demoBuffer has been applied and its BPM worker has started.
      await vi.waitFor(() => {
        expect(useAudioStore.getState().buffer).toBe(demoBuffer);
        expect(resolveWorkerBpm).not.toBeNull();
      });

      // Now finish the stale slow decode — it must NOT overwrite demoBuffer.
      resolveSlowDecode(slowBuffer);
      await slowLoadPromise;
      expect(useAudioStore.getState().buffer).toBe(demoBuffer);
      expect(useAudioStore.getState().fileName).toBe('Nightcore Demo (128 BPM)');
      expect(mockEngine.loadBuffer).toHaveBeenCalledTimes(1);

      // Supersede active BPM worker with reset() — pending demoLoadPromise must resolve instead of hanging.
      useAudioStore.getState().reset();
      await expect(demoLoadPromise).resolves.toBeUndefined();
      expect(terminateSpy).toHaveBeenCalled();
      expect(useAudioStore.getState().buffer).toBeNull();
    });

    it('supports non-destructive replaceActiveBuffer and restoreOriginalBuffer while preserving original blob and BPM', async () => {
      vi.stubGlobal('Worker', undefined);
      const wavSpy = vi.spyOn(wavEncoderModule, 'encodeWav16Bit');
      const bpmSpy = vi.spyOn(bpmDetectorModule, 'detectBpmFromPcm');
      const initialBuffer = createMockAudioBuffer(4, 44100);
      const modifiedBuffer = createMockAudioBuffer(3, 44100);

      const mockEngine = {
        decodeAudioData: vi.fn().mockResolvedValue(initialBuffer),
        loadBuffer: vi.fn(),
        setOnEnded: vi.fn(),
        setLoop: vi.fn(),
        seek: vi.fn(),
        pause: vi.fn(),
        play: vi.fn(),
        updateParams: vi.fn(),
        setABMode: vi.fn(),
        getIsPlaying: vi.fn().mockReturnValue(false),
        getSourceTimeSeconds: vi.fn().mockReturnValue(0),
      } as unknown as hybridAudioEngineModule.HybridAudioEngine;
      vi.spyOn(hybridAudioEngineModule, 'getAudioEngine').mockReturnValue(mockEngine);

      // Early return when no originalBuffer is loaded
      await useAudioStore.getState().restoreOriginalBuffer();
      expect(mockEngine.loadBuffer).not.toHaveBeenCalled();

      const file = new File([new Uint8Array([1, 2, 3])], 'source.mp3', {
        type: 'audio/mpeg',
      });
      await useAudioStore.getState().loadAudioFile(file);
      const initialBpm = useAudioStore.getState().originalBpm;

      expect(useAudioStore.getState().buffer).toBe(initialBuffer);
      expect(useAudioStore.getState().originalBuffer).toBe(initialBuffer);
      expect(useAudioStore.getState().originalAudioBlob).toBe(file);
      expect(useAudioStore.getState().originalDetectedBpm).toBe(initialBpm);
      expect(useAudioStore.getState().isBufferModified).toBe(false);
      expect(bpmSpy).toHaveBeenCalledTimes(1);

      // Simulate active playback before replacing the buffer
      useAudioStore.setState({ isPlaying: true, currentTime: 1.75 });
      await useAudioStore.getState().replaceActiveBuffer(modifiedBuffer);

      const modifiedState = useAudioStore.getState();
      expect(mockEngine.pause).toHaveBeenCalledTimes(1);
      expect(mockEngine.loadBuffer).toHaveBeenLastCalledWith(modifiedBuffer);
      expect(modifiedState.buffer).toBe(modifiedBuffer);
      expect(modifiedState.originalBuffer).toBe(initialBuffer);
      expect(modifiedState.originalAudioBlob).toBe(file);
      expect(modifiedState.originalDetectedBpm).toBe(initialBpm);
      expect(modifiedState.isBufferModified).toBe(true);
      expect(modifiedState.fileName).toBe('source.mp3');
      expect(modifiedState.duration).toBe(3);
      expect(modifiedState.currentTime).toBe(0);
      expect(modifiedState.isPlaying).toBe(false);
      expect(modifiedState.peaks.length).toBeGreaterThan(0);
      expect(modifiedState.isBpmDetecting).toBe(false);
      expect(modifiedState.originalBpm).toBeGreaterThanOrEqual(60);
      expect(modifiedState.audioBlob).toBeInstanceOf(Blob);
      expect(modifiedState.audioBlob?.type).toBe('audio/wav');
      expect(modifiedState.audioBlob?.size).toBeGreaterThan(44);
      expect(wavSpy).toHaveBeenCalledTimes(1);
      expect(bpmSpy).toHaveBeenCalledTimes(2);

      // Restore original buffer non-destructively without re-encoding WAV or re-running BPM detection
      useAudioStore.setState({ isPlaying: true, currentTime: 0.5 });
      await useAudioStore.getState().restoreOriginalBuffer();

      const restoredState = useAudioStore.getState();
      expect(mockEngine.pause).toHaveBeenCalledTimes(2);
      expect(mockEngine.loadBuffer).toHaveBeenLastCalledWith(initialBuffer);
      expect(restoredState.buffer).toBe(initialBuffer);
      expect(restoredState.originalBuffer).toBe(initialBuffer);
      expect(restoredState.originalAudioBlob).toBe(file);
      expect(restoredState.isBufferModified).toBe(false);
      expect(restoredState.duration).toBe(4);
      expect(restoredState.currentTime).toBe(0);
      expect(restoredState.isPlaying).toBe(false);
      expect(restoredState.peaks.length).toBeGreaterThan(0);
      expect(restoredState.isBpmDetecting).toBe(false);
      expect(restoredState.originalBpm).toBe(initialBpm);
      expect(restoredState.audioBlob).toBe(file);
      expect(wavSpy).toHaveBeenCalledTimes(1);
      expect(bpmSpy).toHaveBeenCalledTimes(2);

      useAudioStore.getState().reset();
      expect(useAudioStore.getState().originalBuffer).toBeNull();
      expect(useAudioStore.getState().originalAudioBlob).toBeNull();
      expect(useAudioStore.getState().originalDetectedBpm).toBeNull();
      expect(useAudioStore.getState().isBufferModified).toBe(false);
    });
  });

  describe('useVisualizerStore & useVideoMakerStore & useUiStore', () => {
    it('updates visualizer config and manages artwork object URLs', () => {
      const createUrl = vi.fn().mockReturnValue('blob:mock-art');
      const revokeUrl = vi.fn();
      vi.stubGlobal('URL', {
        ...URL,
        createObjectURL: createUrl,
        revokeObjectURL: revokeUrl,
      });

      const artBlob = new Blob(['png'], { type: 'image/png' });
      useVisualizerStore.getState().setMode('circular');
      useVisualizerStore.getState().setColorScheme('cyan-ice');
      useVisualizerStore.getState().setDimPercent(60);
      useVisualizerStore.getState().setBlurPx(12);
      useVisualizerStore.getState().setBeatZoom(false);
      useVisualizerStore.getState().setArtwork(artBlob);

      const cfg = useVisualizerStore.getState().config;
      expect(cfg.mode).toBe('circular');
      expect(cfg.colorScheme).toBe('cyan-ice');
      expect(cfg.dimPercent).toBe(60);
      expect(cfg.blurPx).toBe(12);
      expect(cfg.beatZoom).toBe(false);
      expect(cfg.artworkBlob).toBe(artBlob);
      expect(cfg.artworkUrl).toBe('blob:mock-art');

      useVisualizerStore.getState().setArtwork(null);
      expect(revokeUrl).toHaveBeenCalledWith('blob:mock-art');
      expect(useVisualizerStore.getState().config.artworkUrl).toBeNull();
    });

    it('updates videoMakerStore config and render progress', () => {
      useVideoMakerStore.getState().setConfig({
        aspectRatio: '9:16',
        resolution: '720p',
        fps: 30,
        title: 'My Nightcore',
      });
      useVideoMakerStore.getState().setRendering(true, 42);

      const state = useVideoMakerStore.getState();
      expect(state.config.aspectRatio).toBe('9:16');
      expect(state.config.resolution).toBe('720p');
      expect(state.config.fps).toBe(30);
      expect(state.config.title).toBe('My Nightcore');
      expect(state.isRendering).toBe(true);
      expect(state.renderProgress).toBe(42);
    });

    it('replaceConfig resets Phase 3 fields for legacy VideoConfig and clamps numeric bounds', () => {
      useVideoMakerStore.getState().setConfig({
        particleEffect: 'sparks',
        particleIntensity: 90,
        lyricsText: '[00:01.00] Stale lyric',
        lyricsSyncToSpeed: false,
        lyricsOffsetSec: 2.5,
        lyricsPosition: 'top',
      });

      useVideoMakerStore.getState().replaceConfig({
        aspectRatio: '9:16',
        resolution: '720p',
        fps: 60,
        title: 'Legacy Track',
        subtitle: 'Phase 1',
        textPosition: 'top',
      });

      expect(useVideoMakerStore.getState().config).toEqual({
        aspectRatio: '9:16',
        resolution: '720p',
        fps: 60,
        title: 'Legacy Track',
        subtitle: 'Phase 1',
        textPosition: 'top',
        particleEffect: 'none',
        particleIntensity: 60,
        lyricsText: '',
        lyricsSyncToSpeed: true,
        lyricsOffsetSec: 0,
        lyricsPosition: 'bottom',
        watermarkPosition: 'top-right',
        watermarkOpacity: 75,
        watermarkSizePercent: 12,
      });

      useVideoMakerStore.getState().replaceConfig({
        aspectRatio: '16:9',
        resolution: '1080p',
        fps: 30,
        title: 'Clamped',
        subtitle: '',
        textPosition: 'bottom',
        particleEffect: 'rain',
        particleIntensity: 250,
        lyricsOffsetSec: -12,
      });

      const clamped = useVideoMakerStore.getState().config;
      expect(clamped.particleEffect).toBe('rain');
      expect(clamped.particleIntensity).toBe(100);
      expect(clamped.lyricsOffsetSec).toBe(-5);
    });

    it('updates uiStore route, projectName, export modal, and toasts', () => {
      const ui = useUiStore.getState();
      ui.setRoute('editor');
      ui.setProjectName('Sakura Rush');
      ui.setExportModalOpen(true);
      const toastId = ui.addToast('Saved project', 'success');

      expect(useUiStore.getState().activeRoute).toBe('editor');
      expect(useUiStore.getState().projectName).toBe('Sakura Rush');
      expect(useUiStore.getState().isExportModalOpen).toBe(true);
      expect(useUiStore.getState().toasts).toHaveLength(1);
      expect(useUiStore.getState().toasts[0].message).toBe('Saved project');

      useUiStore.getState().dismissToast(toastId);
      expect(useUiStore.getState().toasts).toHaveLength(0);
    });

    it('opens export modal with override via openExportModalWithOverride and clears override on close', () => {
      const overrideBuffer = createMockAudioBuffer(1.5, 44100);
      const override = {
        buffer: overrideBuffer,
        title: 'Normalized Cut',
        bypassEditorDsp: true,
      };

      useUiStore.getState().openExportModalWithOverride(override);
      expect(useUiStore.getState().isExportModalOpen).toBe(true);
      expect(useUiStore.getState().exportOverride).toEqual(override);

      useUiStore.getState().setExportModalOpen(false);
      expect(useUiStore.getState().isExportModalOpen).toBe(false);
      expect(useUiStore.getState().exportOverride).toBeNull();
    });
  });

  describe('useLibraryStore', () => {
    it('refreshAll() loads saved projects, libraryItems, and customPresets from IndexedDB', async () => {
      const preset = await saveCustomPreset({
        name: 'Custom Rush',
        description: 'Fast preset',
        params: {
          ...useEditorStore.getState().params,
          speed: 1.35,
          eqBands: [2, 1, 0, 1, 3],
        },
      });

      const project = await saveProject({
        name: 'Test Project',
        sourceFileName: 'track.mp3',
        audioBlob: new Blob(['audio-bytes'], { type: 'audio/mpeg' }),
        duration: 120,
        originalBpm: 128,
        params: useEditorStore.getState().params,
        visualizerConfig: {
          mode: 'bars',
          colorScheme: 'dual-glow',
          dimPercent: 40,
          blurPx: 6,
          beatZoom: true,
        },
        videoConfig: useVideoMakerStore.getState().config,
      });

      const item = await saveLibraryItem({
        projectId: project.id,
        title: 'Exported Track',
        type: 'audio',
        format: 'mp3',
        blob: new Blob(['mp3-bytes'], { type: 'audio/mpeg' }),
        duration: 96,
        sampleRate: 44100,
        bitrate: 320,
      });

      await useLibraryStore.getState().refreshAll();

      const libState = useLibraryStore.getState();
      expect(libState.customPresets.map((p) => p.id)).toContain(preset.id);
      expect(libState.projects.map((p) => p.id)).toContain(project.id);
      expect(libState.libraryItems.map((i) => i.id)).toContain(item.id);
      expect(libState.storageUsage.usedBytes).toBeGreaterThanOrEqual(0);
    });

    it('saves, opens, and deletes projects and custom presets through stores', async () => {
      useAudioStore.setState({
        audioBlob: new Blob(['raw-audio'], { type: 'audio/mpeg' }),
        fileName: 'aurora.mp3',
        duration: 180,
        originalBpm: 130,
      });
      useEditorStore.getState().setSpeed(1.25);
      useVisualizerStore.getState().setMode('circular');
      useVideoMakerStore.getState().setConfig({ title: 'Aurora Edit' });
      useUiStore.getState().setProjectName('Aurora Project');

      const saved = await useLibraryStore.getState().saveCurrentProject();
      expect(useUiStore.getState().projectId).toBe(saved.id);
      expect(useLibraryStore.getState().projects).toHaveLength(1);

      // Mutate stores (including Phase 3 video config fields) and verify openProject restores them.
      useEditorStore.getState().resetAll();
      useVisualizerStore.getState().resetConfig();
      useVideoMakerStore.getState().setConfig({
        particleEffect: 'snow',
        particleIntensity: 88,
        lyricsText: '[00:02.00] Bleed test',
        lyricsSyncToSpeed: false,
        lyricsOffsetSec: -3,
        lyricsPosition: 'top',
      });
      useUiStore.getState().setProjectName('Other');

      await useLibraryStore.getState().openProject(saved.id);
      expect(useEditorStore.getState().params.speed).toBe(1.25);
      expect(useVisualizerStore.getState().config.mode).toBe('circular');
      expect(useVideoMakerStore.getState().config.title).toBe('Aurora Edit');
      expect(useVideoMakerStore.getState().config.particleEffect).toBe('none');
      expect(useVideoMakerStore.getState().config.particleIntensity).toBe(60);
      expect(useVideoMakerStore.getState().config.lyricsText).toBe('');
      expect(useVideoMakerStore.getState().config.lyricsSyncToSpeed).toBe(true);
      expect(useVideoMakerStore.getState().config.lyricsOffsetSec).toBe(0);
      expect(useVideoMakerStore.getState().config.lyricsPosition).toBe('bottom');
      expect(useUiStore.getState().projectName).toBe('Aurora Project');
      expect(useAudioStore.getState().fileName).toBe('aurora.mp3');

      await useLibraryStore.getState().deleteProject(saved.id);
      expect(useLibraryStore.getState().projects).toHaveLength(0);
      expect(useUiStore.getState().projectId).toBeNull();
    });

    it('saves/deletes custom presets, deletes library items, and encodes WAV fallback for buffer-only projects', async () => {
      useEditorStore.getState().setSpeed(1.4);
      const custom = await useLibraryStore.getState().saveCustomPreset({
        name: 'Hyper Custom',
        description: 'Custom test preset',
      });
      expect(useLibraryStore.getState().customPresets).toHaveLength(1);
      expect(custom.params.speed).toBe(1.4);

      useEditorStore.getState().resetAll();
      useEditorStore.getState().applyPreset(custom);
      expect(useEditorStore.getState().params.speed).toBe(1.4);
      expect(useEditorStore.getState().params.activePresetId).toBe(custom.id);

      await useLibraryStore.getState().deleteCustomPreset(custom.id);
      expect(useLibraryStore.getState().customPresets).toHaveLength(0);

      const libItem = await useLibraryStore.getState().saveLibraryItem({
        title: 'Exported Audio',
        type: 'audio',
        format: 'wav',
        blob: new Blob(['wav'], { type: 'audio/wav' }),
        duration: 10,
      });
      expect(useLibraryStore.getState().libraryItems).toHaveLength(1);
      await useLibraryStore.getState().deleteLibraryItem(libItem.id);
      expect(useLibraryStore.getState().libraryItems).toHaveLength(0);

      // Buffer-only (demo track style) project save should encode WAV automatically.
      const mockBuffer = createMockAudioBuffer(2, 8000);
      useAudioStore.setState({
        buffer: mockBuffer,
        audioBlob: null,
        fileName: 'Demo Track',
        duration: 2,
        originalBpm: 120,
      });
      const savedDemo = await useLibraryStore.getState().saveCurrentProject('Demo Save');
      expect(savedDemo.name).toBe('Demo Save');
      expect(savedDemo.audioBlobId).toBeTruthy();
    });
  });
});
