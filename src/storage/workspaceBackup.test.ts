// @vitest-environment node
import 'fake-indexeddb/auto';
import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_EDITOR_PARAMS } from '../audio/presets';
import { db } from './db';
import { saveCustomPreset, saveProject } from './studioStorage';
import {
  buildWorkspaceBackupFileName,
  exportWorkspaceBackupBlob,
  importWorkspaceBackupBlob,
  MAX_BACKUP_ZIP_BYTES,
  WORKSPACE_BACKUP_SCHEMA_VERSION,
} from './workspaceBackup';

async function clearDb() {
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
}

describe('workspaceBackup', () => {
  beforeEach(async () => {
    await clearDb();
  });

  it('builds a dated backup filename', () => {
    const fileName = buildWorkspaceBackupFileName(new Date('2026-12-19T12:00:00Z'));
    expect(fileName).toMatch(/^Nightcore Studio Backup \d{4}-\d{2}-\d{2}\.zip$/);
  });

  it('round-trips projects (audio + artwork blobs) and custom presets across a clean DB', async () => {
    const audioBytes = new Uint8Array([10, 20, 30, 40, 50]);
    const artBytes = new Uint8Array([255, 216, 255, 224]);
    await saveProject({
      name: 'Skyline',
      sourceFileName: 'skyline.mp3',
      audioBlob: new Blob([audioBytes], { type: 'audio/mpeg' }),
      artworkBlob: new Blob([artBytes], { type: 'image/jpeg' }),
      duration: 180,
      originalBpm: 128,
      params: { ...DEFAULT_EDITOR_PARAMS, speed: 1.25, pitchSemitones: 3.86 },
      visualizerConfig: {
        mode: 'circular',
        colorScheme: 'electric-blue',
        dimPercent: 40,
        blurPx: 6,
        beatZoom: true,
      },
      videoConfig: {
        aspectRatio: '16:9',
        resolution: '1080p',
        fps: 30,
        title: 'Skyline Nightcore',
        subtitle: 'WeRavens',
        textPosition: 'bottom',
      },
    });
    await saveCustomPreset({
      name: 'Crispy Vocal',
      description: 'Boosted air band',
      params: { ...DEFAULT_EDITOR_PARAMS, speed: 1.3, trebleDb: 4 },
    });

    const zipBlob = await exportWorkspaceBackupBlob();
    expect(zipBlob.type).toBe('application/zip');

    await clearDb();
    const restoreResult = await importWorkspaceBackupBlob(zipBlob);
    expect(restoreResult).toEqual({ projectsRestored: 1, presetsRestored: 1 });

    const projects = await db.projects.toArray();
    const presets = await db.customPresets.toArray();
    expect(projects).toHaveLength(1);
    expect(projects[0].name).toBe('Skyline');
    expect(projects[0].params.speed).toBe(1.25);

    const restoredAudio = await db.mediaBlobs.get(projects[0].audioBlobId);
    const restoredArt = await db.mediaBlobs.get(projects[0].artworkBlobId!);
    expect(restoredAudio).toBeDefined();
    expect(restoredArt).toBeDefined();
    expect(new Uint8Array(await restoredAudio!.blob.arrayBuffer())).toEqual(audioBytes);
    expect(new Uint8Array(await restoredArt!.blob.arrayBuffer())).toEqual(artBytes);

    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe('Crispy Vocal');
    expect(presets[0].params.trebleDb).toBe(4);
  });

  it('merges non-destructively onto an existing workspace with fresh IDs and deduplicated names', async () => {
    const existing = await saveProject({
      name: 'Skyline',
      sourceFileName: 'orig.wav',
      audioBlob: new Blob([new Uint8Array([1, 2])], { type: 'audio/wav' }),
      duration: 100,
      originalBpm: 120,
      params: { ...DEFAULT_EDITOR_PARAMS },
      visualizerConfig: {
        mode: 'spectrum',
        colorScheme: 'electric-blue',
        dimPercent: 35,
        blurPx: 4,
        beatZoom: true,
      },
      videoConfig: {
        aspectRatio: '16:9',
        resolution: '1080p',
        fps: 30,
        title: '',
        subtitle: '',
        textPosition: 'bottom',
      },
    });
    const existingPreset = await saveCustomPreset({
      name: 'My Preset',
      description: 'Original',
      params: { ...DEFAULT_EDITOR_PARAMS, bassDb: 2 },
    });

    const zipBlob = await exportWorkspaceBackupBlob();
    const result = await importWorkspaceBackupBlob(zipBlob);
    expect(result).toEqual({ projectsRestored: 1, presetsRestored: 1 });

    const projects = await db.projects.toArray();
    expect(projects).toHaveLength(2);
    expect(projects.some((p) => p.id === existing.id && p.name === 'Skyline')).toBe(true);
    expect(projects.some((p) => p.id !== existing.id && p.name === 'Skyline (Restored)')).toBe(true);

    const presets = await db.customPresets.toArray();
    expect(presets).toHaveLength(2);
    expect(presets.some((p) => p.id === existingPreset.id && p.name === 'My Preset')).toBe(true);
    expect(presets.some((p) => p.id !== existingPreset.id && p.name === 'My Preset (Restored)')).toBe(true);
  });

  it('rejects empty workspace export, corrupt ZIP, unsupported schema, missing blob, path traversal, and oversized file', async () => {
    await expect(exportWorkspaceBackupBlob()).rejects.toThrow(/no projects or custom presets/i);
    await expect(importWorkspaceBackupBlob(new Blob([new Uint8Array([1, 2, 3])]))).rejects.toThrow(
      /invalid or corrupted/i,
    );

    const badSchema = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({ schemaVersion: 99, projects: [], customPresets: [] }),
      ),
    });
    await expect(importWorkspaceBackupBlob(new Blob([new Uint8Array(badSchema)]))).rejects.toThrow(
      /unsupported backup schema/i,
    );

    const traversal = zipSync({
      '../evil.txt': strToU8('bad'),
      'manifest.json': strToU8(
        JSON.stringify({ schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION, projects: [], customPresets: [] }),
      ),
    });
    await expect(importWorkspaceBackupBlob(new Blob([new Uint8Array(traversal)]))).rejects.toThrow(
      /unsafe file path/i,
    );

    const missingAudio = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION,
          projects: [{ id: 'p1', name: 'Broken', audioBlobId: 'missing-id' }],
          customPresets: [],
        }),
      ),
    });
    await expect(importWorkspaceBackupBlob(new Blob([new Uint8Array(missingAudio)]))).rejects.toThrow(
      /missing audio data/i,
    );

    const fakeOversized = { size: MAX_BACKUP_ZIP_BYTES + 1 } as Blob;
    await expect(importWorkspaceBackupBlob(fakeOversized)).rejects.toThrow(/safety limit/i);

    const drivePath = zipSync({
      'C:/evil.txt': strToU8('bad'),
      'manifest.json': strToU8(
        JSON.stringify({ schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION, projects: [], customPresets: [] }),
      ),
    });
    await expect(importWorkspaceBackupBlob(new Blob([new Uint8Array(drivePath)]))).rejects.toThrow(
      /unsafe file path/i,
    );

    const emptyAudio = zipSync({
      'blobs/empty-id': new Uint8Array(0),
      'manifest.json': strToU8(
        JSON.stringify({
          schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION,
          projects: [{ id: 'p1', name: 'EmptyAudio', audioBlobId: 'empty-id' }],
          customPresets: [],
        }),
      ),
    });
    await expect(importWorkspaceBackupBlob(new Blob([new Uint8Array(emptyAudio)]))).rejects.toThrow(
      /missing audio data/i,
    );

    const htmlMimeZip = zipSync({
      'blobs/a1': new Uint8Array([1, 2, 3]),
      'manifest.json': strToU8(
        JSON.stringify({
          schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION,
          projects: [
            {
              id: 'p1',
              name: 'SafeMime',
              audioBlobId: 'a1',
              params: { speed: null },
            },
          ],
          customPresets: [],
          blobMimeTypes: { a1: 'text/html' },
        }),
      ),
    });
    await importWorkspaceBackupBlob(new Blob([new Uint8Array(htmlMimeZip)]));
    const restoredProjects = await db.projects.toArray();
    expect(restoredProjects).toHaveLength(1);
    expect(restoredProjects[0].params.speed).toBe(DEFAULT_EDITOR_PARAMS.speed);
    const restoredBlob = await db.mediaBlobs.get(restoredProjects[0].audioBlobId);
    expect(restoredBlob?.mimeType).toBe('application/octet-stream');
  });
});
