interface SaveFilePickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}

interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: SaveFilePickerAcceptType[];
}

interface FileSystemWritableStream {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

interface FileSystemFileHandleLike {
  createWritable(): Promise<FileSystemWritableStream>;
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

function isPickerUnsupportedError(err: unknown): boolean {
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
 * Saves an exported Blob to disk via the File System Access API when available,
 * falling back to an `<a download>` trigger on unsupported browsers.
 */
export async function saveBlobToDisk(
  blob: Blob,
  suggestedName: string,
  mimeType: string,
): Promise<'picker' | 'download' | 'cancelled'> {
  const maybePicker =
    typeof window !== 'undefined'
      ? (window as Window & { showSaveFilePicker?: ShowSaveFilePickerFn }).showSaveFilePicker
      : undefined;

  if (typeof maybePicker === 'function') {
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
      const handle = await maybePicker(pickerOptions);
      const writable = await handle.createWritable();
      try {
        await writable.write(blob);
        await writable.close();
      } catch (writeErr) {
        await writable.abort().catch(() => {});
        throw writeErr;
      }
      return 'picker';
    } catch (err) {
      if (isAbortError(err)) {
        return 'cancelled';
      }
      if (!isPickerUnsupportedError(err)) {
        throw err;
      }
    }
  }

  triggerAnchorDownload(blob, suggestedName, mimeType);
  return 'download';
}
