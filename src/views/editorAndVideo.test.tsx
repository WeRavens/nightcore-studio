// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_PRESETS } from '../audio/presets';
import * as videoExporterModule from '../export/videoExporter';
import * as fileSaveAdapterModule from '../storage/fileSaveAdapter';
import { db } from '../storage/db';
import { StorageQuotaError } from '../storage/studioStorage';
import { useAudioStore } from '../stores/audioStore';
import { useEditorStore } from '../stores/editorStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useUiStore } from '../stores/uiStore';
import { useVideoMakerStore } from '../stores/videoMakerStore';
import { useVisualizerStore } from '../stores/visualizerStore';
import { EditorView } from './EditorView';
import { VideoMakerView } from './VideoMakerView';

function createMockAudioBuffer(duration = 120): AudioBuffer {
  const sampleRate = 44100;
  const length = 4410;
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  return {
    sampleRate,
    length,
    duration,
    numberOfChannels: 2,
    getChannelData: (ch: number) => (ch === 0 ? left : right),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

describe('EditorView & VideoMakerView', () => {
  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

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
      activeRoute: 'editor',
      projectId: null,
      projectName: 'Untitled Project',
      isExportModalOpen: false,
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

  describe('EditorView', () => {
    it('renders all 5 visualizer modes, PresetStrip, Speed/Pitch + Link toggle, Auto Nightcore BPM, Volume/Bass/Treble/Reverb, and 5-band EQ with Bypass toggle', () => {
      useAudioStore.setState({
        buffer: createMockAudioBuffer(120),
        fileName: 'starlight.mp3',
        duration: 120,
        originalBpm: 132,
        peaks: new Float32Array(200).fill(0.4),
      });

      render(<EditorView />);

      // Accessible h1 landmark remains present when a track is loaded
      expect(
        screen.getByRole('heading', { level: 1, name: /Nightcore Editor/i }),
      ).toBeInTheDocument();

      // 5 Visualizer modes
      const modeGroup = screen.getByRole('group', { name: 'Visualizer mode' });
      const modes: Array<{ label: RegExp; mode: string }> = [
        { label: /^Spectrum$/i, mode: 'spectrum' },
        { label: /^Bars$/i, mode: 'bars' },
        { label: /^Circular$/i, mode: 'circular' },
        { label: /^Beat$/i, mode: 'beat' },
        { label: /^Waveform$/i, mode: 'waveform' },
      ];
      for (const entry of modes) {
        const btn = within(modeGroup).getByRole('button', { name: entry.label });
        expect(btn).toBeInTheDocument();
        fireEvent.click(btn);
        expect(useVisualizerStore.getState().config.mode).toBe(entry.mode);
        expect(btn).toHaveAttribute('aria-pressed', 'true');
      }

      // PresetStrip renders all 7 built-in presets
      for (const preset of BUILTIN_PRESETS) {
        const escapedName = preset.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        expect(
          screen.getByRole('button', { name: new RegExp(escapedName, 'i') }),
        ).toBeInTheDocument();
      }
      fireEvent.click(screen.getByRole('button', { name: /Vocal Boost/i }));
      expect(useEditorStore.getState().params.activePresetId).toBe('vocal-boost');
      expect(useEditorStore.getState().params.linked).toBe(false);

      // Speed/Pitch sliders + Link toggle
      const linkBtn = screen.getByRole('button', { name: /Link/i });
      expect(linkBtn).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(linkBtn);
      expect(useEditorStore.getState().params.linked).toBe(true);
      expect(linkBtn).toHaveAttribute('aria-pressed', 'true');

      const speedSlider = screen.getByLabelText(/Speed/i);
      fireEvent.change(speedSlider, { target: { value: '1.30' } });
      expect(useEditorStore.getState().params.speed).toBe(1.3);
      expect(useEditorStore.getState().params.pitchSemitones).toBeCloseTo(4.54, 1);

      // Unlink and adjust Pitch independently
      fireEvent.click(linkBtn);
      const pitchSlider = screen.getByLabelText(/Pitch/i);
      fireEvent.change(pitchSlider, { target: { value: '5.5' } });
      expect(useEditorStore.getState().params.pitchSemitones).toBe(5.5);
      expect(useEditorStore.getState().params.speed).toBe(1.3);

      // Auto Nightcore BPM button (165 / 132 = 1.25x)
      const autoBpmBtn = screen.getByRole('button', { name: /Auto Nightcore BPM/i });
      fireEvent.click(autoBpmBtn);
      expect(useEditorStore.getState().params.speed).toBe(1.25);

      // Volume, Bass, Treble, Reverb Mix, Reverb Decay controls
      fireEvent.change(screen.getByLabelText(/Volume/i), { target: { value: '120' } });
      fireEvent.change(screen.getByLabelText(/Bass/i), { target: { value: '4' } });
      fireEvent.change(screen.getByLabelText(/Treble/i), { target: { value: '3' } });
      fireEvent.change(screen.getByLabelText(/Reverb Mix/i), { target: { value: '25' } });
      fireEvent.change(screen.getByLabelText(/Reverb Decay/i), { target: { value: '2.4' } });

      expect(useEditorStore.getState().params.volume).toBe(120);
      expect(useEditorStore.getState().params.bassDb).toBe(4);
      expect(useEditorStore.getState().params.trebleDb).toBe(3);
      expect(useEditorStore.getState().params.reverbMix).toBe(25);
      expect(useEditorStore.getState().params.reverbDecay).toBe(2.4);

      // 5-band EQ + Bypass toggle + Reset Flat
      const eqLabels = ['60 Hz', '250 Hz', '1 kHz', '4 kHz', '12 kHz'];
      eqLabels.forEach((label, idx) => {
        const bandSlider = screen.getByLabelText(new RegExp(`EQ\\s*${label}`, 'i'));
        expect(bandSlider).toBeInTheDocument();
        fireEvent.change(bandSlider, { target: { value: String(idx - 1) } });
      });
      expect(useEditorStore.getState().params.eqBands).toEqual([-1, 0, 1, 2, 3]);

      const bypassBtn = screen.getByRole('button', { name: /Bypass/i });
      expect(bypassBtn).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(bypassBtn);
      expect(useEditorStore.getState().params.eqEnabled).toBe(false);
      expect(bypassBtn).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(screen.getByRole('button', { name: /Reset Flat/i }));
      expect(useEditorStore.getState().params.eqBands).toEqual([0, 0, 0, 0, 0]);
      expect(useEditorStore.getState().params.eqEnabled).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: /Reset All/i }));
      expect(useEditorStore.getState().params.speed).toBe(1.0);
      expect(useEditorStore.getState().params.volume).toBe(100);
    }, 15000);

    it('launches demo track when empty and handles Space, B, and L shortcuts guarded against INPUT/TEXTAREA and timeline slider', async () => {
      const loadDemoSpy = vi
        .spyOn(useAudioStore.getState(), 'loadDemoTrack')
        .mockResolvedValue(undefined);
      const togglePlaySpy = vi.fn().mockResolvedValue(undefined);
      const setLoopSpy = vi.fn((next: boolean) => {
        useAudioStore.setState({ isLooping: next });
      });

      useAudioStore.setState({
        togglePlay: togglePlaySpy,
        setLoop: setLoopSpy,
      });

      render(
        <div>
          <input aria-label="Guard text input" type="text" />
          <textarea aria-label="Guard textarea" />
          <EditorView />
        </div>,
      );

      const demoButton = screen.getByRole('button', { name: /Try Demo Track/i });
      fireEvent.click(demoButton);
      await waitFor(() => {
        expect(loadDemoSpy).toHaveBeenCalledTimes(1);
      });

      // Global shortcuts fire normally
      fireEvent.keyDown(window, { key: ' ', code: 'Space' });
      expect(togglePlaySpy).toHaveBeenCalledTimes(1);

      expect(useEditorStore.getState().abMode).toBe('B');
      fireEvent.keyDown(window, { key: 'b', code: 'KeyB' });
      expect(useEditorStore.getState().abMode).toBe('A');

      expect(useAudioStore.getState().isLooping).toBe(false);
      fireEvent.keyDown(window, { key: 'l', code: 'KeyL' });
      expect(setLoopSpy).toHaveBeenCalledWith(true);
      expect(useAudioStore.getState().isLooping).toBe(true);

      // Guarded when focus/target is INPUT or TEXTAREA
      const textInput = screen.getByLabelText('Guard text input');
      textInput.focus();
      fireEvent.keyDown(textInput, { key: ' ', code: 'Space' });
      fireEvent.keyDown(textInput, { key: 'b', code: 'KeyB' });
      fireEvent.keyDown(textInput, { key: 'l', code: 'KeyL' });
      fireEvent.keyDown(window, { key: 'b', code: 'KeyB' });
      fireEvent.keyDown(window, { key: 'l', code: 'KeyL' });

      const textArea = screen.getByLabelText('Guard textarea');
      textArea.focus();
      fireEvent.keyDown(textArea, { key: ' ', code: 'Space' });
      fireEvent.keyDown(textArea, { key: 'b', code: 'KeyB' });
      fireEvent.keyDown(textArea, { key: 'l', code: 'KeyL' });

      // Guarded against Space double-trigger on buttons and WaveformTimeline slider
      const autoBpmBtn = screen.getByRole('button', { name: /Auto Nightcore BPM/i });
      fireEvent.keyDown(autoBpmBtn, { key: ' ', code: 'Space' });

      const timelineSlider = screen.getByRole('slider', {
        name: 'Waveform timeline scrubber',
      });
      fireEvent.keyDown(timelineSlider, { key: ' ', code: 'Space' });

      expect(togglePlaySpy).toHaveBeenCalledTimes(1);
      expect(useEditorStore.getState().abMode).toBe('A');
      expect(setLoopSpy).toHaveBeenCalledTimes(1);

      // Guarded when Export Audio modal is open
      useUiStore.setState({ isExportModalOpen: true });
      fireEvent.keyDown(window, { key: ' ', code: 'Space' });
      fireEvent.keyDown(window, { key: 'b', code: 'KeyB' });
      fireEvent.keyDown(window, { key: 'l', code: 'KeyL' });
      expect(togglePlaySpy).toHaveBeenCalledTimes(1);
      expect(useEditorStore.getState().abMode).toBe('A');
      expect(setLoopSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('VideoMakerView', () => {
    it('renders 16:9 / 9:16 aspect ratio, 720p / 1080p, 30 / 60fps, title/subtitle inputs, live preview stage, and Render Video button', () => {
      render(<VideoMakerView />);

      const aspectGroup = screen.getByRole('group', { name: /aspect ratio/i });
      const aspect169 = within(aspectGroup).getByRole('button', { name: /16:9/i });
      const aspect916 = within(aspectGroup).getByRole('button', { name: /9:16/i });
      expect(aspect169).toBeInTheDocument();
      expect(aspect916).toBeInTheDocument();

      const res720 = screen.getByRole('button', { name: /720p/i });
      const res1080 = screen.getByRole('button', { name: /1080p/i });
      expect(res720).toBeInTheDocument();
      expect(res1080).toBeInTheDocument();

      const fpsGroup = screen.getByRole('group', { name: /frame rate/i });
      const fps30 = within(fpsGroup).getByRole('button', { name: /30\s*fps/i });
      const fps60 = within(fpsGroup).getByRole('button', { name: /60\s*fps/i });
      expect(fps30).toBeInTheDocument();
      expect(fps60).toBeInTheDocument();

      const titleInput = screen.getByLabelText(/^Song Title$/i);
      const subtitleInput = screen.getByLabelText(/Subtitle/i);
      expect(titleInput).toBeInTheDocument();
      expect(subtitleInput).toBeInTheDocument();

      const renderButton = screen.getByRole('button', { name: /Render Video/i });
      expect(renderButton).toBeInTheDocument();
      expect(renderButton).toBeDisabled(); // no track loaded yet

      // Switch to 9:16 portrait, 720p, 60fps and verify preview stage & store update
      fireEvent.click(aspect916);
      fireEvent.click(res720);
      fireEvent.click(fps60);

      expect(useVideoMakerStore.getState().config.aspectRatio).toBe('9:16');
      expect(useVideoMakerStore.getState().config.resolution).toBe('720p');
      expect(useVideoMakerStore.getState().config.fps).toBe(60);

      const previewStage = screen.getByTestId('video-preview-stage');
      expect(previewStage).toHaveAttribute('data-aspect-ratio', '9:16');
      expect(screen.getByLabelText('Audio visualizer')).toBeInTheDocument();
      expect(screen.getAllByText(/720\s*[×x]\s*1280/i).length).toBeGreaterThanOrEqual(1);

      fireEvent.change(titleInput, { target: { value: 'Moonlight Rush' } });
      fireEvent.change(subtitleInput, { target: { value: 'Nightcore Mix' } });
      expect(useVideoMakerStore.getState().config.title).toBe('Moonlight Rush');
      expect(useVideoMakerStore.getState().config.subtitle).toBe('Nightcore Mix');
    });

    it('renders cancelable progress bar during video export, handles mid-render cancellation, and aborts on unmount', async () => {
      useAudioStore.setState({
        buffer: createMockAudioBuffer(60),
        fileName: 'moonlight.mp3',
        duration: 60,
        originalBpm: 128,
      });

      const downloadSpy = vi
        .spyOn(fileSaveAdapterModule, 'saveExportedBlob')
        .mockResolvedValue('download');
      const saveLibSpy = vi
        .spyOn(useLibraryStore.getState(), 'saveLibraryItem')
        .mockResolvedValue({
          id: 'vid-1',
          title: 'Moonlight Video',
          type: 'video',
          format: 'mp4',
          blobId: 'blob-vid-1',
          sizeBytes: 1024,
          duration: 60,
          createdAt: Date.now(),
        });

      const signals: AbortSignal[] = [];

      vi.spyOn(videoExporterModule, 'exportMusicVideo').mockImplementation(
        async (options) => {
          if (options.signal) {
            signals.push(options.signal);
          }
          options.onProgress?.(0.45, 'encoding-video');
          return new Promise((_, reject) => {
            options.signal?.addEventListener(
              'abort',
              () => reject(new videoExporterModule.VideoExportCancelledError()),
              { once: true },
            );
          });
        },
      );

      const { unmount } = render(<VideoMakerView />);

      const renderButton = screen.getByRole('button', { name: /Render Video/i });
      expect(renderButton).toBeEnabled();

      fireEvent.click(renderButton);

      await waitFor(() => {
        expect(screen.getByRole('progressbar')).toBeInTheDocument();
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '45');
      });

      const cancelButton = screen.getByRole('button', { name: /Cancel/i });
      fireEvent.click(cancelButton);

      expect(signals[0]?.aborted).toBe(true);
      await waitFor(() => {
        expect(useVideoMakerStore.getState().isRendering).toBe(false);
        expect(useVideoMakerStore.getState().renderProgress).toBe(0);
      });

      expect(downloadSpy).not.toHaveBeenCalled();
      expect(saveLibSpy).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      // Start another render and verify unmount aborts cleanly
      fireEvent.click(screen.getByRole('button', { name: /Render Video/i }));
      await waitFor(() => {
        expect(signals.length).toBe(2);
        expect(useVideoMakerStore.getState().isRendering).toBe(true);
      });

      unmount();
      expect(signals[1]?.aborted).toBe(true);
      expect(useVideoMakerStore.getState().isRendering).toBe(false);
    });

    it('exports video, saves to disk and My Library on completion', async () => {
      useAudioStore.setState({
        buffer: createMockAudioBuffer(80),
        fileName: 'aurora.mp3',
        duration: 80,
        originalBpm: 128,
      });
      useVideoMakerStore.getState().setConfig({
        aspectRatio: '16:9',
        resolution: '720p',
        fps: 30,
        title: 'Aurora Nightcore',
      });

      const mockVideoBlob = new Blob(['mp4-data'], { type: 'video/mp4' });
      vi.spyOn(videoExporterModule, 'exportMusicVideo').mockImplementation(
        async (options) => {
          options.onProgress?.(1, 'muxing');
          return {
            blob: mockVideoBlob,
            format: 'mp4',
            width: 1280,
            height: 720,
          };
        },
      );
      const downloadSpy = vi
        .spyOn(fileSaveAdapterModule, 'saveExportedBlob')
        .mockResolvedValue('download');
      const saveLibSpy = vi
        .spyOn(useLibraryStore.getState(), 'saveLibraryItem')
        .mockResolvedValue({
          id: 'vid-2',
          title: 'Aurora Nightcore',
          type: 'video',
          format: 'mp4',
          blobId: 'blob-vid-2',
          sizeBytes: mockVideoBlob.size,
          duration: 80,
          resolution: '1280x720',
          createdAt: Date.now(),
        });

      render(<VideoMakerView />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Render Video/i }));
      });

      await waitFor(() => {
        expect(saveLibSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Aurora Nightcore',
            type: 'video',
            format: 'mp4',
            blob: mockVideoBlob,
            resolution: '1280x720',
          }),
        );
        expect(downloadSpy).toHaveBeenCalledWith(
          mockVideoBlob,
          'Aurora Nightcore [Nightcore Video].mp4',
          'video/mp4',
        );
      });
      expect(useVideoMakerStore.getState().isRendering).toBe(false);
    });

    it('still triggers downloadBlob when My Library hits StorageQuotaError', async () => {
      useAudioStore.setState({
        buffer: createMockAudioBuffer(40),
        fileName: 'quota.mp3',
        duration: 40,
        originalBpm: 128,
      });

      const mockVideoBlob = new Blob(['mp4-quota'], { type: 'video/mp4' });
      vi.spyOn(videoExporterModule, 'exportMusicVideo').mockResolvedValue({
        blob: mockVideoBlob,
        format: 'mp4',
        width: 1280,
        height: 720,
      });
      const downloadSpy = vi
        .spyOn(fileSaveAdapterModule, 'saveExportedBlob')
        .mockResolvedValue('download');
      vi.spyOn(useLibraryStore.getState(), 'saveLibraryItem').mockRejectedValue(
        new StorageQuotaError('Storage full'),
      );

      render(<VideoMakerView />);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: /Render Video/i }));
      });

      await waitFor(() => {
        expect(downloadSpy).toHaveBeenCalledWith(
          mockVideoBlob,
          'quota [Nightcore Video].mp4',
          'video/mp4',
        );
      });
      expect(
        useUiStore.getState().toasts.some((t) => t.variant === 'warning'),
      ).toBe(true);
    });

    it('configures particle atmosphere effects and reveals intensity slider only when active', () => {
      render(<VideoMakerView />);

      const effectGroup = screen.getByRole('group', { name: /Particle effect/i });
      const noneBtn = within(effectGroup).getByRole('button', { name: /^None$/i });
      const rainBtn = within(effectGroup).getByRole('button', { name: /^Rain$/i });
      const snowBtn = within(effectGroup).getByRole('button', { name: /^Snow$/i });
      const sparksBtn = within(effectGroup).getByRole('button', { name: /^Glow Sparks$/i });

      expect(noneBtn).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByLabelText('Particle intensity')).not.toBeInTheDocument();

      fireEvent.click(rainBtn);
      expect(useVideoMakerStore.getState().config.particleEffect).toBe('rain');
      expect(rainBtn).toHaveAttribute('aria-pressed', 'true');
      const intensitySlider = screen.getByLabelText('Particle intensity');
      expect(intensitySlider).toBeInTheDocument();
      fireEvent.change(intensitySlider, { target: { value: '85' } });
      expect(useVideoMakerStore.getState().config.particleIntensity).toBe(85);

      fireEvent.click(snowBtn);
      expect(useVideoMakerStore.getState().config.particleEffect).toBe('snow');
      expect(snowBtn).toHaveAttribute('aria-pressed', 'true');

      fireEvent.click(sparksBtn);
      expect(useVideoMakerStore.getState().config.particleEffect).toBe('sparks');
      expect(sparksBtn).toHaveAttribute('aria-pressed', 'true');

      // Store clamping bounds
      useVideoMakerStore.getState().setConfig({ particleIntensity: 150, lyricsOffsetSec: -9 });
      expect(useVideoMakerStore.getState().config.particleIntensity).toBe(100);
      expect(useVideoMakerStore.getState().config.lyricsOffsetSec).toBe(-5);

      useVideoMakerStore.getState().setConfig({ particleIntensity: -20, lyricsOffsetSec: 9 });
      expect(useVideoMakerStore.getState().config.particleIntensity).toBe(0);
      expect(useVideoMakerStore.getState().config.lyricsOffsetSec).toBe(5);

      fireEvent.click(noneBtn);
      expect(useVideoMakerStore.getState().config.particleEffect).toBe('none');
      expect(screen.queryByLabelText('Particle intensity')).not.toBeInTheDocument();
    });

    it('parses pasted .lrc lyrics, updates speed-sync, timing offset, position, and clears text', () => {
      render(<VideoMakerView />);

      expect(screen.getByText('0 cues')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Clear$/i })).not.toBeInTheDocument();

      const lyricsTextarea = screen.getByLabelText('Synced lyrics (.lrc or .srt)');
      const sampleLrc = '[00:05.00] Starlight running fast\n[00:10.50] Neon blue skyline';
      fireEvent.change(lyricsTextarea, { target: { value: sampleLrc } });

      expect(useVideoMakerStore.getState().config.lyricsText).toBe(sampleLrc);
      expect(screen.getByText('2 cues')).toBeInTheDocument();

      const syncCheckbox = screen.getByLabelText(/Auto-Sync to Nightcore Speed/i);
      expect(syncCheckbox).toBeChecked();
      fireEvent.click(syncCheckbox);
      expect(useVideoMakerStore.getState().config.lyricsSyncToSpeed).toBe(false);
      expect(syncCheckbox).not.toBeChecked();

      const offsetSlider = screen.getByLabelText('Lyrics timing offset');
      fireEvent.change(offsetSlider, { target: { value: '1.5' } });
      expect(useVideoMakerStore.getState().config.lyricsOffsetSec).toBe(1.5);
      expect(screen.getByText('+1.5s')).toBeInTheDocument();

      const positionGroup = screen.getByRole('group', { name: /Lyrics position/i });
      const topBtn = within(positionGroup).getByRole('button', { name: /^Top$/i });
      const centerBtn = within(positionGroup).getByRole('button', { name: /^Center$/i });
      const bottomBtn = within(positionGroup).getByRole('button', { name: /^Bottom$/i });

      expect(bottomBtn).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(topBtn);
      expect(useVideoMakerStore.getState().config.lyricsPosition).toBe('top');
      expect(topBtn).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(centerBtn);
      expect(useVideoMakerStore.getState().config.lyricsPosition).toBe('center');
      expect(centerBtn).toHaveAttribute('aria-pressed', 'true');

      const clearBtn = screen.getByRole('button', { name: /^Clear$/i });
      fireEvent.click(clearBtn);
      expect(useVideoMakerStore.getState().config.lyricsText).toBe('');
      expect(screen.getByText('0 cues')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Clear$/i })).not.toBeInTheDocument();
    });

    it('disables particle and synced lyrics controls while rendering is active', () => {
      useVideoMakerStore.getState().setConfig({
        particleEffect: 'rain',
        particleIntensity: 70,
        lyricsText: '[00:01.00] First line\n[00:04.00] Second line',
      });
      useVideoMakerStore.getState().setRendering(true, 40);

      render(<VideoMakerView />);

      const effectGroup = screen.getByRole('group', { name: /Particle effect/i });
      for (const btn of within(effectGroup).getAllByRole('button')) {
        expect(btn).toBeDisabled();
      }
      expect(screen.getByLabelText('Particle intensity')).toBeDisabled();

      expect(screen.getByRole('button', { name: /Upload \.lrc \/ \.srt/i })).toBeDisabled();
      expect(screen.getByLabelText('Synced lyrics (.lrc or .srt)')).toBeDisabled();
      expect(screen.getByRole('button', { name: /^Clear$/i })).toBeDisabled();
      expect(screen.getByLabelText(/Auto-Sync to Nightcore Speed/i)).toBeDisabled();
      expect(screen.getByLabelText('Lyrics timing offset')).toBeDisabled();

      const positionGroup = screen.getByRole('group', { name: /Lyrics position/i });
      for (const btn of within(positionGroup).getAllByRole('button')) {
        expect(btn).toBeDisabled();
      }
    });

    it('warns via toast when uploading an oversized lyrics file (>2 MB) or when reading fails', async () => {
      render(<VideoMakerView />);
      const input = screen.getByLabelText('Upload lyrics file');

      const oversized = new File(['x'], 'huge.lrc', { type: 'text/plain' });
      Object.defineProperty(oversized, 'size', { value: 2 * 1024 * 1024 + 1 });
      fireEvent.change(input, { target: { files: [oversized] } });

      await waitFor(() => {
        expect(
          useUiStore
            .getState()
            .toasts.some((t) => t.variant === 'warning' && /too large/i.test(t.message)),
        ).toBe(true);
      });
      expect(useVideoMakerStore.getState().config.lyricsText).toBe('');

      useUiStore.getState().clearToasts();
      const unreadable = new File(['[00:01.00] Hello'], 'broken.lrc', { type: 'text/plain' });
      Object.defineProperty(unreadable, 'text', {
        value: vi.fn().mockRejectedValue(new Error('read error')),
      });
      fireEvent.change(input, { target: { files: [unreadable] } });

      await waitFor(() => {
        expect(
          useUiStore
            .getState()
            .toasts.some((t) => t.variant === 'warning' && /could not read/i.test(t.message)),
        ).toBe(true);
      });
      expect(useVideoMakerStore.getState().config.lyricsText).toBe('');
    });
  });
});
