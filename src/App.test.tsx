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
import { App } from './App';
import { encodeShareablePreset } from './audio/presetShare';
import { BUILTIN_PRESETS } from './audio/presets';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ToastContainer } from './components/common/ToastContainer';
import { db } from './storage/db';
import { useAudioStore } from './stores/audioStore';
import { useEditorStore } from './stores/editorStore';
import { useLibraryStore } from './stores/libraryStore';
import { useUiStore } from './stores/uiStore';
import { useVideoMakerStore } from './stores/videoMakerStore';
import { useVisualizerStore } from './stores/visualizerStore';

describe('App Assembly, ErrorBoundary & ToastContainer', () => {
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
      activeRoute: 'dashboard',
      projectId: null,
      projectName: 'Untitled Project',
      isExportModalOpen: false,
      sharedPresetBanner: null,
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
    window.history.replaceState(null, '', '/');
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('mounts cleanly, hydrates library storage, and switches across all 8 routes', async () => {
    const refreshSpy = vi.spyOn(useLibraryStore.getState(), 'refreshAll');

    render(<App />);

    await waitFor(() => {
      expect(refreshSpy).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText('NIGHTCORE STUDIO')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /create nightcore/i })).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: /studio navigation/i });

    fireEvent.click(within(nav).getByRole('button', { name: /device music/i }));
    expect(useUiStore.getState().activeRoute).toBe('device-music');
    expect(
      await screen.findByRole('heading', { name: /device music/i }, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /nightcore editor/i }));
    expect(useUiStore.getState().activeRoute).toBe('editor');
    expect(screen.getByRole('heading', { name: /nightcore editor/i })).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /video maker/i }));
    expect(useUiStore.getState().activeRoute).toBe('video-maker');
    expect(
      await screen.findByRole('heading', { name: /music video maker/i }, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /my projects/i }));
    expect(useUiStore.getState().activeRoute).toBe('projects');
    expect(
      await screen.findByRole('heading', { name: /my projects/i }, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /my library/i }));
    expect(useUiStore.getState().activeRoute).toBe('library');
    expect(
      await screen.findByRole('heading', { name: /my library/i }, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /presets/i }));
    expect(useUiStore.getState().activeRoute).toBe('presets');
    expect(
      await screen.findByRole('heading', { name: /^presets$/i }, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /audio tools/i }));
    expect(useUiStore.getState().activeRoute).toBe('audio-tools');
    expect(
      await screen.findByRole('heading', { name: /^audio tools$/i }, { timeout: 5000 }),
    ).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole('button', { name: /dashboard/i }));
    expect(useUiStore.getState().activeRoute).toBe('dashboard');
    expect(screen.getByRole('heading', { name: /create nightcore/i })).toBeInTheDocument();
  });

  it('opens ExportAudioModal when isExportModalOpen is true and closes on Cancel', async () => {
    render(<App />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => {
      useUiStore.getState().setExportModalOpen(true);
    });

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/export nightcore audio/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /cancel/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(useUiStore.getState().isExportModalOpen).toBe(false);
  });

  it('renders ToastContainer notifications, supports manual dismiss, and auto-dismisses', () => {
    vi.useFakeTimers();

    render(<ToastContainer autoDismissMs={3000} />);

    act(() => {
      useUiStore.getState().addToast('Saved project cleanly.', 'success');
      useUiStore.getState().addToast('Storage quota warning.', 'warning');
    });

    expect(screen.getByText('Saved project cleanly.')).toBeInTheDocument();
    expect(screen.getByText('Storage quota warning.')).toBeInTheDocument();

    const dismissButtons = screen.getAllByRole('button', {
      name: /dismiss notification/i,
    });
    fireEvent.click(dismissButtons[0]);
    expect(screen.queryByText('Saved project cleanly.')).not.toBeInTheDocument();
    expect(screen.getByText('Storage quota warning.')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(6500);
    });
    expect(screen.queryByText('Storage quota warning.')).not.toBeInTheDocument();
  });

  it('ErrorBoundary catches render errors and recovers on Try Again', () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    let shouldThrow = true;
    function UnstableChild() {
      if (shouldThrow) {
        throw new Error('Simulated DSP view crash');
      }
      return <div>Studio recovered</div>;
    }

    render(
      <ErrorBoundary>
        <UnstableChild />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
    expect(screen.getByText('Simulated DSP view crash')).toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(screen.getByText('Studio recovered')).toBeInTheDocument();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('loads valid ?preset= URL on mount, applies editor params, navigates to editor, shows SharedPresetBanner, and cleans URL', async () => {
    const vocal = BUILTIN_PRESETS[3];
    const token = encodeShareablePreset('Skyline Vocal', vocal.params);
    window.history.replaceState(null, '', `/?preset=${encodeURIComponent(token)}`);

    render(<App />);

    await waitFor(() => {
      expect(useUiStore.getState().activeRoute).toBe('editor');
    });

    expect(useEditorStore.getState().params).toEqual({
      ...vocal.params,
      activePresetId: null,
    });
    expect(window.location.search).toBe('');

    const banner = await screen.findByRole('region', { name: /shared preset/i });
    expect(within(banner).getByText(/Loaded shared preset: Skyline Vocal/i)).toBeInTheDocument();
    expect(screen.getByText(/Loaded shared preset "Skyline Vocal"\./i)).toBeInTheDocument();

    // Save to My Presets persists custom preset and dismisses banner
    fireEvent.click(within(banner).getByRole('button', { name: /Save to My Presets/i }));
    await waitFor(() => {
      expect(useLibraryStore.getState().customPresets).toHaveLength(1);
    });
    expect(useLibraryStore.getState().customPresets[0].name).toBe('Skyline Vocal');
    expect(screen.queryByRole('region', { name: /shared preset/i })).not.toBeInTheDocument();
  });

  it('shows warning toast and cleans URL when ?preset=corrupt is invalid', async () => {
    window.history.replaceState(null, '', '/?preset=corrupt');

    render(<App />);

    await waitFor(() => {
      expect(
        screen.getByText(/Invalid or corrupted shared preset link\./i),
      ).toBeInTheDocument();
    });
    expect(window.location.search).toBe('');
    expect(useUiStore.getState().activeRoute).toBe('dashboard');
    expect(screen.queryByRole('region', { name: /shared preset/i })).not.toBeInTheDocument();
  });
});
