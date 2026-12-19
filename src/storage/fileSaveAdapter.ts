import {
  isCapacitorNative,
  isTauriRuntime,
  saveWithCapacitor,
  saveWithTauri,
} from '../platform/nativeBridge';

export interface SaveFilePickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}

export interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: SaveFilePickerAcceptType[];
}

export interface FileSystemWritableStream {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

export interface FileSystemFileHandleLike {
  createWritable(): Promise<FileSystemWritableStream>;
}

export type FileSaveMode = 'download' | 'picker';

export interface SaveBlobOptions {
  saveMode?: FileSaveMode | 'auto';
  fileHandle?: FileSystemFileHandleLike;
}

type ShowSaveFilePickerFn = (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandleLike>;

const MIME_ESSENCE_RE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/;

function extractFileExtension(fileName: string): string | null {
  const match = /\.[a-z0-9]+$/i.exec(fileName.trim());
  return match ? match[0].toLowerCase() : null;
}

function extractMimeEssence(mimeType: string): string | null {
  const essence = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return MIME_ESSENCE_RE.test(essence) ? essence : null;
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError');
}

/** Returns true when `window.showSaveFilePicker` is available as a callable function in a web browser. */
export function isSaveFilePickerSupported(): boolean {
  if (isTauriRuntime() || isCapacitorNative()) {
    return false;
  }
  return (
    typeof window !== 'undefined' &&
    'showSaveFilePicker' in window &&
    typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  );
}

/** Returns true when a Save File Picker call failed due to environment/iframe restrictions. */
export function isPickerUnsupportedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const name = (err as { name?: string }).name;
  return name === 'SecurityError' || name === 'NotSupportedError';
}

function triggerAnchorDownload(blob: Blob, suggestedName: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') {
    throw new Error('Browser download fallback is unavailable in this environment.');
  }

  const payload = !blob.type && mimeType ? new Blob([blob], { type: mimeType }) : blob;
  const objectUrl = URL.createObjectURL(payload);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = suggestedName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);

  try {
    anchor.click();
  } finally {
    anchor.remove();
    // Defer revocation briefly so browsers finish initiating the download stream.
    setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1000);
  }
}

/**
 * Triggers a direct `<a download>` browser download for an exported Blob without
 * requiring transient user activation from a file picker.
 */
export function downloadBlob(blob: Blob, suggestedName: string, mimeType = ''): void {
  triggerAnchorDownload(blob, suggestedName, mimeType || blob.type);
}

/**
 * Prompts the user via `window.showSaveFilePicker` synchronously on click so transient
 * user activation is captured before long async rendering begins. Returns `null` when
 * the user cancels or the picker is unavailable.
 */
export async function pickSaveFileHandle(
  suggestedName: string,
  mimeType: string,
): Promise<FileSystemFileHandleLike | null> {
  const maybePicker =
    typeof window !== 'undefined' && 'showSaveFilePicker' in window
      ? (window as Window & { showSaveFilePicker?: ShowSaveFilePickerFn }).showSaveFilePicker
      : undefined;
  if (typeof maybePicker !== 'function') {
    return null;
  }
  const extension = extractFileExtension(suggestedName);
  const mimeEssence = extractMimeEssence(mimeType);
  const pickerOptions: SaveFilePickerOptions = { suggestedName };
  if (mimeEssence && extension) {
    pickerOptions.types = [
      {
        description: 'Media file',
        accept: { [mimeEssence]: [extension] },
      },
    ];
  }

  try {
    return await maybePicker(pickerOptions);
  } catch (err) {
    if (isAbortError(err)) {
      return null;
    }
    throw err;
  }
}

/**
 * Writes an exported Blob to a previously acquired `FileSystemFileHandle`.
 */
export async function writeBlobToFileHandle(
  handle: FileSystemFileHandleLike,
  blob: Blob,
): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await writable.write(blob);
    await writable.close();
  } catch (writeErr) {
    await writable.abort().catch(() => {});
    throw writeErr;
  }
}

/**
 * Saves an exported Blob using the native Tauri save dialog, Capacitor Cache + Share sheet,
 * or browser `<a download>` fallback when running on the web.
 */
export async function saveExportedBlob(
  blob: Blob,
  suggestedName: string,
  mimeType = '',
): Promise<'picker' | 'download' | 'cancelled'> {
  if (isTauriRuntime()) {
    return saveWithTauri(blob, suggestedName, mimeType);
  }
  if (isCapacitorNative()) {
    return saveWithCapacitor(blob, suggestedName, mimeType);
  }
  downloadBlob(blob, suggestedName, mimeType);
  return 'download';
}

/**
 * Saves an exported Blob to disk using either a pre-acquired file handle, native
 * Tauri/Capacitor bridges, a direct `<a download>` (`saveMode: 'download'`), or the
 * File System Access picker with `<a download>` fallback (`saveMode: 'auto' | 'picker'`).
 */
export async function saveBlobToDisk(
  blob: Blob,
  suggestedName: string,
  mimeType: string,
  options: SaveBlobOptions = {},
): Promise<'picker' | 'download' | 'cancelled'> {
  const { saveMode = 'auto', fileHandle } = options;

  if (fileHandle) {
    await writeBlobToFileHandle(fileHandle, blob);
    return 'picker';
  }

  if (isTauriRuntime()) {
    return saveWithTauri(blob, suggestedName, mimeType);
  }

  if (isCapacitorNative()) {
    return saveWithCapacitor(blob, suggestedName, mimeType);
  }

  if (saveMode === 'download') {
    downloadBlob(blob, suggestedName, mimeType);
    return 'download';
  }

  if (isSaveFilePickerSupported()) {
    try {
      const handle = await pickSaveFileHandle(suggestedName, mimeType);
      if (!handle) {
        return 'cancelled';
      }
      await writeBlobToFileHandle(handle, blob);
      return 'picker';
    } catch (err) {
      if (!isPickerUnsupportedError(err)) {
        throw err;
      }
    }
  }

  downloadBlob(blob, suggestedName, mimeType);
  return 'download';
}
