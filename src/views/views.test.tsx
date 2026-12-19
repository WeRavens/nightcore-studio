// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_PRESETS } from '../audio/presets';
import { db } from '../storage/db';
import * as fileSaveAdapter from '../storage/fileSaveAdapter';
import * as studioStorage from '../storage/studioStorage';
import { useAudioStore } from '../stores/audioStore';
import { useEditorStore } from '../stores/editorStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useUiStore } from '../stores/uiStore';
import { useVideoMakerStore } from '../stores/videoMakerStore';
import { useVisualizerStore } from '../stores/visualizerStore';
import type {
  CustomPresetRecord,
  LibraryItemRecord,
  ProjectRecord,
} from '../types/studio';
import { Sidebar } from '../components/layout/Sidebar';
import { StudioShell } from '../components/layout/StudioShell';
import { TopHeader } from '../components/layout/TopHeader';
import { AudioToolsView } from './AudioToolsView';
import { DashboardView } from './DashboardView';
import { LibraryView } from './LibraryView';
import { PresetsView } from './PresetsView';
import { ProjectsView } from './ProjectsView';

function createMockAudioBuffer(duration = 120): AudioBuffer {
  return {
    sampleRate: 44100,
    length: 44100,
    duration,
    numberOfChannels: 2,
    getChannelData: () => new Float32Array(44100),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

describe('Studio Shell & Non-Editor Views', () => {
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

  describe('Sidebar, TopHeader & StudioShell', () => {
    it('Sidebar renders all 8 navigation items including Device Music and active Audio Tools without Soon badge and storage meter', () => {
      useLibraryStore.setState({
        storageUsage: {
          usedBytes: 50 * 1024 * 1024,
          quotaBytes: 500 * 1024 * 1024,
        },
      });

      render(<Sidebar />);

      const navLabels = [
        'Dashboard',
        'Device Music',
        'Nightcore Editor',
        'Video Maker',
        'My Projects',
        'My Library',
        'Presets',
        'Audio Tools',
      ];

      for (const label of navLabels) {
        expect(screen.getByRole('button', { name: new RegExp(label, 'i') })).toBeInTheDocument();
      }

      const audioToolsButton = screen.getByRole('button', { name: /Audio Tools/i });
      expect(audioToolsButton).not.toHaveTextContent(/Soon/i);

      const dashboardButton = screen.getByRole('button', { name: /Dashboard/i });
      expect(dashboardButton).toHaveAttribute('aria-current', 'page');

      fireEvent.click(audioToolsButton);
      expect(useUiStore.getState().activeRoute).toBe('audio-tools');
      expect(audioToolsButton).toHaveAttribute('aria-current', 'page');

      fireEvent.click(screen.getByRole('button', { name: /Presets/i }));
      expect(useUiStore.getState().activeRoute).toBe('presets');

      expect(screen.getByText(/Local Storage/i)).toBeInTheDocument();
      expect(screen.getByText(/50\.0 MB/i)).toBeInTheDocument();

      const sidebarAside = screen.getByLabelText('Studio sidebar');
      expect(sidebarAside).toHaveClass('lg:sticky', 'lg:top-0', 'lg:h-screen', 'invisible', 'lg:visible');
    });

    it('TopHeader renders editable project name, BPM badge, A/B Comparison toggle, Save, and Export buttons', async () => {
      useAudioStore.setState({
        buffer: createMockAudioBuffer(180),
        fileName: 'Starlight.mp3',
        duration: 180,
        originalBpm: 120,
      });
      useEditorStore.getState().setSpeed(1.25);

      const saveSpy = vi.spyOn(useLibraryStore.getState(), 'saveCurrentProject').mockResolvedValue({
        id: 'proj-1',
        name: 'Summer Rush',
        sourceFileName: 'Starlight.mp3',
        audioBlobId: 'blob-1',
        artworkBlobId: null,
        duration: 180,
        originalBpm: 120,
        params: useEditorStore.getState().params,
        visualizerConfig: {
          mode: 'spectrum',
          colorScheme: 'electric-blue',
          dimPercent: 35,
          blurPx: 4,
          beatZoom: true,
        },
        videoConfig: useVideoMakerStore.getState().config,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      render(<TopHeader />);

      // Editable project name
      const renameTrigger = screen.getByRole('button', { name: /Untitled Project/i });
      fireEvent.click(renameTrigger);

      const nameInput = screen.getByLabelText(/Project name/i);
      fireEvent.change(nameInput, { target: { value: 'Summer Rush' } });
      fireEvent.keyDown(nameInput, { key: 'Enter' });

      expect(useUiStore.getState().projectName).toBe('Summer Rush');

      // Escape cancels editing without saving changes (even if blur runs)
      fireEvent.click(screen.getByRole('button', { name: /Summer Rush/i }));
      const cancelInput = screen.getByLabelText(/Project name/i);
      fireEvent.change(cancelInput, { target: { value: 'Discarded Name' } });
      fireEvent.keyDown(cancelInput, { key: 'Escape' });
      fireEvent.blur(cancelInput);
      expect(useUiStore.getState().projectName).toBe('Summer Rush');

      // BPM badge: 120 -> 150 BPM
      expect(screen.getByTestId('header-bpm-badge')).toHaveTextContent(/120/);
      expect(screen.getByTestId('header-bpm-badge')).toHaveTextContent(/150\s*BPM/i);

      // A/B comparison toggle
      const abButton = screen.getByRole('button', { name: /A\/B Comparison/i });
      expect(useEditorStore.getState().abMode).toBe('B');
      fireEvent.click(abButton);
      expect(useEditorStore.getState().abMode).toBe('A');

      // Save & Export buttons
      const saveButton = screen.getByRole('button', { name: /Save/i });
      fireEvent.click(saveButton);
      await waitFor(() => {
        expect(saveSpy).toHaveBeenCalledTimes(1);
      });

      const exportButton = screen.getByRole('button', { name: /Export/i });
      fireEvent.click(exportButton);
      expect(useUiStore.getState().isExportModalOpen).toBe(true);
    });

    it('StudioShell wraps Sidebar, TopHeader, and active view content', () => {
      render(
        <StudioShell>
          <div>Studio Workspace Body</div>
        </StudioShell>,
      );

      expect(screen.getByText('NIGHTCORE STUDIO')).toBeInTheDocument();
      expect(screen.getByText('Studio Workspace Body')).toBeInTheDocument();
      expect(screen.getByTestId('header-bpm-badge')).toHaveTextContent(/-- BPM/i);
    });
  });

  describe('DashboardView', () => {
    it('renders Create Nightcore dropzone and Try Demo Track button and triggers demo loading', async () => {
      const loadDemoSpy = vi
        .spyOn(useAudioStore.getState(), 'loadDemoTrack')
        .mockResolvedValue(undefined);

      render(<DashboardView />);

      expect(screen.getByRole('heading', { name: /Create Nightcore/i })).toBeInTheDocument();
      const dropzone = screen.getByTestId('dashboard-dropzone');
      expect(dropzone).toBeInTheDocument();

      const demoButton = screen.getByRole('button', { name: /Try Demo Track/i });
      expect(demoButton).toBeInTheDocument();

      fireEvent.click(demoButton);
      await waitFor(() => {
        expect(loadDemoSpy).toHaveBeenCalledTimes(1);
        expect(useUiStore.getState().activeRoute).toBe('editor');
      });
    });

    it('handles dropping a local audio file onto the dropzone', async () => {
      const loadFileSpy = vi
        .spyOn(useAudioStore.getState(), 'loadAudioFile')
        .mockResolvedValue(undefined);

      render(<DashboardView />);

      const file = new File([new Uint8Array([1, 2, 3])], 'moonlight-anthem.mp3', {
        type: 'audio/mpeg',
      });
      const dropzone = screen.getByTestId('dashboard-dropzone');
      fireEvent.drop(dropzone, {
        dataTransfer: {
          files: [file],
        },
      });

      await waitFor(() => {
        expect(loadFileSpy).toHaveBeenCalledWith(file);
        expect(useUiStore.getState().projectName).toBe('moonlight-anthem');
        expect(useUiStore.getState().activeRoute).toBe('editor');
      });
    });
  });

  describe('ProjectsView', () => {
    it('renders clean empty state when no saved projects exist', () => {
      render(<ProjectsView />);

      expect(screen.getByText(/No Saved Projects Yet/i)).toBeInTheDocument();
      const ctaButton = screen.getByRole('button', { name: /Create Nightcore/i });
      fireEvent.click(ctaButton);
      expect(useUiStore.getState().activeRoute).toBe('dashboard');
    });

    it('renders saved projects and supports opening and deleting a project', async () => {
      const sampleProject: ProjectRecord = {
        id: 'proj-alpha',
        name: 'Aurora Nightcore',
        sourceFileName: 'aurora.mp3',
        audioBlobId: 'blob-alpha',
        artworkBlobId: null,
        duration: 150,
        originalBpm: 128,
        params: {
          ...useEditorStore.getState().params,
          speed: 1.25,
          pitchSemitones: 3.86,
          activePresetId: 'classic-nightcore',
        },
        visualizerConfig: {
          mode: 'spectrum',
          colorScheme: 'electric-blue',
          dimPercent: 35,
          blurPx: 4,
          beatZoom: true,
        },
        videoConfig: useVideoMakerStore.getState().config,
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      };

      useLibraryStore.setState({ projects: [sampleProject] });

      const openSpy = vi.spyOn(useLibraryStore.getState(), 'openProject').mockResolvedValue({
        project: sampleProject,
        audioBlob: new Blob(['audio'], { type: 'audio/mpeg' }),
        artworkBlob: null,
      });
      const deleteSpy = vi
        .spyOn(useLibraryStore.getState(), 'deleteProject')
        .mockResolvedValue(undefined);

      render(<ProjectsView />);

      expect(screen.getByText('Aurora Nightcore')).toBeInTheDocument();
      expect(screen.getByText(/aurora\.mp3/i)).toBeInTheDocument();
      expect(screen.getByText(/128\s*→\s*160\s*BPM/i)).toBeInTheDocument();

      // Search filtering
      const searchInput = screen.getByLabelText(/Filter projects/i);
      fireEvent.change(searchInput, { target: { value: 'nonexistent' } });
      expect(screen.getByText(/No projects match/i)).toBeInTheDocument();
      fireEvent.change(searchInput, { target: { value: '' } });

      fireEvent.click(screen.getByRole('button', { name: /Open/i }));
      await waitFor(() => {
        expect(openSpy).toHaveBeenCalledWith('proj-alpha');
        expect(useUiStore.getState().activeRoute).toBe('editor');
      });

      fireEvent.click(screen.getByRole('button', { name: /Delete/i }));
      fireEvent.click(screen.getByRole('button', { name: /Confirm/i }));
      await waitFor(() => {
        expect(deleteSpy).toHaveBeenCalledWith('proj-alpha');
      });
    });
  });

  describe('LibraryView', () => {
    it('renders clean empty state when library is empty', () => {
      render(<LibraryView />);

      expect(screen.getByText(/Your Studio Library Is Empty/i)).toBeInTheDocument();
    });

    it('renders exported items, previews via object URL, downloads via saveBlobToDisk, and deletes', async () => {
      const audioItem: LibraryItemRecord = {
        id: 'lib-1',
        projectId: 'proj-1',
        title: 'Starlight [Nightcore]',
        type: 'audio',
        format: 'mp3',
        blobId: 'blob-lib-1',
        sizeBytes: 2 * 1024 * 1024,
        duration: 96,
        sampleRate: 44100,
        bitrate: 192,
        createdAt: 1700000000000,
      };
      const videoItem: LibraryItemRecord = {
        id: 'lib-2',
        projectId: 'proj-1',
        title: 'Starlight Video',
        type: 'video',
        format: 'mp4',
        blobId: 'blob-lib-2',
        sizeBytes: 8 * 1024 * 1024,
        duration: 96,
        resolution: '1280x720',
        createdAt: 1700000005000,
      };

      useLibraryStore.setState({ libraryItems: [audioItem, videoItem] });

      const loadBlobSpy = vi
        .spyOn(studioStorage, 'loadLibraryBlob')
        .mockResolvedValue(new Blob(['media'], { type: 'audio/mpeg' }));
      const saveDiskSpy = vi
        .spyOn(fileSaveAdapter, 'saveBlobToDisk')
        .mockResolvedValue('download');
      const deleteSpy = vi
        .spyOn(useLibraryStore.getState(), 'deleteLibraryItem')
        .mockResolvedValue(undefined);

      const createUrlSpy = vi.fn().mockReturnValue('blob:preview-1');
      const revokeUrlSpy = vi.fn();
      vi.stubGlobal('URL', {
        ...URL,
        createObjectURL: createUrlSpy,
        revokeObjectURL: revokeUrlSpy,
      });

      render(<LibraryView />);

      expect(screen.getByText('Starlight [Nightcore]')).toBeInTheDocument();
      expect(screen.getByText('Starlight Video')).toBeInTheDocument();

      // Filter by Audio only
      fireEvent.click(screen.getByRole('button', { name: /^Audio$/i }));
      expect(screen.getByText('Starlight [Nightcore]')).toBeInTheDocument();
      expect(screen.queryByText('Starlight Video')).not.toBeInTheDocument();

      // Preview and stop revokes object URL
      fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
      await waitFor(() => {
        expect(loadBlobSpy).toHaveBeenCalledWith('blob-lib-1');
        expect(createUrlSpy).toHaveBeenCalled();
      });

      fireEvent.click(screen.getByRole('button', { name: /Stop/i }));
      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:preview-1');

      // Download
      fireEvent.click(screen.getByRole('button', { name: /Download/i }));
      await waitFor(() => {
        expect(saveDiskSpy).toHaveBeenCalledWith(
          expect.any(Blob),
          'Starlight [Nightcore].mp3',
          'audio/mpeg',
        );
      });

      // Delete
      fireEvent.click(screen.getByRole('button', { name: /Delete/i }));
      fireEvent.click(screen.getByRole('button', { name: /Confirm/i }));
      await waitFor(() => {
        expect(deleteSpy).toHaveBeenCalledWith('lib-1');
      });
    });

    it('revokes preview Object URLs once under StrictMode, on switch, and on unmount', async () => {
      const itemA: LibraryItemRecord = {
        id: 'lib-a',
        projectId: 'proj-1',
        title: 'Track A',
        type: 'audio',
        format: 'mp3',
        blobId: 'blob-a',
        sizeBytes: 1024,
        duration: 60,
        createdAt: 1700000000000,
      };
      const itemB: LibraryItemRecord = {
        id: 'lib-b',
        projectId: 'proj-1',
        title: 'Track B',
        type: 'video',
        format: 'mp4',
        blobId: 'blob-b',
        sizeBytes: 2048,
        duration: 60,
        createdAt: 1700000001000,
      };
      useLibraryStore.setState({ libraryItems: [itemA, itemB] });

      vi.spyOn(studioStorage, 'loadLibraryBlob').mockResolvedValue(
        new Blob(['media'], { type: 'audio/mpeg' }),
      );
      const createUrlSpy = vi
        .fn()
        .mockReturnValueOnce('blob:strict-1')
        .mockReturnValueOnce('blob:strict-2');
      const revokeUrlSpy = vi.fn();
      vi.stubGlobal('URL', {
        ...URL,
        createObjectURL: createUrlSpy,
        revokeObjectURL: revokeUrlSpy,
      });

      const { unmount } = render(
        <StrictMode>
          <LibraryView />
        </StrictMode>,
      );

      const previewButtons = screen.getAllByRole('button', { name: /Preview/i });
      fireEvent.click(previewButtons[0]);
      await waitFor(() => {
        expect(createUrlSpy).toHaveBeenCalledTimes(1);
      });

      // Switch to Track B preview: Track A URL revoked exactly once
      fireEvent.click(screen.getByRole('button', { name: /Preview/i }));
      await waitFor(() => {
        expect(createUrlSpy).toHaveBeenCalledTimes(2);
      });
      expect(revokeUrlSpy).toHaveBeenCalledTimes(1);
      expect(revokeUrlSpy).toHaveBeenNthCalledWith(1, 'blob:strict-1');

      // Unmount while Track B is active: Track B URL revoked cleanly
      unmount();
      expect(revokeUrlSpy).toHaveBeenCalledTimes(2);
      expect(revokeUrlSpy).toHaveBeenNthCalledWith(2, 'blob:strict-2');
    });
  });

  describe('PresetsView', () => {
    it('renders all 7 built-in preset cards (Classic Nightcore .. Ultra Speed) and applies presets', async () => {
      const customPreset: CustomPresetRecord = {
        id: 'custom-1',
        name: 'Midnight Boost',
        description: 'Custom crispy boost',
        params: {
          ...useEditorStore.getState().params,
          speed: 1.32,
          activePresetId: 'custom-1',
        },
        createdAt: 1700000000000,
      };
      useLibraryStore.setState({ customPresets: [customPreset] });

      const saveCustomSpy = vi
        .spyOn(useLibraryStore.getState(), 'saveCustomPreset')
        .mockResolvedValue({
          id: 'custom-2',
          name: 'New Custom',
          description: 'My sound',
          params: useEditorStore.getState().params,
          createdAt: Date.now(),
        });
      const deleteCustomSpy = vi
        .spyOn(useLibraryStore.getState(), 'deleteCustomPreset')
        .mockResolvedValue(undefined);

      render(<PresetsView />);

      for (const preset of BUILTIN_PRESETS) {
        expect(screen.getByRole('heading', { name: preset.name })).toBeInTheDocument();
      }
      expect(screen.getByRole('heading', { name: 'Midnight Boost' })).toBeInTheDocument();

      // Apply Vocal Boost (4th built-in preset)
      const applyButtons = screen.getAllByRole('button', { name: /Apply Preset/i });
      fireEvent.click(applyButtons[3]);

      expect(useEditorStore.getState().params.activePresetId).toBe('vocal-boost');
      expect(useEditorStore.getState().params.linked).toBe(false);
      expect(useEditorStore.getState().params.speed).toBe(1.2);
      expect(useEditorStore.getState().params.pitchSemitones).toBe(4.0);

      // Save a custom preset
      fireEvent.change(screen.getByLabelText(/Preset Name/i), {
        target: { value: 'New Custom' },
      });
      fireEvent.change(screen.getByLabelText(/Description/i), {
        target: { value: 'My sound' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Save Custom Preset/i }));

      await waitFor(() => {
        expect(saveCustomSpy).toHaveBeenCalledWith({
          name: 'New Custom',
          description: 'My sound',
        });
      });

      // Delete existing custom preset
      fireEvent.click(screen.getByRole('button', { name: /Delete Midnight Boost/i }));
      fireEvent.click(screen.getByRole('button', { name: /Confirm delete Midnight Boost/i }));
      await waitFor(() => {
        expect(deleteCustomSpy).toHaveBeenCalledWith('custom-1');
      });
    });
  });

  describe('AudioToolsView', () => {
    it('renders tabbed Audio Tools workspace and navigation back to Editor', () => {
      render(<AudioToolsView />);

      expect(screen.getByRole('heading', { name: /Audio Tools/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Trim & Fade/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Loudness Normalizer/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Batch Nightcore/i })).toBeInTheDocument();

      act(() => {
        fireEvent.click(screen.getByRole('button', { name: /Open Nightcore Editor/i }));
      });
      expect(useUiStore.getState().activeRoute).toBe('editor');
    });
  });
});
