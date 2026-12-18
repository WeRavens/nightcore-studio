import type {
  AudioExportFormat,
  CustomPresetRecord,
  EditorParams,
  LibraryItemRecord,
  MediaBlobRecord,
  Mp3BitrateOption,
  ProjectRecord,
  SampleRateOption,
  VideoConfig,
  VisualizerConfig,
} from '../types/studio';
import { db } from './db';

/**
 * Raised when IndexedDB refuses a write due to browser storage quota exhaustion.
 */
export class StorageQuotaError extends Error {
  override readonly cause?: unknown;

  constructor(
    message = 'Local browser storage quota exceeded. Delete unused projects or exports and try again.',
    cause?: unknown,
  ) {
    super(message);
    this.name = 'StorageQuotaError';
    this.cause = cause;
  }
}

/**
 * Raised when a metadata record references a media blob that is no longer present in `mediaBlobs`.
 */
export class MissingMediaBlobError extends Error {
  readonly blobId: string;

  constructor(blobId: string, message?: string) {
    super(message ?? `Referenced media blob "${blobId}" is missing from local storage.`);
    this.name = 'MissingMediaBlobError';
    this.blobId = blobId;
  }
}

export interface SaveProjectInput {
  id?: string;
  name: string;
  sourceFileName: string;
  audioBlob?: Blob;
  audioBlobId?: string;
  artworkBlob?: Blob | null;
  artworkBlobId?: string | null;
  duration: number;
  originalBpm: number | null;
  params: EditorParams;
  visualizerConfig: VisualizerConfig;
  videoConfig: VideoConfig;
  createdAt?: number;
  updatedAt?: number;
}

export interface ProjectWithBlobs {
  project: ProjectRecord;
  audioBlob: Blob;
  artworkBlob: Blob | null;
}

export interface SaveLibraryItemInput {
  id?: string;
  projectId?: string | null;
  title: string;
  type: 'audio' | 'video';
  format: AudioExportFormat | 'mp4' | 'webm';
  blob: Blob;
  blobId?: string;
  sizeBytes?: number;
  duration: number;
  sampleRate?: SampleRateOption;
  bitrate?: Mp3BitrateOption;
  resolution?: string;
  createdAt?: number;
}

export interface SaveCustomPresetInput {
  id?: string;
  name: string;
  description: string;
  params: EditorParams;
  createdAt?: number;
}

function isQuotaExceededError(err: unknown, visited = new Set<unknown>()): boolean {
  if (!err || typeof err !== 'object' || visited.has(err)) {
    return false;
  }
  visited.add(err);

  const candidate = err as {
    name?: string;
    code?: number;
    inner?: unknown;
    cause?: unknown;
    failures?: unknown[];
  };

  if (candidate.name === 'QuotaExceededError' || candidate.code === 22) {
    return true;
  }

  if (isQuotaExceededError(candidate.inner, visited) || isQuotaExceededError(candidate.cause, visited)) {
    return true;
  }

  if (Array.isArray(candidate.failures)) {
    return candidate.failures.some((failure) => isQuotaExceededError(failure, visited));
  }

  return false;
}

async function withQuotaHandling<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (err) {
    if (isQuotaExceededError(err)) {
      throw new StorageQuotaError(undefined, err);
    }
    throw err;
  }
}

function buildMediaBlobRecord(id: string, blob: Blob, createdAt: number): MediaBlobRecord {
  return {
    id,
    mimeType: blob.type || 'application/octet-stream',
    blob,
    createdAt,
  };
}

/**
 * Deletes any blob IDs that are no longer referenced by any project or library item.
 * Must be invoked inside a read-write transaction covering projects, libraryItems, and mediaBlobs.
 */
async function deleteUnreferencedBlobs(blobIds: Array<string | null | undefined>): Promise<void> {
  const uniqueIds = new Set(blobIds.filter((id): id is string => Boolean(id)));

  for (const blobId of uniqueIds) {
    const [audioRefCount, artworkRefCount, libraryRefCount] = await Promise.all([
      db.projects.where('audioBlobId').equals(blobId).count(),
      db.projects.where('artworkBlobId').equals(blobId).count(),
      db.libraryItems.where('blobId').equals(blobId).count(),
    ]);

    if (audioRefCount + artworkRefCount + libraryRefCount === 0) {
      await db.mediaBlobs.delete(blobId);
    }
  }
}

/**
 * Saves or updates a project's metadata and associated audio/artwork blobs.
 */
export async function saveProject(input: SaveProjectInput): Promise<ProjectRecord> {
  return withQuotaHandling(() =>
    db.transaction('rw', [db.projects, db.libraryItems, db.mediaBlobs], async () => {
      const now = Date.now();
      const id = input.id ?? crypto.randomUUID();
      const existing = await db.projects.get(id);

      const audioBlobId = input.audioBlobId ?? existing?.audioBlobId ?? (input.audioBlob ? crypto.randomUUID() : undefined);
      if (!audioBlobId) {
        throw new Error('saveProject requires either audioBlob or an existing audioBlobId.');
      }

      if (input.audioBlob) {
        await db.mediaBlobs.put(buildMediaBlobRecord(audioBlobId, input.audioBlob, now));
      }

      let artworkBlobId: string | null;
      if (input.artworkBlob instanceof Blob) {
        artworkBlobId = input.artworkBlobId ?? existing?.artworkBlobId ?? crypto.randomUUID();
        await db.mediaBlobs.put(buildMediaBlobRecord(artworkBlobId, input.artworkBlob, now));
      } else if (input.artworkBlob === null) {
        artworkBlobId = null;
      } else {
        artworkBlobId = input.artworkBlobId !== undefined ? input.artworkBlobId : (existing?.artworkBlobId ?? null);
      }

      const record: ProjectRecord = {
        id,
        name: input.name,
        sourceFileName: input.sourceFileName,
        audioBlobId,
        artworkBlobId,
        duration: input.duration,
        originalBpm: input.originalBpm,
        params: input.params,
        visualizerConfig: input.visualizerConfig,
        videoConfig: input.videoConfig,
        createdAt: input.createdAt ?? existing?.createdAt ?? now,
        updatedAt: input.updatedAt ?? now,
      };

      await db.projects.put(record);

      const supersededBlobIds: Array<string | null | undefined> = [];
      if (existing?.audioBlobId && existing.audioBlobId !== audioBlobId) {
        supersededBlobIds.push(existing.audioBlobId);
      }
      if (existing?.artworkBlobId && existing.artworkBlobId !== artworkBlobId) {
        supersededBlobIds.push(existing.artworkBlobId);
      }
      if (supersededBlobIds.length > 0) {
        await deleteUnreferencedBlobs(supersededBlobIds);
      }

      return record;
    }),
  );
}

/**
 * Lists all saved project metadata records ordered by most recently updated.
 */
export async function listProjects(): Promise<ProjectRecord[]> {
  return db.projects.orderBy('updatedAt').reverse().toArray();
}

/**
 * Loads a project along with its audio and optional artwork blobs.
 * Throws `MissingMediaBlobError` if any referenced blob row is missing.
 */
export async function loadProjectWithBlobs(id: string): Promise<ProjectWithBlobs | null> {
  const project = await db.projects.get(id);
  if (!project) {
    return null;
  }

  const audioRecord = await db.mediaBlobs.get(project.audioBlobId);
  if (!audioRecord) {
    throw new MissingMediaBlobError(project.audioBlobId);
  }

  let artworkBlob: Blob | null = null;
  if (project.artworkBlobId) {
    const artworkRecord = await db.mediaBlobs.get(project.artworkBlobId);
    if (!artworkRecord) {
      throw new MissingMediaBlobError(project.artworkBlobId);
    }
    artworkBlob = artworkRecord.blob;
  }

  return {
    project,
    audioBlob: audioRecord.blob,
    artworkBlob,
  };
}

/**
 * Deletes a project and cleans up its unreferenced audio/artwork blobs.
 */
export async function deleteProject(id: string): Promise<void> {
  await db.transaction('rw', [db.projects, db.libraryItems, db.mediaBlobs], async () => {
    const project = await db.projects.get(id);
    if (!project) {
      return;
    }

    await db.projects.delete(id);
    await deleteUnreferencedBlobs([project.audioBlobId, project.artworkBlobId]);
  });
}

/**
 * Saves an exported audio or video item and its underlying binary blob.
 */
export async function saveLibraryItem(input: SaveLibraryItemInput): Promise<LibraryItemRecord> {
  return withQuotaHandling(() =>
    db.transaction('rw', [db.libraryItems, db.mediaBlobs], async () => {
      const now = Date.now();
      const id = input.id ?? crypto.randomUUID();
      const existing = await db.libraryItems.get(id);
      const blobId = input.blobId ?? existing?.blobId ?? crypto.randomUUID();
      const createdAt = input.createdAt ?? existing?.createdAt ?? now;

      await db.mediaBlobs.put(buildMediaBlobRecord(blobId, input.blob, createdAt));

      const record: LibraryItemRecord = {
        id,
        projectId: input.projectId ?? null,
        title: input.title,
        type: input.type,
        format: input.format,
        blobId,
        sizeBytes: input.sizeBytes ?? input.blob.size,
        duration: input.duration,
        sampleRate: input.sampleRate,
        bitrate: input.bitrate,
        resolution: input.resolution,
        createdAt,
      };

      await db.libraryItems.put(record);
      return record;
    }),
  );
}

/**
 * Lists all exported library items ordered by newest first.
 */
export async function listLibraryItems(): Promise<LibraryItemRecord[]> {
  return db.libraryItems.orderBy('createdAt').reverse().toArray();
}

/**
 * Loads a binary export blob from `mediaBlobs`, throwing `MissingMediaBlobError` if absent.
 */
export async function loadLibraryBlob(blobId: string): Promise<Blob> {
  const record = await db.mediaBlobs.get(blobId);
  if (!record) {
    throw new MissingMediaBlobError(blobId);
  }
  return record.blob;
}

/**
 * Deletes a library item and its unreferenced blob from `mediaBlobs`.
 */
export async function deleteLibraryItem(id: string): Promise<void> {
  await db.transaction('rw', [db.projects, db.libraryItems, db.mediaBlobs], async () => {
    const item = await db.libraryItems.get(id);
    if (!item) {
      return;
    }

    await db.libraryItems.delete(id);
    await deleteUnreferencedBlobs([item.blobId]);
  });
}

/**
 * Saves or updates a user-created preset.
 */
export async function saveCustomPreset(input: SaveCustomPresetInput): Promise<CustomPresetRecord> {
  return withQuotaHandling(async () => {
    const id = input.id ?? crypto.randomUUID();
    const existing = await db.customPresets.get(id);
    const record: CustomPresetRecord = {
      id,
      name: input.name,
      description: input.description,
      params: input.params,
      createdAt: input.createdAt ?? existing?.createdAt ?? Date.now(),
    };

    await db.customPresets.put(record);
    return record;
  });
}

/**
 * Lists all custom user presets ordered by newest first.
 */
export async function listCustomPresets(): Promise<CustomPresetRecord[]> {
  return db.customPresets.orderBy('createdAt').reverse().toArray();
}

/**
 * Deletes a custom user preset by ID.
 */
export async function deleteCustomPreset(id: string): Promise<void> {
  await db.customPresets.delete(id);
}

/**
 * Returns browser storage usage and quota estimates, falling back to summing stored blob sizes.
 */
export async function getStorageUsage(): Promise<{ usedBytes: number; quotaBytes: number }> {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      return {
        usedBytes: estimate.usage ?? 0,
        quotaBytes: estimate.quota ?? 0,
      };
    } catch {
      // Fall back to summing local blob sizes when storage.estimate() fails.
    }
  }

  const blobs = await db.mediaBlobs.toArray();
  const usedBytes = blobs.reduce((total, record) => total + record.blob.size, 0);
  return { usedBytes, quotaBytes: 0 };
}
