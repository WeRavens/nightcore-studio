import { create } from 'zustand';
import {
  checkDeviceMusicPermission,
  getDeviceMusicPlatform,
  loadDeviceTrackAsBlob,
  pickDesktopMusicFolder,
  pickWebDirectoryWithApi,
  requestDeviceMusicPermission,
  scanDeviceMusic,
  scanWebDirectoryFiles,
  type DeviceAudioTrack,
  type DeviceMusicPermissionStatus,
  type DeviceMusicSource,
} from '../platform/deviceMusicBridge';
import { useAudioStore } from './audioStore';
import { useUiStore } from './uiStore';

export type DeviceMusicSortBy = 'recent' | 'title' | 'duration';

let activePlayRequestId = 0;

/** Filter tracks by title/artist/album query and apply the selected sort order. */
export function filterAndSortDeviceTracks(
  tracks: readonly DeviceAudioTrack[],
  searchQuery: string,
  sortBy: DeviceMusicSortBy,
): DeviceAudioTrack[] {
  const query = searchQuery.trim().toLowerCase();
  const filtered = query
    ? tracks.filter(
        (track) =>
          track.title.toLowerCase().includes(query) ||
          track.artist.toLowerCase().includes(query) ||
          track.album.toLowerCase().includes(query) ||
          track.fileName.toLowerCase().includes(query),
      )
    : [...tracks];

  if (sortBy === 'title') {
    filtered.sort((a, b) => a.title.localeCompare(b.title));
  } else if (sortBy === 'duration') {
    filtered.sort((a, b) => (b.durationSec ?? -1) - (a.durationSec ?? -1));
  } else {
    filtered.sort((a, b) => b.dateAdded - a.dateAdded);
  }
  return filtered;
}

export interface DeviceMusicState {
  platform: DeviceMusicSource;
  permissionStatus: DeviceMusicPermissionStatus;
  tracks: DeviceAudioTrack[];
  folderLabel: string | null;
  isScanning: boolean;
  hasScannedOnce: boolean;
  scanError: string | null;
  searchQuery: string;
  sortBy: DeviceMusicSortBy;
  activeTrackId: string | null;
  loadingTrackId: string | null;
  autoPlayNext: boolean;

  initAndAutoScan: () => Promise<void>;
  requestPermissionAndScan: () => Promise<void>;
  scan: (customDir?: string) => Promise<void>;
  pickDesktopFolderAndScan: () => Promise<void>;
  connectWebFolderWithPicker: () => Promise<'picked' | 'cancelled' | 'unsupported'>;
  setWebFolderFiles: (files: FileList | File[], folderLabel?: string) => void;
  playTrack: (trackId: string, options?: { openEditor?: boolean }) => Promise<boolean>;
  playNextTrack: () => Promise<boolean>;
  playPrevTrack: () => Promise<boolean>;
  setSearchQuery: (query: string) => void;
  setSortBy: (sortBy: DeviceMusicSortBy) => void;
  setAutoPlayNext: (enabled: boolean) => void;
  clearError: () => void;
  reset: () => void;
}

/**
 * Zustand store managing auto-detected device music tracks across Android MediaStore,
 * Tauri desktop Music folders, and connected Web/PWA folders with instant Nightcore playback.
 */
export const useDeviceMusicStore = create<DeviceMusicState>()((set, get) => ({
  platform: getDeviceMusicPlatform(),
  permissionStatus: getDeviceMusicPlatform() === 'android' ? 'prompt' : 'not-needed',
  tracks: [],
  folderLabel: null,
  isScanning: false,
  hasScannedOnce: false,
  scanError: null,
  searchQuery: '',
  sortBy: 'recent',
  activeTrackId: null,
  loadingTrackId: null,
  autoPlayNext: true,

  initAndAutoScan: async () => {
    const platform = getDeviceMusicPlatform();
    set({ platform });
    try {
      const permissionStatus = await checkDeviceMusicPermission();
      set({ permissionStatus });
      if (
        !get().hasScannedOnce &&
        ((platform === 'android' && permissionStatus === 'granted') || platform === 'tauri')
      ) {
        await get().scan();
      }
    } catch (error) {
      set({
        scanError: error instanceof Error ? error.message : 'Unable to check audio permission.',
      });
    }
  },

  requestPermissionAndScan: async () => {
    set({ scanError: null });
    try {
      const permissionStatus = await requestDeviceMusicPermission();
      set({ permissionStatus });
      if (permissionStatus === 'granted') {
        await get().scan();
      } else {
        set({
          scanError: 'Audio access permission is required to detect music on this device.',
        });
      }
    } catch (error) {
      set({
        scanError: error instanceof Error ? error.message : 'Failed to request audio permission.',
      });
    }
  },

  scan: async (customDir) => {
    if (get().isScanning) {
      return;
    }
    activePlayRequestId += 1;
    set({ isScanning: true, scanError: null, loadingTrackId: null });
    try {
      const result = await scanDeviceMusic({ customDir });
      set({
        tracks: result.tracks,
        folderLabel: result.folderLabel,
        isScanning: false,
        hasScannedOnce: true,
        activeTrackId: result.tracks.some((t) => t.id === get().activeTrackId)
          ? get().activeTrackId
          : null,
      });
    } catch (error) {
      set({
        isScanning: false,
        hasScannedOnce: true,
        scanError: error instanceof Error ? error.message : 'Failed to scan device music.',
      });
    }
  },

  pickDesktopFolderAndScan: async () => {
    set({ scanError: null });
    try {
      const selected = await pickDesktopMusicFolder();
      if (selected) {
        await get().scan(selected);
      }
    } catch (error) {
      set({
        scanError: error instanceof Error ? error.message : 'Unable to open folder picker.',
      });
    }
  },

  connectWebFolderWithPicker: async () => {
    set({ scanError: null });
    try {
      const result = await pickWebDirectoryWithApi();
      if (result === null) {
        // Distinguish unsupported browser vs user cancel.
        const supported =
          typeof window !== 'undefined' &&
          typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker ===
            'function';
        return supported ? 'cancelled' : 'unsupported';
      }
      activePlayRequestId += 1;
      set({
        tracks: result.tracks,
        folderLabel: result.folderLabel,
        hasScannedOnce: true,
        activeTrackId: null,
        loadingTrackId: null,
      });
      return 'picked';
    } catch (error) {
      set({
        scanError: error instanceof Error ? error.message : 'Unable to read selected folder.',
      });
      return 'cancelled';
    }
  },

  setWebFolderFiles: (files, folderLabel) => {
    activePlayRequestId += 1;
    const result = scanWebDirectoryFiles(files, folderLabel);
    set({
      tracks: result.tracks,
      folderLabel: result.folderLabel,
      hasScannedOnce: true,
      scanError: null,
      activeTrackId: null,
      loadingTrackId: null,
    });
  },

  playTrack: async (trackId, options) => {
    const track = get().tracks.find((item) => item.id === trackId);
    if (!track) {
      return false;
    }

    const requestId = ++activePlayRequestId;
    set({ loadingTrackId: trackId, scanError: null });

    try {
      const { blob, fileName } = await loadDeviceTrackAsBlob(track);
      if (requestId !== activePlayRequestId) {
        return false;
      }

      const audioStore = useAudioStore.getState();
      await audioStore.loadAudioFile(blob, fileName);
      if (requestId !== activePlayRequestId) {
        return false;
      }

      const uiStore = useUiStore.getState();
      uiStore.setProjectId(null);
      uiStore.setProjectName(track.title);

      await useAudioStore.getState().play();
      if (requestId !== activePlayRequestId) {
        return false;
      }

      set({ activeTrackId: trackId, loadingTrackId: null });
      if (options?.openEditor) {
        uiStore.setRoute('editor');
      }
      return true;
    } catch (error) {
      if (requestId !== activePlayRequestId) {
        return false;
      }
      const message =
        error instanceof Error ? error.message : 'Unable to play the selected device track.';
      set({ loadingTrackId: null, scanError: message });
      useUiStore.getState().addToast(message, 'error');
      return false;
    }
  },

  playNextTrack: async () => {
    const { tracks, searchQuery, sortBy, activeTrackId } = get();
    const queue = filterAndSortDeviceTracks(tracks, searchQuery, sortBy);
    if (queue.length === 0) {
      return false;
    }
    const idx = activeTrackId ? queue.findIndex((item) => item.id === activeTrackId) : -1;
    const nextIdx = (idx + 1) % queue.length;
    return get().playTrack(queue[nextIdx].id);
  },

  playPrevTrack: async () => {
    const { tracks, searchQuery, sortBy, activeTrackId } = get();
    const queue = filterAndSortDeviceTracks(tracks, searchQuery, sortBy);
    if (queue.length === 0) {
      return false;
    }
    const idx = activeTrackId ? queue.findIndex((item) => item.id === activeTrackId) : 0;
    const prevIdx = (idx - 1 + queue.length) % queue.length;
    return get().playTrack(queue[prevIdx].id);
  },

  setSearchQuery: (searchQuery) => set({ searchQuery }),

  setSortBy: (sortBy) => set({ sortBy }),

  setAutoPlayNext: (autoPlayNext) => set({ autoPlayNext }),

  clearError: () => set({ scanError: null }),

  reset: () => {
    activePlayRequestId += 1;
    set({
      tracks: [],
      folderLabel: null,
      isScanning: false,
      hasScannedOnce: false,
      scanError: null,
      searchQuery: '',
      sortBy: 'recent',
      activeTrackId: null,
      loadingTrackId: null,
      autoPlayNext: true,
    });
  },
}));
