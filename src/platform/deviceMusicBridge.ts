import { isCapacitorNative, isTauriRuntime } from './nativeBridge';

export type DeviceMusicSource = 'android' | 'tauri' | 'web';

export type DeviceMusicPermissionStatus = 'granted' | 'denied' | 'prompt' | 'not-needed';

export interface DeviceAudioTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  fileName: string;
  durationSec: number | null;
  sizeBytes: number;
  mimeType: string;
  dateAdded: number;
  source: DeviceMusicSource;
  contentUri?: string;
  filePath?: string;
  webFile?: File;
}

export interface DeviceMusicScanResult {
  tracks: DeviceAudioTrack[];
  folderLabel: string;
}

export const MAX_DEVICE_AUDIO_BYTES = 250 * 1024 * 1024;
const MAX_WEB_SCAN_DEPTH = 5;
const MAX_WEB_TRACKS = 2000;

const SUPPORTED_EXTENSIONS = new Set([
  'mp3',
  'wav',
  'flac',
  'ogg',
  'm4a',
  'aac',
  'opus',
  'webm',
]);

interface CapacitorDeviceMusicPlugin {
  checkAudioPermission(): Promise<{ status: string }>;
  requestAudioPermission(): Promise<{ status: string }>;
  scanTracks(): Promise<{
    tracks: Array<{
      id: string;
      title: string;
      artist: string;
      album: string;
      fileName: string;
      durationSec?: number | null;
      sizeBytes: number;
      mimeType: string;
      dateAdded: number;
      contentUri: string;
    }>;
    folderLabel?: string;
  }>;
  prepareTrackFile(options: { contentUri: string }): Promise<{
    filePath: string;
    tempFileName?: string;
    mimeType?: string;
    sizeBytes?: number;
  }>;
  cleanupTempFile(options: { tempFileName: string }): Promise<void>;
}

interface TauriDeviceMusicResponse {
  tracks: Array<{
    id: string;
    title: string;
    artist: string;
    album: string;
    fileName: string;
    path: string;
    sizeBytes: number;
    mimeType: string;
    dateAdded: number;
  }>;
  folderLabel: string;
}

interface DirectoryPickerWindow {
  showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandle>;
}

/** Determine the active device music backend (`android`, `tauri`, or `web`). */
export function getDeviceMusicPlatform(): DeviceMusicSource {
  if (isCapacitorNative()) {
    return 'android';
  }
  if (isTauriRuntime()) {
    return 'tauri';
  }
  return 'web';
}

/** Extract clean artist & title from filenames such as `"Artist - Title.mp3"`. */
export function parseArtistAndTitleFromFileName(fileName: string): {
  artist: string;
  title: string;
} {
  const stem = fileName.replace(/\.[^.]+$/, '').trim() || fileName.trim() || 'Untitled Track';
  const splitIdx = stem.indexOf(' - ');
  if (splitIdx > 0) {
    const artist = stem.slice(0, splitIdx).trim();
    const title = stem.slice(splitIdx + 3).trim();
    if (artist && title) {
      return { artist, title };
    }
  }
  return { artist: 'Unknown Artist', title: stem };
}

/** Return true when a filename or MIME type represents a supported audio format. */
export function isSupportedAudioFileName(fileName: string, mimeType = ''): boolean {
  const lowerMime = mimeType.toLowerCase();
  if (lowerMime.startsWith('audio/')) {
    return true;
  }
  const dot = fileName.lastIndexOf('.');
  if (dot < 0 || dot + 1 >= fileName.length) {
    return false;
  }
  const ext = fileName.slice(dot + 1).toLowerCase();
  return SUPPORTED_EXTENSIONS.has(ext);
}

function normalizePermissionStatus(raw: string | undefined): DeviceMusicPermissionStatus {
  if (raw === 'granted') {
    return 'granted';
  }
  if (raw === 'denied') {
    return 'denied';
  }
  return 'prompt';
}

let cachedCapacitorPluginPromise: Promise<{
  plugin: CapacitorDeviceMusicPlugin;
  convertFileSrc: (path: string) => string;
}> | null = null;

async function getCapacitorDeviceMusicPlugin(): Promise<{
  plugin: CapacitorDeviceMusicPlugin;
  convertFileSrc: (path: string) => string;
}> {
  if (!cachedCapacitorPluginPromise) {
    cachedCapacitorPluginPromise = import('@capacitor/core').then((core) => ({
      plugin: core.registerPlugin<CapacitorDeviceMusicPlugin>('DeviceMusic'),
      convertFileSrc: core.Capacitor.convertFileSrc.bind(core.Capacitor),
    }));
  }
  return cachedCapacitorPluginPromise;
}

/** Check audio library permission status without prompting the user. */
export async function checkDeviceMusicPermission(): Promise<DeviceMusicPermissionStatus> {
  const platform = getDeviceMusicPlatform();
  if (platform !== 'android') {
    return 'not-needed';
  }
  const { plugin } = await getCapacitorDeviceMusicPlugin();
  const result = await plugin.checkAudioPermission();
  return normalizePermissionStatus(result?.status);
}

/** Prompt the user for Android audio permission (`READ_MEDIA_AUDIO` / legacy storage). */
export async function requestDeviceMusicPermission(): Promise<DeviceMusicPermissionStatus> {
  const platform = getDeviceMusicPlatform();
  if (platform !== 'android') {
    return 'not-needed';
  }
  const { plugin } = await getCapacitorDeviceMusicPlugin();
  const result = await plugin.requestAudioPermission();
  return normalizePermissionStatus(result?.status);
}

/** Scan device music via Android MediaStore or Tauri desktop Music folder. */
export async function scanDeviceMusic(options?: {
  customDir?: string;
}): Promise<DeviceMusicScanResult> {
  const platform = getDeviceMusicPlatform();

  if (platform === 'android') {
    const { plugin } = await getCapacitorDeviceMusicPlugin();
    const result = await plugin.scanTracks();
    const tracks: DeviceAudioTrack[] = (result.tracks ?? []).map((item) => ({
      id: item.id,
      title: item.title,
      artist: item.artist,
      album: item.album,
      fileName: item.fileName,
      durationSec: typeof item.durationSec === 'number' && Number.isFinite(item.durationSec)
        ? item.durationSec
        : null,
      sizeBytes: item.sizeBytes,
      mimeType: item.mimeType || 'audio/mpeg',
      dateAdded: item.dateAdded ?? 0,
      source: 'android',
      contentUri: item.contentUri,
    }));
    return {
      tracks,
      folderLabel: result.folderLabel || 'Device Music',
    };
  }

  if (platform === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core');
    const result = await invoke<TauriDeviceMusicResponse>('scan_device_music', {
      customDir: options?.customDir ?? null,
    });
    const tracks: DeviceAudioTrack[] = (result.tracks ?? []).map((item) => ({
      id: item.id,
      title: item.title,
      artist: item.artist,
      album: item.album,
      fileName: item.fileName,
      durationSec: null,
      sizeBytes: item.sizeBytes,
      mimeType: item.mimeType || 'audio/mpeg',
      dateAdded: item.dateAdded ?? 0,
      source: 'tauri',
      filePath: item.path,
    }));
    return {
      tracks,
      folderLabel: result.folderLabel || 'Music',
    };
  }

  return {
    tracks: [],
    folderLabel: 'Browser Music Folder',
  };
}

/** Open a native Tauri directory picker via Rust command that also approves the root for scanning. */
export async function pickDesktopMusicFolder(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const selected = await invoke<string | null>('pick_desktop_music_folder');
  if (typeof selected === 'string' && selected.trim().length > 0) {
    return selected.trim();
  }
  return null;
}

/** Return true when the browser supports the File System Access `showDirectoryPicker` API. */
export function hasWebDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
  );
}

function buildWebTrackFromFile(file: File, index: number, folderLabel: string): DeviceAudioTrack {
  const { artist, title } = parseArtistAndTitleFromFileName(file.name);
  const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? '';
  const pathParts = relativePath.split('/').filter(Boolean);
  const album =
    pathParts.length >= 2
      ? pathParts[pathParts.length - 2]
      : folderLabel;
  return {
    id: `web-${file.lastModified}-${file.size}-${index}`,
    title,
    artist,
    album,
    fileName: file.name,
    durationSec: null,
    sizeBytes: file.size,
    mimeType: file.type || 'audio/mpeg',
    dateAdded: Math.floor((file.lastModified || 0) / 1000),
    source: 'web',
    webFile: file,
  };
}

/** Convert a `<input webkitdirectory>` FileList into sorted `DeviceAudioTrack` items. */
export function scanWebDirectoryFiles(
  files: FileList | File[],
  fallbackLabel = 'Selected Folder',
): DeviceMusicScanResult {
  const list = Array.from(files);
  const firstRelPath =
    (list[0] as (File & { webkitRelativePath?: string }) | undefined)?.webkitRelativePath ?? '';
  const rootFolder = firstRelPath.split('/').filter(Boolean)[0] || fallbackLabel;

  const tracks: DeviceAudioTrack[] = [];
  for (let i = 0; i < list.length && tracks.length < MAX_WEB_TRACKS; i++) {
    const file = list[i];
    if (!file || file.size <= 0 || file.size > MAX_DEVICE_AUDIO_BYTES) {
      continue;
    }
    if (!isSupportedAudioFileName(file.name, file.type)) {
      continue;
    }
    tracks.push(buildWebTrackFromFile(file, i, rootFolder));
  }

  tracks.sort((a, b) => b.dateAdded - a.dateAdded);
  return { tracks, folderLabel: rootFolder };
}

async function walkWebDirectoryHandle(
  handle: FileSystemDirectoryHandle,
  depth: number,
  collected: File[],
): Promise<void> {
  if (depth > MAX_WEB_SCAN_DEPTH || collected.length >= MAX_WEB_TRACKS) {
    return;
  }

  const iterableHandle = handle as FileSystemDirectoryHandle & {
    values?: () => AsyncIterable<FileSystemHandle>;
  };
  if (typeof iterableHandle.values !== 'function') {
    return;
  }

  for await (const entry of iterableHandle.values()) {
    if (collected.length >= MAX_WEB_TRACKS) {
      break;
    }
    if (entry.kind === 'directory') {
      await walkWebDirectoryHandle(entry as FileSystemDirectoryHandle, depth + 1, collected);
    } else if (entry.kind === 'file') {
      try {
        const file = await (entry as FileSystemFileHandle).getFile();
        if (file.size > 0 && file.size <= MAX_DEVICE_AUDIO_BYTES && isSupportedAudioFileName(file.name, file.type)) {
          collected.push(file);
        }
      } catch {
        // Skip unreadable entries gracefully.
      }
    }
  }
}

/** Open the browser's `showDirectoryPicker` dialog and collect all supported audio files. */
export async function pickWebDirectoryWithApi(): Promise<DeviceMusicScanResult | null> {
  if (!hasWebDirectoryPicker()) {
    return null;
  }
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker!;
  try {
    const dirHandle = await picker({ mode: 'read' });
    const files: File[] = [];
    await walkWebDirectoryHandle(dirHandle, 0, files);
    const folderLabel = dirHandle.name || 'Music Folder';
    const tracks = files.map((file, index) => buildWebTrackFromFile(file, index, folderLabel));
    tracks.sort((a, b) => b.dateAdded - a.dateAdded);
    return { tracks, folderLabel };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return null;
    }
    throw error;
  }
}

/** Load any detected track as a `Blob` ready for `audioStore.loadAudioFile`. */
export async function loadDeviceTrackAsBlob(
  track: DeviceAudioTrack,
): Promise<{ blob: Blob; fileName: string }> {
  if (track.source === 'web') {
    if (!track.webFile) {
      throw new Error('This browser track reference is no longer available. Please reconnect the folder.');
    }
    return { blob: track.webFile, fileName: track.fileName };
  }

  if (track.source === 'android') {
    if (!track.contentUri) {
      throw new Error('Missing Android media URI for selected track.');
    }
    const { plugin, convertFileSrc } = await getCapacitorDeviceMusicPlugin();
    const prepared = await plugin.prepareTrackFile({ contentUri: track.contentUri });
    try {
      const fileUrl = convertFileSrc(prepared.filePath);
      const response = await fetch(fileUrl, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`Unable to read device audio track (HTTP ${response.status}).`);
      }
      const blob = await response.blob();
      return { blob, fileName: track.fileName };
    } finally {
      if (prepared.tempFileName) {
        void plugin.cleanupTempFile({ tempFileName: prepared.tempFileName }).catch(() => {});
      }
    }
  }

  if (track.source === 'tauri') {
    if (!track.filePath) {
      throw new Error('Missing desktop file path for selected track.');
    }
    const { invoke } = await import('@tauri-apps/api/core');
    const buffer = await invoke<ArrayBuffer>('read_device_music_file', {
      path: track.filePath,
    });
    const blob = new Blob([buffer], { type: track.mimeType || 'audio/mpeg' });
    return { blob, fileName: track.fileName };
  }

  throw new Error('Unsupported device music source.');
}
