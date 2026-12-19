const BASE64_CHUNK_BYTES = 32766; // Exact multiple of 3 for padding-free chunked btoa encoding.
const CAPACITOR_WRITE_CHUNK_BYTES = 786432; // 768 KB, exact multiple of 3 for clean Base64 appends.
const DEFAULT_NATIVE_FILE_NAME = 'nightcore-export';
let capacitorExportCounter = 0;

interface CapacitorWindow {
  Capacitor?: {
    isNativePlatform?: () => boolean;
  };
}

/** Returns true when executing inside a Tauri v2 desktop webview. */
export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Returns true when executing inside a Capacitor native Android/iOS shell. */
export function isCapacitorNative(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as CapacitorWindow).Capacitor?.isNativePlatform?.())
  );
}

/** Converts a Blob to an ArrayBuffer safely across browsers and jsdom. */
export async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob.'));
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Encodes a Uint8Array into standard Base64 in 32,766-byte chunks so large media
 * buffers never trigger call-stack overflow errors.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) {
    return '';
  }

  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_BYTES) {
    const slice = bytes.subarray(offset, Math.min(offset + BASE64_CHUNK_BYTES, bytes.length));
    let binary = '';
    for (let i = 0; i < slice.length; i++) {
      binary += String.fromCharCode(slice[i]);
    }
    parts.push(btoa(binary));
  }
  return parts.join('');
}

/** Strips path separators, invalid filename characters, and leading dots. */
export function sanitizeNativeFileName(suggestedName: string): string {
  const cleaned = suggestedName
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/^[\s.]+/, '')
    .trim();
  return cleaned.length > 0 ? cleaned : DEFAULT_NATIVE_FILE_NAME;
}

/**
 * Builds a collision-free, URL-safe cache filename (`export-<slug>-<timestamp>-<n><ext>`)
 * without spaces or brackets so Android's `MimeTypeMap.getFileExtensionFromUrl` preserves
 * the real file extension.
 */
function buildCapacitorCacheFileName(suggestedName: string): string {
  const safeName = sanitizeNativeFileName(suggestedName);
  const extMatch = /\.[a-z0-9]+$/i.exec(safeName);
  const ext = extMatch ? extMatch[0].toLowerCase() : '';
  const rawBase = ext ? safeName.slice(0, -ext.length) : safeName;
  const slug = rawBase
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
  const baseSlug = slug.length > 0 ? slug : DEFAULT_NATIVE_FILE_NAME;
  capacitorExportCounter += 1;
  return `export-${baseSlug}-${Date.now()}-${capacitorExportCounter}${ext}`;
}

/**
 * Opens an external URL via Tauri v2's opener plugin when running inside the desktop shell.
 * Returns `false` on non-Tauri runtimes so callers can keep standard browser navigation.
 */
export async function openExternalUrl(url: string): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  await openUrl(url);
  return true;
}

function getDialogFilterName(mimeType: string): string {
  const normalized = mimeType.toLowerCase();
  if (normalized.startsWith('audio/')) {
    return 'Audio file';
  }
  if (normalized.startsWith('video/')) {
    return 'Video file';
  }
  if (normalized.includes('zip')) {
    return 'ZIP archive';
  }
  return 'Media file';
}

function isShareCancelledError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : typeof err === 'object' && err !== null && 'message' in err
          ? String((err as { message?: unknown }).message ?? '')
          : '';
  return /cancel|dismiss/i.test(message);
}

/** Saves an exported Blob via Tauri v2 native save dialog and filesystem plugin. */
export async function saveWithTauri(
  blob: Blob,
  suggestedName: string,
  mimeType: string,
): Promise<'picker' | 'cancelled'> {
  const [{ save }, { writeFile }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/plugin-fs'),
  ]);

  const safeName = sanitizeNativeFileName(suggestedName);
  const extMatch = /\.([a-z0-9]+)$/i.exec(safeName);
  const filters = extMatch
    ? [{ name: getDialogFilterName(mimeType), extensions: [extMatch[1].toLowerCase()] }]
    : undefined;

  const selectedPath = await save({
    defaultPath: safeName,
    ...(filters ? { filters } : {}),
  });
  if (selectedPath === null) {
    return 'cancelled';
  }

  const bytes = new Uint8Array(await blobToArrayBuffer(blob));
  await writeFile(selectedPath, bytes);
  return 'picker';
}

/**
 * Writes an exported Blob to Capacitor's cache directory in 768 KB Base64 chunks
 * and opens the native Share / Save sheet.
 */
export async function saveWithCapacitor(
  blob: Blob,
  suggestedName: string,
  mimeType: string,
): Promise<'download' | 'cancelled'> {
  void mimeType;
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);

  const filePath = buildCapacitorCacheFileName(suggestedName);

  try {
    if (blob.size === 0) {
      await Filesystem.writeFile({
        path: filePath,
        data: '',
        directory: Directory.Cache,
      });
    } else {
      for (let offset = 0; offset < blob.size; offset += CAPACITOR_WRITE_CHUNK_BYTES) {
        const slice = blob.slice(offset, Math.min(offset + CAPACITOR_WRITE_CHUNK_BYTES, blob.size));
        const bytes = new Uint8Array(await blobToArrayBuffer(slice));
        const data = uint8ArrayToBase64(bytes);

        if (offset === 0) {
          await Filesystem.writeFile({
            path: filePath,
            data,
            directory: Directory.Cache,
          });
        } else {
          await Filesystem.appendFile({
            path: filePath,
            data,
            directory: Directory.Cache,
          });
        }
      }
    }
  } catch (err) {
    await Filesystem.deleteFile({
      path: filePath,
      directory: Directory.Cache,
    }).catch(() => {});
    throw err;
  }

  const { uri } = await Filesystem.getUri({
    path: filePath,
    directory: Directory.Cache,
  });

  try {
    await Share.share({
      title: suggestedName,
      url: uri,
      dialogTitle: 'Save or Share Export',
    });
    return 'download';
  } catch (err) {
    if (isShareCancelledError(err)) {
      return 'cancelled';
    }
    throw err;
  }
}
