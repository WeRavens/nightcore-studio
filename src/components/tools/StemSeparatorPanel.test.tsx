// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as hybridAudioEngineModule from '../../audio/hybridAudioEngine';
import * as stemModelCacheModule from '../../audio/stemModelCache';
import * as stemSeparatorModule from '../../audio/stemSeparator';
import { createDefaultStemMixerState } from '../../audio/stemMixer';
import { useAudioStore } from '../../stores/audioStore';
import { useStemStore } from '../../stores/stemStore';
import { useUiStore } from '../../stores/uiStore';
import { StemSeparatorPanel } from './StemSeparatorPanel';

class MockAudioBuffer {
  readonly sampleRate: number;
  readonly length: number;
  readonly numberOfChannels: number;
  readonly duration: number;
  private readonly channels: Float32Array[];

  constructor(options: { numberOfChannels: number; length: number; sampleRate: number }) {
    this.numberOfChannels = options.numberOfChannels;
    this.length = options.length;
    this.sampleRate = options.sampleRate;
    this.duration = options.length / options.sampleRate;
    this.channels = Array.from(
      { length: options.numberOfChannels },
      () => new Float32Array(options.length),
    );
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel];
  }
}

function createStereoBuffer(fillValue = 0.25, length = 16, sampleRate = 44100): AudioBuffer {
  const buf = new MockAudioBuffer({ numberOfChannels: 2, length, sampleRate });
  buf.getChannelData(0).fill(fillValue);
  buf.getChannelData(1).fill(fillValue);
  return buf as unknown as AudioBuffer;
}

describe('StemSeparatorPanel', () => {
  const closeCtxSpy = vi.fn(async () => {});
  const startSourceSpy = vi.fn();
  const stopSourceSpy = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('AudioBuffer', MockAudioBuffer);
    vi.stubGlobal('Worker', undefined);
    closeCtxSpy.mockClear();
    startSourceSpy.mockClear();
    stopSourceSpy.mockClear();

    class MockAudioContext {
      state = 'running';
      destination = {};
      createBufferSource() {
        return {
          buffer: null,
          onended: null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: startSourceSpy,
          stop: stopSourceSpy,
        };
      }
      resume = vi.fn(async () => {});
      close = closeCtxSpy;
    }
    vi.stubGlobal('AudioContext', MockAudioContext);

    const mockEngine = {
      decodeAudioData: vi.fn(),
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

    vi.spyOn(stemSeparatorModule, 'detectAiAccelerator').mockResolvedValue('webgpu');
    vi.spyOn(stemModelCacheModule, 'getCachedModelInfo').mockResolvedValue({
      supported: true,
      cached: false,
      sizeBytes: null,
    });

    useUiStore.setState({
      activeRoute: 'audio-tools',
      isExportModalOpen: false,
      exportOverride: null,
      toasts: [],
    });

    useStemStore.setState({
      accelerator: null,
      isCacheSupported: true,
      isModelCached: false,
      cachedModelSizeBytes: null,
      localModelName: null,
      localModelBuffer: null,
      isDownloadingModel: false,
      downloadProgress: 0,
      downloadLoadedBytes: 0,
      downloadTotalBytes: null,
      isSeparating: false,
      separationStage: null,
      separationProgress: 0,
      separationMessage: '',
      error: null,
      sourceTrackRef: null,
      sourceFileName: null,
      separatedStems: null,
      mixer: createDefaultStemMixerState(),
      activePresetId: 'full',
    });

    useAudioStore.setState({
      buffer: null,
      originalBuffer: null,
      isBufferModified: false,
      fileName: null,
      duration: 0,
      isPlaying: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders WebGPU badge, on-demand model card, and empty track state', async () => {
    render(<StemSeparatorPanel />);

    expect(await screen.findByText(/WebGPU Accelerated/i)).toBeInTheDocument();
    expect(screen.getByText(/Model Not Downloaded/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download AI Model/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Load Local \.onnx/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Load Demo Track/i })).toBeInTheDocument();
  });

  it('downloads model, clears cache, and loads local .onnx file', async () => {
    vi.spyOn(stemModelCacheModule, 'downloadAndCacheStemModel').mockResolvedValue({
      buffer: new ArrayBuffer(1024),
      cached: true,
    });
    vi.spyOn(stemModelCacheModule, 'deleteCachedStemModel').mockResolvedValue(true);

    render(<StemSeparatorPanel />);

    fireEvent.click(await screen.findByRole('button', { name: /Download AI Model/i }));
    await waitFor(() => {
      expect(screen.getByText(/HTDemucs 4-Stem Cached/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Clear Cache/i }));
    await waitFor(() => {
      expect(screen.getByText(/Model Not Downloaded/i)).toBeInTheDocument();
    });

    const input = screen.getByLabelText(/Load local ONNX model file/i);
    const localFile = new File([new Uint8Array([1, 2, 3, 4])], 'custom-htdemucs.onnx');
    fireEvent.change(input, { target: { files: [localFile] } });

    await waitFor(() => {
      expect(screen.getByText(/Local Model: custom-htdemucs\.onnx/i)).toBeInTheDocument();
    });
  });

  it('separates stems, supports presets/mute/solo/preview, applies mix non-destructively, and exports', async () => {
    const source = createStereoBuffer(0.4, 8, 44100);
    const replaceSpy = vi.fn(async () => {});
    useAudioStore.setState({
      buffer: source,
      originalBuffer: source,
      isBufferModified: false,
      fileName: 'eclipse-anthem.mp3',
      duration: source.duration,
      replaceActiveBuffer: replaceSpy,
    });

    vi.spyOn(stemSeparatorModule, 'separateAudioStems').mockResolvedValue({
      accelerator: 'webgpu',
      modelCached: true,
      stems: {
        sampleRate: 44100,
        length: 8,
        stems: {
          vocals: [new Float32Array(8).fill(0.3), new Float32Array(8).fill(0.3)],
          drums: [new Float32Array(8).fill(0.1), new Float32Array(8).fill(0.1)],
          bass: [new Float32Array(8).fill(0.1), new Float32Array(8).fill(0.1)],
          other: [new Float32Array(8).fill(0.05), new Float32Array(8).fill(0.05)],
        },
      },
    });

    render(<StemSeparatorPanel />);
    fireEvent.click(await screen.findByRole('button', { name: /Separate 4 Stems/i }));

    expect(await screen.findByRole('button', { name: /Vocals Only/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Instrumental/i })).toBeInTheDocument();

    // Toggle preset -> Vocals Only
    fireEvent.click(screen.getByRole('button', { name: /Vocals Only/i }));
    expect(screen.getByRole('button', { name: /Vocals Only/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: /Mute Drums/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Solo Bass clears other effective gains
    fireEvent.click(screen.getByRole('button', { name: /Solo Bass/i }));
    expect(screen.getByRole('button', { name: /Solo Bass/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Preview Mix starts & stops cleanly
    fireEvent.click(screen.getByRole('button', { name: /Preview Mix/i }));
    await waitFor(() => {
      expect(startSourceSpy).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(screen.getByRole('button', { name: /Stop Preview/i }));
    expect(stopSourceSpy).toHaveBeenCalledTimes(1);
    expect(closeCtxSpy).toHaveBeenCalled();

    // Export single stem opens ExportAudioModal override with bypassEditorDsp
    fireEvent.click(screen.getByRole('button', { name: /Export Vocals/i }));
    expect(useUiStore.getState().isExportModalOpen).toBe(true);
    expect(useUiStore.getState().exportOverride?.title).toBe('eclipse-anthem (Vocals)');
    expect(useUiStore.getState().exportOverride?.bypassEditorDsp).toBe(true);

    // Export Custom Mix
    fireEvent.click(screen.getByRole('button', { name: /Export Custom Mix/i }));
    expect(useUiStore.getState().exportOverride?.title).toBe('eclipse-anthem (Stem Mix)');

    // Apply Mix to Editor keeps stems visible (matches originalBuffer) and shows Restore Original
    fireEvent.click(screen.getByRole('button', { name: /Apply Mix to Editor/i }));
    await waitFor(() => {
      expect(replaceSpy).toHaveBeenCalledTimes(1);
    });

    // Simulate store modified state
    act(() => {
      useAudioStore.setState({
        buffer: createStereoBuffer(0.2, 8, 44100),
        originalBuffer: source,
        isBufferModified: true,
      });
    });
    expect(screen.getByRole('button', { name: /Restore Original/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Vocals Only/i })).toBeInTheDocument();

    // Switching to a brand new track hides stale stems
    const otherTrack = createStereoBuffer(0.5, 8, 44100);
    act(() => {
      useAudioStore.setState({
        buffer: otherTrack,
        originalBuffer: otherTrack,
        isBufferModified: false,
        fileName: 'another-song.mp3',
      });
    });
    expect(screen.queryByRole('button', { name: /Vocals Only/i })).not.toBeInTheDocument();
  });
});
