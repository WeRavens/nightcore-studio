export const STEM_MODEL_CACHE_NAME = 'nightcore-ai-models-v1';

export const DEFAULT_HTDEMUCS_MODEL_URL =
  'https://huggingface.co/timcsy/demucs-web-onnx/resolve/main/htdemucs_embedded.onnx';

export const DEFAULT_HTDEMUCS_MODEL_SIZE_BYTES = 180_534_758;

export const MAX_LOCAL_ONNX_BYTES = 600 * 1024 * 1024;

export interface ModelDownloadProgress {
  loadedBytes: number;
  totalBytes: number | null;
  progress: number;
}

export interface CachedModelInfo {
  supported: boolean;
  cached: boolean;
  sizeBytes: number | null;
}

export interface DownloadModelOptions {
  signal?: AbortSignal;
  onProgress?: (progress: ModelDownloadProgress) => void;
}

export interface DownloadModelResult {
  buffer: ArrayBuffer;
  cached: boolean;
}

function createAbortError(message = 'Model download canceled.'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** Return true when the browser/WebView supports the Cache Storage API. */
export function isModelCacheSupported(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.caches !== 'undefined' &&
    typeof globalThis.caches.open === 'function'
  );
}

/** Inspect whether an ONNX model URL is already cached without loading its full body. */
export async function getCachedModelInfo(
  url: string = DEFAULT_HTDEMUCS_MODEL_URL,
): Promise<CachedModelInfo> {
  if (!isModelCacheSupported()) {
    return { supported: false, cached: false, sizeBytes: null };
  }

  try {
    const cache = await globalThis.caches.open(STEM_MODEL_CACHE_NAME);
    const match = await cache.match(url);
    if (!match) {
      return { supported: true, cached: false, sizeBytes: null };
    }

    const contentLengthHeader = match.headers.get('Content-Length');
    const parsedLength = contentLengthHeader ? Number(contentLengthHeader) : Number.NaN;
    if (Number.isFinite(parsedLength) && parsedLength > 0) {
      return { supported: true, cached: true, sizeBytes: parsedLength };
    }

    const blob = await match.clone().blob();
    return {
      supported: true,
      cached: true,
      sizeBytes: Number.isFinite(blob.size) && blob.size > 0 ? blob.size : null,
    };
  } catch {
    return { supported: false, cached: false, sizeBytes: null };
  }
}

/** Load a cached ONNX model's `ArrayBuffer` if present in Cache Storage. */
export async function getCachedModelArrayBuffer(
  url: string = DEFAULT_HTDEMUCS_MODEL_URL,
): Promise<ArrayBuffer | null> {
  if (!isModelCacheSupported()) {
    return null;
  }

  try {
    const cache = await globalThis.caches.open(STEM_MODEL_CACHE_NAME);
    const match = await cache.match(url);
    if (!match) {
      return null;
    }
    return await match.arrayBuffer();
  } catch {
    return null;
  }
}

function concatenateChunks(chunks: Uint8Array[], totalLength: number): Uint8Array {
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

/**
 * Download an ONNX model on demand with monotonic streaming progress and AbortSignal support,
 * then attempt to persist it inside Cache Storage. Storage quota errors never discard the
 * downloaded in-memory buffer (`cached: false` is returned instead).
 */
export async function downloadAndCacheStemModel(
  url: string = DEFAULT_HTDEMUCS_MODEL_URL,
  options: DownloadModelOptions = {},
): Promise<DownloadModelResult> {
  const { signal, onProgress } = options;
  if (signal?.aborted) {
    throw createAbortError();
  }

  const response = await fetch(url, { signal, mode: 'cors' });
  if (!response.ok) {
    throw new Error(`Failed to download AI model (HTTP ${response.status}).`);
  }

  const headerLength = response.headers.get('Content-Length');
  const parsedTotal = headerLength ? Number(headerLength) : Number.NaN;
  const totalBytes = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : null;

  let bytes: Uint8Array;
  let lastProgress = -1;
  const emitProgress = (loadedBytes: number) => {
    if (!onProgress) {
      return;
    }
    const denominator = totalBytes ?? DEFAULT_HTDEMUCS_MODEL_SIZE_BYTES;
    const rawProgress = denominator > 0 ? Math.min(1, loadedBytes / denominator) : 0;
    const progress = Math.max(lastProgress, rawProgress);
    lastProgress = progress;
    onProgress({ loadedBytes, totalBytes, progress });
  };

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let preallocated: Uint8Array | null =
      totalBytes !== null ? new Uint8Array(totalBytes) : null;
    let loadedBytes = 0;

    try {
      while (true) {
        if (signal?.aborted) {
          await reader.cancel().catch(() => {});
          throw createAbortError();
        }

        const { done, value } = await reader.read();
        if (signal?.aborted) {
          await reader.cancel().catch(() => {});
          throw createAbortError();
        }
        if (done) {
          break;
        }
        if (!value || value.byteLength === 0) {
          continue;
        }

        if (preallocated && loadedBytes + value.byteLength <= preallocated.byteLength) {
          preallocated.set(value, loadedBytes);
        } else {
          if (preallocated) {
            chunks.push(preallocated.subarray(0, loadedBytes).slice());
            preallocated = null;
          }
          chunks.push(value);
        }
        loadedBytes += value.byteLength;
        emitProgress(loadedBytes);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      if (isAbortError(error) || signal?.aborted) {
        throw createAbortError();
      }
      throw error;
    }

    if (preallocated && loadedBytes === preallocated.byteLength) {
      bytes = preallocated;
    } else if (preallocated) {
      bytes = preallocated.slice(0, loadedBytes);
    } else {
      bytes = concatenateChunks(chunks, loadedBytes);
    }
  } else {
    const arrayBuffer = await response.arrayBuffer();
    if (signal?.aborted) {
      throw createAbortError();
    }
    bytes = new Uint8Array(arrayBuffer);
    emitProgress(bytes.byteLength);
  }

  if (signal?.aborted) {
    throw createAbortError();
  }

  onProgress?.({
    loadedBytes: bytes.byteLength,
    totalBytes: totalBytes ?? bytes.byteLength,
    progress: 1,
  });

  // Reuse the underlying ArrayBuffer directly when exact-sized to avoid triple ~180 MB allocation.
  const buffer: ArrayBuffer =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? (bytes.buffer as ArrayBuffer)
      : (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);

  let cached = false;
  if (isModelCacheSupported()) {
    try {
      const cache = await globalThis.caches.open(STEM_MODEL_CACHE_NAME);
      if (signal?.aborted) {
        throw createAbortError();
      }
      const cacheResponse = new Response(buffer, {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(buffer.byteLength),
        },
      });
      await cache.put(url, cacheResponse);
      cached = true;
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) {
        throw createAbortError();
      }
      cached = false;
    }
  }

  if (signal?.aborted) {
    throw createAbortError();
  }

  return { buffer, cached };
}

/** Delete a cached ONNX model from Cache Storage. */
export async function deleteCachedStemModel(
  url: string = DEFAULT_HTDEMUCS_MODEL_URL,
): Promise<boolean> {
  if (!isModelCacheSupported()) {
    return false;
  }

  try {
    const cache = await globalThis.caches.open(STEM_MODEL_CACHE_NAME);
    return await cache.delete(url);
  } catch {
    return false;
  }
}

/** Validate and load a user-supplied local `.onnx` model file into memory. */
export async function readLocalOnnxFile(file: File): Promise<ArrayBuffer> {
  const lowerName = file.name.trim().toLowerCase();
  if (!lowerName.endsWith('.onnx')) {
    throw new Error('Please select a valid .onnx model file.');
  }
  if (file.size <= 0) {
    throw new Error('The selected .onnx model file is empty.');
  }
  if (file.size > MAX_LOCAL_ONNX_BYTES) {
    throw new Error('The selected .onnx model file exceeds the 600 MB limit.');
  }

  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Response(file).arrayBuffer();
}
