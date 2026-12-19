// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_PRESETS } from '../audio/presets';
import * as hybridAudioEngineModule from '../audio/hybridAudioEngine';
import { useAudioStore } from '../stores/audioStore';
import { useBatchStore } from '../stores/batchStore';
import { useEditorStore } from '../stores/editorStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useUiStore } from '../stores/uiStore';
import { AudioToolsView } from './AudioToolsView';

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

  copyFromChannel(destination: Float32Array, channelNumber: number, startInChannel = 0): void {
    destination.set(this.channels[channelNumber].subarray(startInChannel, startInChannel + destination.length));
  }

  copyToChannel(source: Float32Array, channelNumber: number, startInChannel = 0): void {
    this.channels[channelNumber].set(source, startInChannel);
  }
}

function createToneBuffer(durationSeconds = 40, sampleRate = 8000, amplitude = 0.25): AudioBuffer {
  const length = Math.round(durationSeconds * sampleRate);
  const buffer = new MockAudioBuffer({ numberOfChannels: 2, length, sampleRate });
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (let i = 0; i < length; i++) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude;
    left[i] = sample;
    right[i] = sample;
  }
  return buffer as unknown as AudioBuffer;
}

describe('AudioToolsView', () => {
  beforeEach(() => {
    vi.stubGlobal('AudioBuffer', MockAudioBuffer);
    vi.stubGlobal('Worker', undefined);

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

    useEditorStore.getState().resetAll();
    useBatchStore.getState().clearItems();
    useBatchStore.getState().setConfig({
      presetId: 'classic-nightcore',
      autoBpm: true,
      format: 'mp3',
      bitrateKbps: 192,
      sampleRate: 44100,
    });
    useLibraryStore.setState({
      projects: [],
      libraryItems: [],
      customPresets: [],
      storageUsage: { usedBytes: 0, quotaBytes: 0 },
      isLoading: false,
    });
    useUiStore.setState({
      activeRoute: 'audio-tools',
      projectId: null,
      projectName: 'Untitled Project',
      isExportModalOpen: false,
      exportOverride: null,
      toasts: [],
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
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('switches cleanly across Trim & Fade, Loudness Normalizer, Batch Nightcore, and AI Stems tabs', async () => {
    render(<AudioToolsView />);

    expect(screen.getByRole('heading', { level: 1, name: /Audio Tools/i })).toBeInTheDocument();

    const trimTab = screen.getByRole('tab', { name: /Trim & Fade/i });
    const loudnessTab = screen.getByRole('tab', { name: /Loudness Normalizer/i });
    const batchTab = screen.getByRole('tab', { name: /Batch Nightcore/i });
    const aiStemsTab = screen.getByRole('tab', { name: /AI Stems/i });

    expect(trimTab).toHaveAttribute('aria-selected', 'true');
    expect(loudnessTab).toHaveAttribute('aria-selected', 'false');
    expect(batchTab).toHaveAttribute('aria-selected', 'false');
    expect(aiStemsTab).toHaveAttribute('aria-selected', 'false');

    // Empty state on Trim & Fade offers Load Demo Track and Open Dashboard
    expect(screen.getByRole('button', { name: /Load Demo Track/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Dashboard/i })).toBeInTheDocument();

    fireEvent.click(loudnessTab);
    expect(loudnessTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Load Demo Track/i })).toBeInTheDocument();

    fireEvent.click(batchTab);
    expect(batchTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Start Batch/i })).toBeInTheDocument();

    fireEvent.click(aiStemsTab);
    expect(aiStemsTab).toHaveAttribute('aria-selected', 'true');
    expect(
      await screen.findByText(/AI Stem Separation \(HTDemucs 4-Stem\)/i),
    ).toBeInTheDocument();

    fireEvent.click(trimTab);
    expect(trimTab).toHaveAttribute('aria-selected', 'true');
  });

  it('TrimFadePanel renders controls, applies non-destructive edits, restores original, and opens export override', async () => {
    const sourceBuffer = createToneBuffer(40, 8000, 0.3);
    useAudioStore.setState({
      buffer: sourceBuffer,
      originalBuffer: sourceBuffer,
      isBufferModified: false,
      fileName: 'starlight-theme.mp3',
      duration: sourceBuffer.duration,
      peaks: new Float32Array(120).fill(0.5),
    });

    render(<AudioToolsView />);

    expect(screen.getByLabelText(/Start \(s\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/End \(s\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Fade In/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Fade Out/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Full$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /First 30s/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Middle 15s/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Restore Original/i })).not.toBeInTheDocument();

    // Quick preset Middle 15s (from 12.5s to 27.5s on a 40s clip)
    fireEvent.click(screen.getByRole('button', { name: /Middle 15s/i }));
    const startNumberInput = screen.getByLabelText('Trim start seconds') as HTMLInputElement;
    const endNumberInput = screen.getByLabelText('Trim end seconds') as HTMLInputElement;
    expect(Number(startNumberInput.value)).toBeCloseTo(12.5, 2);
    expect(Number(endNumberInput.value)).toBeCloseTo(27.5, 2);

    // Numeric Start/End inputs update trim bounds accurately
    fireEvent.change(startNumberInput, { target: { value: '10' } });
    fireEvent.change(endNumberInput, { target: { value: '25' } });
    expect(Number(startNumberInput.value)).toBeCloseTo(10, 2);
    expect(Number(endNumberInput.value)).toBeCloseTo(25, 2);

    fireEvent.change(screen.getByLabelText(/Fade In/i), { target: { value: '1.5' } });
    fireEvent.change(screen.getByLabelText(/Fade Out/i), { target: { value: '2.0' } });
    fireEvent.click(screen.getByRole('button', { name: /^Linear$/i }));

    // Export Trimmed sets exportOverride with bypassEditorDsp: true
    fireEvent.click(screen.getByRole('button', { name: /Export Trimmed/i }));
    const override = useUiStore.getState().exportOverride;
    expect(useUiStore.getState().isExportModalOpen).toBe(true);
    expect(override).not.toBeNull();
    expect(override?.bypassEditorDsp).toBe(true);
    expect(override?.title).toBe('starlight-theme (Trimmed)');
    expect(override?.buffer.duration).toBeCloseTo(15, 1);

    // Apply to Editor updates audioStore.isBufferModified and reveals Restore Original
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Apply to Editor/i }));
    });

    await waitFor(() => {
      expect(useAudioStore.getState().isBufferModified).toBe(true);
      expect(useAudioStore.getState().duration).toBeCloseTo(15, 1);
    });

    const restoreBtn = screen.getByRole('button', { name: /Restore Original/i });
    expect(restoreBtn).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(restoreBtn);
    });

    await waitFor(() => {
      expect(useAudioStore.getState().isBufferModified).toBe(false);
      expect(useAudioStore.getState().duration).toBeCloseTo(40, 1);
    });
  });

  it('LoudnessPanel displays LUFS / Sample Peak metrics, target buttons, and Export Normalized override', async () => {
    const sourceBuffer = createToneBuffer(2, 8000, 0.2);
    useAudioStore.setState({
      buffer: sourceBuffer,
      originalBuffer: sourceBuffer,
      isBufferModified: false,
      fileName: 'aurora-mix.wav',
      duration: sourceBuffer.duration,
      peaks: new Float32Array(60).fill(0.4),
    });

    render(<AudioToolsView />);
    fireEvent.click(screen.getByRole('tab', { name: /Loudness Normalizer/i }));

    expect(screen.getByText(/Integrated LUFS/i)).toBeInTheDocument();
    expect(screen.getByText(/Sample Peak/i)).toBeInTheDocument();
    expect(screen.getByText(/Estimated Gain Delta/i)).toBeInTheDocument();
    expect(screen.getAllByText(/LUFS/i).length).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByText(/dBFS/i).length).toBeGreaterThanOrEqual(1);

    const ytBtn = screen.getByRole('button', { name: /YouTube \/ Spotify.*-14 LUFS/i });
    const ncBtn = screen.getByRole('button', { name: /Nightcore.*-11 LUFS/i });
    const clubBtn = screen.getByRole('button', { name: /Club.*-9 LUFS/i });
    expect(ytBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(ncBtn);
    expect(ncBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(clubBtn);
    expect(clubBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /Export Normalized/i }));
    const override = useUiStore.getState().exportOverride;
    expect(useUiStore.getState().isExportModalOpen).toBe(true);
    expect(override).not.toBeNull();
    expect(override?.bypassEditorDsp).toBe(true);
    expect(override?.title).toBe('aurora-mix (-9 LUFS)');
    expect(override?.buffer.numberOfChannels).toBe(2);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Apply to Editor/i }));
    });
    await waitFor(() => {
      expect(useAudioStore.getState().isBufferModified).toBe(true);
    });
    expect(screen.getByRole('button', { name: /Restore Original/i })).toBeInTheDocument();
  });

  it('BatchProcessorPanel adds files, switches FLAC/MP3/WAV, toggles Auto BPM, lists presets, and removes/clears queue items', () => {
    useLibraryStore.setState({
      customPresets: [
        {
          id: 'custom-night',
          name: 'Custom Neon',
          description: 'Bright custom lift',
          params: useEditorStore.getState().params,
          createdAt: Date.now(),
        },
      ],
    });

    render(<AudioToolsView />);
    fireEvent.click(screen.getByRole('tab', { name: /Batch Nightcore/i }));

    // Preset selector includes Current Editor Settings, 7 built-in, and custom preset
    const presetSelect = screen.getByLabelText(/Batch preset/i) as HTMLSelectElement;
    expect(presetSelect.options.length).toBe(1 + BUILTIN_PRESETS.length + 1);
    fireEvent.change(presetSelect, { target: { value: 'custom-night' } });
    expect(useBatchStore.getState().presetId).toBe('custom-night');

    // Add 2 audio files via file input
    const fileInput = screen.getByLabelText(/Add audio files for batch processing/i);
    const fileA = new File([new Uint8Array([1, 2, 3])], 'track-a.mp3', { type: 'audio/mpeg' });
    const fileB = new File([new Uint8Array([4, 5, 6])], 'track-b.wav', { type: 'audio/wav' });
    fireEvent.change(fileInput, { target: { files: [fileA, fileB] } });

    expect(screen.getByText('track-a.mp3')).toBeInTheDocument();
    expect(screen.getByText('track-b.wav')).toBeInTheDocument();
    expect(useBatchStore.getState().items).toHaveLength(2);

    // Format selector: FLAC -> WAV -> MP3 (shows bitrate options only for MP3)
    fireEvent.click(screen.getByRole('button', { name: /^FLAC$/i }));
    expect(useBatchStore.getState().format).toBe('flac');
    expect(screen.queryByRole('button', { name: /256 kbps/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^WAV$/i }));
    expect(useBatchStore.getState().format).toBe('wav');

    fireEvent.click(screen.getByRole('button', { name: /^MP3$/i }));
    expect(useBatchStore.getState().format).toBe('mp3');
    fireEvent.click(screen.getByRole('button', { name: /256 kbps/i }));
    expect(useBatchStore.getState().bitrateKbps).toBe(256);

    fireEvent.click(screen.getByRole('button', { name: /48000 Hz/i }));
    expect(useBatchStore.getState().sampleRate).toBe(48000);

    // Toggle Auto Nightcore BPM per track
    const autoBpmToggle = screen.getByLabelText(/Auto Nightcore BPM per track/i);
    expect(autoBpmToggle).toBeChecked();
    fireEvent.click(autoBpmToggle);
    expect(useBatchStore.getState().autoBpm).toBe(false);

    // Remove single item
    fireEvent.click(screen.getByRole('button', { name: /Remove track-a\.mp3/i }));
    expect(screen.queryByText('track-a.mp3')).not.toBeInTheDocument();
    expect(screen.getByText('track-b.wav')).toBeInTheDocument();

    // Clear queue
    fireEvent.click(screen.getByRole('button', { name: /Clear Queue/i }));
    expect(useBatchStore.getState().items).toHaveLength(0);
    expect(screen.queryByText('track-b.wav')).not.toBeInTheDocument();
  });

  it('BatchProcessorPanel ignores dropped files while a batch is running', () => {
    useBatchStore.setState({ isRunning: true });
    render(<AudioToolsView />);
    fireEvent.click(screen.getByRole('tab', { name: /Batch Nightcore/i }));

    const dropzone = screen.getByTestId('batch-dropzone');
    const droppedFile = new File([new Uint8Array([9, 8, 7])], 'dropped-while-running.mp3', {
      type: 'audio/mpeg',
    });
    fireEvent.drop(dropzone, {
      dataTransfer: { files: [droppedFile] },
    });

    expect(useBatchStore.getState().items).toHaveLength(0);
    expect(screen.queryByText('dropped-while-running.mp3')).not.toBeInTheDocument();
    useBatchStore.setState({ isRunning: false });
  });

  it('BatchProcessorPanel shows info/error toasts on ZIP cancel and single download cancel or failure', async () => {
    const zipSpy = vi.spyOn(useBatchStore.getState(), 'downloadAllZip');
    const singleSpy = vi.spyOn(useBatchStore.getState(), 'downloadSingleItem');
    useBatchStore.setState({
      items: [
        {
          id: 'done-1',
          sourceName: 'hero.mp3',
          outputFileName: 'hero [Nightcore].mp3',
          status: 'done',
          detectedBpm: 128,
          appliedSpeed: 1.25,
          blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' }),
          format: 'mp3',
          sizeBytes: 3,
        },
      ],
    });

    render(<AudioToolsView />);
    fireEvent.click(screen.getByRole('tab', { name: /Batch Nightcore/i }));

    zipSpy.mockResolvedValueOnce('cancelled');
    fireEvent.click(screen.getByRole('button', { name: /Download All \(\.zip\)/i }));
    await waitFor(() => {
      expect(useUiStore.getState().toasts.some((t) => t.message === 'ZIP save cancelled.' && t.variant === 'info')).toBe(true);
    });

    singleSpy.mockResolvedValueOnce('cancelled');
    fireEvent.click(screen.getByRole('button', { name: /Download hero\.mp3/i }));
    await waitFor(() => {
      expect(useUiStore.getState().toasts.some((t) => t.message === 'Track save cancelled.' && t.variant === 'info')).toBe(true);
    });

    singleSpy.mockRejectedValueOnce(new Error('Storage full'));
    fireEvent.click(screen.getByRole('button', { name: /Download hero\.mp3/i }));
    await waitFor(() => {
      expect(useUiStore.getState().toasts.some((t) => t.message === 'Storage full' && t.variant === 'error')).toBe(true);
    });

    zipSpy.mockRestore();
    singleSpy.mockRestore();
  });

  it('TrimFadePanel closes stale AudioContext if preview is stopped while resume is pending', async () => {
    let resolveResume!: () => void;
    const closeSpy = vi.fn().mockResolvedValue(undefined);
    const startSpy = vi.fn();
    const createBufferSourceSpy = vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: startSpy,
      stop: vi.fn(),
      onended: null,
    }));

    class MockSuspendedAudioContext {
      state = 'suspended';
      destination = {};
      resume = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveResume = resolve;
          }),
      );
      close = closeSpy;
      createBufferSource = createBufferSourceSpy;
    }

    vi.stubGlobal('AudioContext', MockSuspendedAudioContext);

    const sourceBuffer = createToneBuffer(10, 8000, 0.2);
    useAudioStore.setState({
      buffer: sourceBuffer,
      originalBuffer: sourceBuffer,
      isBufferModified: false,
      fileName: 'race-test.mp3',
      duration: sourceBuffer.duration,
      peaks: new Float32Array(60).fill(0.4),
    });

    const { unmount } = render(<AudioToolsView />);

    fireEvent.click(screen.getByRole('button', { name: /Preview Selection/i }));
    await waitFor(() => {
      expect(typeof resolveResume).toBe('function');
    });

    // Unmount triggers stopPreview while resume() is still pending
    unmount();

    await act(async () => {
      resolveResume();
      await Promise.resolve();
    });

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(createBufferSourceSpy).not.toHaveBeenCalled();
    expect(startSpy).not.toHaveBeenCalled();
  });
});
