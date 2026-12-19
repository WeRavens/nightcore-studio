import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { DEFAULT_EDITOR_PARAMS } from '../audio/presets';
import { db } from './db';
import { StorageQuotaError } from './studioStorage';
import type {
  CustomPresetRecord,
  EditorParams,
  MediaBlobRecord,
  ProjectRecord,
  VideoConfig,
  VisualizerConfig,
} from '../types/studio';

export const WORKSPACE_BACKUP_SCHEMA_VERSION = 1;
export const MAX_BACKUP_ZIP_BYTES = 250 * 1024 * 1024;
export const MAX_BACKUP_ENTRIES = 500;

export interface WorkspaceBackupManifest {
  schemaVersion: number;
  appVersion: string;
  exportedAt: number;
  projects: ProjectRecord[];
  customPresets: CustomPresetRecord[];
  blobMimeTypes: Record<string, string>;
}

export interface WorkspaceRestoreResult {
  projectsRestored: number;
  presetsRestored: number;
}

const DEFAULT_VISUALIZER_CONFIG: VisualizerConfig = {
  mode: 'spectrum',
  colorScheme: 'electric-blue',
  dimPercent: 35,
  blurPx: 4,
  beatZoom: true,
};

const DEFAULT_VIDEO_CONFIG: VideoConfig = {
  aspectRatio: '16:9',
  resolution: '1080p',
  fps: 30,
  title: '',
  subtitle: '',
  textPosition: 'bottom',
  particleEffect: 'none',
  particleIntensity: 60,
  lyricsText: '',
  lyricsSyncToSpeed: true,
  lyricsOffsetSec: 0,
  lyricsPosition: 'bottom',
};

async function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read backup archive.'));
      reader.readAsArrayBuffer(blob);
    });
  }
  return new Response(blob).arrayBuffer();
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, num));
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function sanitizeRestoredMimeType(rawMime: unknown): string {
  if (typeof rawMime !== 'string') {
    return 'application/octet-stream';
  }
  const essence = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (essence.startsWith('audio/') && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(essence)) {
    return essence;
  }
  if (ALLOWED_IMAGE_MIME_TYPES.has(essence)) {
    return essence;
  }
  return 'application/octet-stream';
}

function isQuotaExceededError(err: unknown, visited = new Set<unknown>()): boolean {
  if (!err || typeof err !== 'object' || visited.has(err)) {
    return false;
  }
  visited.add(err);
  const candidate = err as { name?: string; code?: number; inner?: unknown; cause?: unknown };
  if (candidate.name === 'QuotaExceededError' || candidate.code === 22) {
    return true;
  }
  return isQuotaExceededError(candidate.inner, visited) || isQuotaExceededError(candidate.cause, visited);
}

function sanitizeEditorParams(raw: Partial<EditorParams> | undefined): EditorParams {
  const eqRaw = Array.isArray(raw?.eqBands) ? raw.eqBands : DEFAULT_EDITOR_PARAMS.eqBands;
  const sanitized: EditorParams = {
    linked: typeof raw?.linked === 'boolean' ? raw.linked : DEFAULT_EDITOR_PARAMS.linked,
    speed: clamp(raw?.speed, 0.5, 2.0, DEFAULT_EDITOR_PARAMS.speed),
    pitchSemitones: clamp(raw?.pitchSemitones, -12, 12, DEFAULT_EDITOR_PARAMS.pitchSemitones),
    volume: clamp(raw?.volume, 0, 2, DEFAULT_EDITOR_PARAMS.volume),
    bassDb: clamp(raw?.bassDb, -12, 12, DEFAULT_EDITOR_PARAMS.bassDb),
    trebleDb: clamp(raw?.trebleDb, -12, 12, DEFAULT_EDITOR_PARAMS.trebleDb),
    reverbMix: clamp(raw?.reverbMix, 0, 1, DEFAULT_EDITOR_PARAMS.reverbMix),
    reverbDecay: clamp(raw?.reverbDecay, 0.2, 6, DEFAULT_EDITOR_PARAMS.reverbDecay),
    eqEnabled: typeof raw?.eqEnabled === 'boolean' ? raw.eqEnabled : DEFAULT_EDITOR_PARAMS.eqEnabled,
    eqBands: [
      clamp(eqRaw[0], -12, 12, 0),
      clamp(eqRaw[1], -12, 12, 0),
      clamp(eqRaw[2], -12, 12, 0),
      clamp(eqRaw[3], -12, 12, 0),
      clamp(eqRaw[4], -12, 12, 0),
    ],
    activePresetId: typeof raw?.activePresetId === 'string' ? raw.activePresetId : null,
  };
  if (typeof raw?.stereoWidth === 'number' && Number.isFinite(raw.stereoWidth)) {
    sanitized.stereoWidth = clamp(raw.stereoWidth, 0, 200, 100);
  }
  if (typeof raw?.formantShift === 'number' && Number.isFinite(raw.formantShift)) {
    sanitized.formantShift = clamp(raw.formantShift, -100, 100, 0);
  }
  return sanitized;
}

function sanitizeVisualizerConfig(raw: Partial<VisualizerConfig> | undefined): VisualizerConfig {
  const modes = ['spectrum', 'bars', 'circular', 'beat', 'waveform'] as const;
  const schemes = ['electric-blue', 'cyan-ice', 'dual-glow'] as const;
  return {
    mode: modes.includes(raw?.mode as VisualizerConfig['mode'])
      ? (raw!.mode as VisualizerConfig['mode'])
      : DEFAULT_VISUALIZER_CONFIG.mode,
    colorScheme: schemes.includes(raw?.colorScheme as VisualizerConfig['colorScheme'])
      ? (raw!.colorScheme as VisualizerConfig['colorScheme'])
      : DEFAULT_VISUALIZER_CONFIG.colorScheme,
    dimPercent: clamp(raw?.dimPercent, 0, 100, DEFAULT_VISUALIZER_CONFIG.dimPercent),
    blurPx: clamp(raw?.blurPx, 0, 40, DEFAULT_VISUALIZER_CONFIG.blurPx),
    beatZoom: typeof raw?.beatZoom === 'boolean' ? raw.beatZoom : DEFAULT_VISUALIZER_CONFIG.beatZoom,
  };
}

function sanitizeVideoConfig(raw: Partial<VideoConfig> | undefined): VideoConfig {
  const particles = ['none', 'rain', 'snow', 'sparks'] as const;
  const positions = ['top', 'center', 'bottom'] as const;
  const watermarkPositions = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
  return {
    aspectRatio: raw?.aspectRatio === '9:16' ? '9:16' : '16:9',
    resolution: raw?.resolution === '720p' ? '720p' : '1080p',
    fps: raw?.fps === 60 ? 60 : 30,
    title: typeof raw?.title === 'string' ? raw.title : '',
    subtitle: typeof raw?.subtitle === 'string' ? raw.subtitle : '',
    textPosition: raw?.textPosition === 'top' ? 'top' : 'bottom',
    particleEffect: particles.includes(raw?.particleEffect as NonNullable<VideoConfig['particleEffect']>)
      ? raw!.particleEffect
      : DEFAULT_VIDEO_CONFIG.particleEffect,
    particleIntensity: clamp(raw?.particleIntensity, 0, 100, 60),
    lyricsText: typeof raw?.lyricsText === 'string' ? raw.lyricsText : '',
    lyricsSyncToSpeed:
      typeof raw?.lyricsSyncToSpeed === 'boolean'
        ? raw.lyricsSyncToSpeed
        : DEFAULT_VIDEO_CONFIG.lyricsSyncToSpeed,
    lyricsOffsetSec: clamp(raw?.lyricsOffsetSec, -5, 5, 0),
    lyricsPosition: positions.includes(raw?.lyricsPosition as NonNullable<VideoConfig['lyricsPosition']>)
      ? raw!.lyricsPosition
      : DEFAULT_VIDEO_CONFIG.lyricsPosition,
    watermarkPosition: watermarkPositions.includes(
      raw?.watermarkPosition as NonNullable<VideoConfig['watermarkPosition']>,
    )
      ? raw!.watermarkPosition
      : 'top-right',
    watermarkOpacity: clamp(raw?.watermarkOpacity, 10, 100, 75),
    watermarkSizePercent: clamp(raw?.watermarkSizePercent, 5, 25, 12),
  };
}

function sanitizeBlobKey(blobId: string): string {
  return blobId.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function isUnsafeZipPath(entryPath: string): boolean {
  if (!entryPath || /[\u0000-\u001f]/.test(entryPath)) {
    return true;
  }
  if (entryPath.startsWith('/') || entryPath.startsWith('\\') || /^[a-zA-Z]:/.test(entryPath)) {
    return true;
  }
  const normalized = entryPath.replace(/\\/g, '/').replace(/\/$/, '');
  if (!normalized) {
    return true;
  }
  return normalized.split('/').some((segment) => segment === '..' || segment === '');
}

function deduplicateName(rawName: string, usedNamesLower: Set<string>): string {
  const baseName = rawName.trim() || 'Untitled';
  const lowerBase = baseName.toLowerCase();
  if (!usedNamesLower.has(lowerBase)) {
    usedNamesLower.add(lowerBase);
    return baseName;
  }

  let candidate = `${baseName} (Restored)`;
  let counter = 2;
  while (usedNamesLower.has(candidate.toLowerCase())) {
    candidate = `${baseName} (Restored ${counter})`;
    counter++;
  }
  usedNamesLower.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Builds the default dated filename for a workspace backup archive.
 */
export function buildWorkspaceBackupFileName(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `Nightcore Studio Backup ${year}-${month}-${day}.zip`;
}

/**
 * Exports all saved projects (metadata + referenced source audio/artwork blobs) and
 * custom presets into an uncompressed ZIP archive (`application/zip`).
 * Rendered `libraryItems` are intentionally excluded to keep backups fast and portable.
 */
export async function exportWorkspaceBackupBlob(): Promise<Blob> {
  const [projects, customPresets] = await Promise.all([
    db.projects.toArray(),
    db.customPresets.toArray(),
  ]);

  if (projects.length === 0 && customPresets.length === 0) {
    throw new Error('No projects or custom presets to back up yet.');
  }

  const blobIds = new Set<string>();
  for (const project of projects) {
    if (project.audioBlobId) {
      blobIds.add(project.audioBlobId);
    }
    if (project.artworkBlobId) {
      blobIds.add(project.artworkBlobId);
    }
  }

  const files: Record<string, Uint8Array> = {};
  const blobMimeTypes: Record<string, string> = {};

  for (const blobId of blobIds) {
    const record = await db.mediaBlobs.get(blobId);
    if (!record) {
      throw new Error(`Missing media blob "${blobId}" required for backup.`);
    }
    const entryPath = `blobs/${sanitizeBlobKey(blobId)}`;
    const bytes = new Uint8Array(await readBlobAsArrayBuffer(record.blob));
    files[entryPath] = bytes;
    blobMimeTypes[blobId] = record.mimeType || record.blob.type || 'application/octet-stream';
  }

  const manifest: WorkspaceBackupManifest = {
    schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION,
    appVersion: '2.1.0',
    exportedAt: Date.now(),
    projects,
    customPresets,
    blobMimeTypes,
  };

  files['manifest.json'] = strToU8(JSON.stringify(manifest));

  const zipBytes = zipSync(files, { level: 0 });
  return new Blob(
    [new Uint8Array(zipBytes.buffer as ArrayBuffer, zipBytes.byteOffset, zipBytes.byteLength)],
    { type: 'application/zip' },
  );
}

/**
 * Validates and non-destructively merges a workspace backup `.zip` into IndexedDB.
 * Allocates fresh UUIDs for all restored records and deduplicates colliding names.
 */
export async function importWorkspaceBackupBlob(blob: Blob): Promise<WorkspaceRestoreResult> {
  if (!blob || blob.size <= 0) {
    throw new Error('Backup archive is empty.');
  }
  if (blob.size > MAX_BACKUP_ZIP_BYTES) {
    throw new Error('Backup archive exceeds the 250 MB safety limit.');
  }

  const rawBytes = new Uint8Array(await readBlobAsArrayBuffer(blob));
  let entries: Record<string, Uint8Array>;
  let entryCount = 0;
  let declaredBytes = 0;
  let unsafeError: string | null = null;
  try {
    entries = unzipSync(rawBytes, {
      filter(file) {
        entryCount++;
        if (entryCount > MAX_BACKUP_ENTRIES) {
          unsafeError = `Backup archive contains too many entries (max ${MAX_BACKUP_ENTRIES}).`;
          return false;
        }
        if (isUnsafeZipPath(file.name)) {
          unsafeError = `Unsafe file path detected in backup archive: "${file.name}".`;
          return false;
        }
        declaredBytes += file.originalSize || 0;
        if (declaredBytes > MAX_BACKUP_ZIP_BYTES) {
          unsafeError = 'Backup archive extracted size exceeds the 250 MB safety limit.';
          return false;
        }
        return !file.name.endsWith('/');
      },
    });
  } catch {
    throw new Error('Invalid or corrupted backup ZIP file.');
  }

  if (unsafeError) {
    throw new Error(unsafeError);
  }

  let actualBytes = 0;
  for (const key of Object.keys(entries)) {
    actualBytes += entries[key].byteLength;
    if (actualBytes > MAX_BACKUP_ZIP_BYTES) {
      throw new Error('Backup archive extracted size exceeds the 250 MB safety limit.');
    }
  }

  const manifestBytes = Object.hasOwn(entries, 'manifest.json') ? entries['manifest.json'] : undefined;
  if (!manifestBytes) {
    throw new Error('Backup archive is missing manifest.json.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(strFromU8(manifestBytes));
  } catch {
    throw new Error('Backup manifest.json could not be parsed.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup manifest format.');
  }

  const manifest = parsed as Partial<WorkspaceBackupManifest>;
  if (manifest.schemaVersion !== WORKSPACE_BACKUP_SCHEMA_VERSION) {
    throw new Error(`Unsupported backup schema version: ${String(manifest.schemaVersion)}.`);
  }
  if (!Array.isArray(manifest.projects) || !Array.isArray(manifest.customPresets)) {
    throw new Error('Backup manifest is missing projects or customPresets arrays.');
  }

  const mimeMap =
    manifest.blobMimeTypes && typeof manifest.blobMimeTypes === 'object'
      ? manifest.blobMimeTypes
      : {};

  // Validate required project blobs before touching IndexedDB.
  const requiredBlobIds = new Set<string>();
  for (const proj of manifest.projects) {
    if (!proj || typeof proj !== 'object' || typeof proj.audioBlobId !== 'string' || !proj.audioBlobId) {
      throw new Error('Backup contains a project with a missing audioBlobId.');
    }
    const audioKey = `blobs/${sanitizeBlobKey(proj.audioBlobId)}`;
    const audioEntry = Object.hasOwn(entries, audioKey) ? entries[audioKey] : undefined;
    if (!audioEntry || audioEntry.byteLength === 0) {
      throw new Error(`Backup is missing audio data for project "${proj.name ?? 'Untitled'}".`);
    }
    requiredBlobIds.add(proj.audioBlobId);

    if (typeof proj.artworkBlobId === 'string' && proj.artworkBlobId) {
      const artKey = `blobs/${sanitizeBlobKey(proj.artworkBlobId)}`;
      const artEntry = Object.hasOwn(entries, artKey) ? entries[artKey] : undefined;
      if (!artEntry || artEntry.byteLength === 0) {
        throw new Error(`Backup is missing artwork data for project "${proj.name ?? 'Untitled'}".`);
      }
      requiredBlobIds.add(proj.artworkBlobId);
    }
  }

  const now = Date.now();
  try {
    return await db.transaction('rw', [db.projects, db.customPresets, db.mediaBlobs], async () => {
      const [existingProjects, existingPresets] = await Promise.all([
        db.projects.toArray(),
        db.customPresets.toArray(),
      ]);

      const usedProjectNames = new Set(existingProjects.map((p) => p.name.toLowerCase()));
      const usedPresetNames = new Set(existingPresets.map((p) => p.name.toLowerCase()));

      const remappedBlobIds = new Map<string, string>();
      for (const oldBlobId of requiredBlobIds) {
        const newBlobId = crypto.randomUUID();
        remappedBlobIds.set(oldBlobId, newBlobId);
        const entryBytes = entries[`blobs/${sanitizeBlobKey(oldBlobId)}`];
        const rawMime = Object.hasOwn(mimeMap, oldBlobId) ? mimeMap[oldBlobId] : undefined;
        const mimeType = sanitizeRestoredMimeType(rawMime);
        const copiedBytes = new Uint8Array(entryBytes.byteLength);
        copiedBytes.set(entryBytes);
        const blobRecord: MediaBlobRecord = {
          id: newBlobId,
          mimeType,
          blob: new Blob([copiedBytes], { type: mimeType }),
          createdAt: now,
        };
        await db.mediaBlobs.put(blobRecord);
      }

      let projectsRestored = 0;
      for (const proj of manifest.projects!) {
        const newAudioBlobId = remappedBlobIds.get(proj.audioBlobId)!;
        const newArtworkBlobId =
          typeof proj.artworkBlobId === 'string' && proj.artworkBlobId
            ? (remappedBlobIds.get(proj.artworkBlobId) ?? null)
            : null;

        const projectRecord: ProjectRecord = {
          id: crypto.randomUUID(),
          name: deduplicateName(typeof proj.name === 'string' ? proj.name : 'Untitled Project', usedProjectNames),
          sourceFileName:
            typeof proj.sourceFileName === 'string' && proj.sourceFileName.trim()
              ? proj.sourceFileName
              : 'restored-track.wav',
          audioBlobId: newAudioBlobId,
          artworkBlobId: newArtworkBlobId,
          duration: clamp(proj.duration, 0, 60 * 60 * 12, 0),
          originalBpm:
            typeof proj.originalBpm === 'number' &&
            Number.isFinite(proj.originalBpm) &&
            proj.originalBpm >= 20 &&
            proj.originalBpm <= 400
              ? proj.originalBpm
              : null,
          params: sanitizeEditorParams(proj.params),
          visualizerConfig: sanitizeVisualizerConfig(proj.visualizerConfig),
          videoConfig: sanitizeVideoConfig(proj.videoConfig),
          createdAt: typeof proj.createdAt === 'number' && Number.isFinite(proj.createdAt) ? proj.createdAt : now,
          updatedAt: typeof proj.updatedAt === 'number' && Number.isFinite(proj.updatedAt) ? proj.updatedAt : now,
        };
        await db.projects.put(projectRecord);
        projectsRestored++;
      }

      let presetsRestored = 0;
      for (const preset of manifest.customPresets!) {
        if (!preset || typeof preset !== 'object') {
          continue;
        }
        const presetRecord: CustomPresetRecord = {
          id: crypto.randomUUID(),
          name: deduplicateName(
            typeof preset.name === 'string' ? preset.name : 'Restored Preset',
            usedPresetNames,
          ),
          description: typeof preset.description === 'string' ? preset.description : '',
          params: sanitizeEditorParams(preset.params),
          createdAt:
            typeof preset.createdAt === 'number' && Number.isFinite(preset.createdAt)
              ? preset.createdAt
              : now,
        };
        await db.customPresets.put(presetRecord);
        presetsRestored++;
      }

      return { projectsRestored, presetsRestored };
    });
  } catch (err) {
    if (isQuotaExceededError(err)) {
      throw new StorageQuotaError(undefined, err);
    }
    throw err;
  }
}
