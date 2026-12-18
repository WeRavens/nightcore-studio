// @vitest-environment node
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorParams, VideoConfig, VisualizerConfig } from '../types/studio';
import { db } from './db';
import {
  MissingMediaBlobError,
  StorageQuotaError,
  deleteCustomPreset,
  deleteLibraryItem,
  deleteProject,
  getStorageUsage,
  listCustomPresets,
  listLibraryItems,
  listProjects,
  loadLibraryBlob,
  loadProjectWithBlobs,
  saveCustomPreset,
  saveLibraryItem,
  saveProject,
} from './studioStorage';

const defaultParams: EditorParams = {
  linked: true,
  speed: 1.25,
  pitchSemitones: 3.9,
  volume: 100,
  bassDb: 2,
  trebleDb: 1.5,
  reverbMix: 15,
  reverbDecay: 2.4,
  eqEnabled: true,
  eqBands: [1, 0, -1, 1.5, 2],
  activePresetId: 'classic-nightcore',
};

const defaultVisualizer: VisualizerConfig = {
  mode: 'spectrum',
  colorScheme: 'electric-blue',
  dimPercent: 30,
  blurPx: 4,
  beatZoom: true,
};

const defaultVideo: VideoConfig = {
  aspectRatio: '16:9',
  resolution: '1080p',
  fps: 60,
  title: 'Nightcore Mix',
  subtitle: '125% Speed',
  textPosition: 'bottom',
};

describe('studioStorage', () => {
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('saveProject stores metadata in projects and audio/artwork Blobs in mediaBlobs; listProjects returns metadata without blobs', async () => {
    const audioBlob = new Blob(['audio-payload'], { type: 'audio/mpeg' });
    const artworkBlob = new Blob(['artwork-payload'], { type: 'image/png' });

    const saved = await saveProject({
      name: 'Starlight Nightcore',
      sourceFileName: 'starlight.mp3',
      audioBlob,
      artworkBlob,
      duration: 185.4,
      originalBpm: 128,
      params: defaultParams,
      visualizerConfig: defaultVisualizer,
      videoConfig: defaultVideo,
    });

    expect(saved.id).toBeTruthy();
    expect(saved.audioBlobId).toBeTruthy();
    expect(saved.artworkBlobId).toBeTruthy();

    const projects = await listProjects();
    expect(projects).toHaveLength(1);
    expect(projects[0].id).toBe(saved.id);
    expect(projects[0].name).toBe('Starlight Nightcore');
    expect('audioBlob' in projects[0]).toBe(false);
    expect('artworkBlob' in projects[0]).toBe(false);

    const mediaRows = await db.mediaBlobs.toArray();
    expect(mediaRows).toHaveLength(2);

    const loaded = await loadProjectWithBlobs(saved.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.project.id).toBe(saved.id);
    expect(loaded?.audioBlob.size).toBe(audioBlob.size);
    expect(await loaded!.audioBlob.text()).toBe('audio-payload');
    expect(loaded?.artworkBlob).not.toBeNull();
    expect(await loaded!.artworkBlob!.text()).toBe('artwork-payload');
  });

  it('saveProject updates existing project metadata without re-supplying audioBlob and cleans up replaced artworkBlob', async () => {
    const created = await saveProject({
      id: 'proj-update',
      name: 'Initial Title',
      sourceFileName: 'song.mp3',
      audioBlob: new Blob(['audio-data'], { type: 'audio/mpeg' }),
      artworkBlob: new Blob(['art-v1'], { type: 'image/png' }),
      artworkBlobId: 'art-v1',
      duration: 180,
      originalBpm: 120,
      params: defaultParams,
      visualizerConfig: defaultVisualizer,
      videoConfig: defaultVideo,
      createdAt: 1000,
      updatedAt: 1000,
    });

    const updated = await saveProject({
      id: created.id,
      name: 'Updated Title',
      sourceFileName: created.sourceFileName,
      artworkBlob: null,
      duration: created.duration,
      originalBpm: created.originalBpm,
      params: { ...defaultParams, speed: 1.3 },
      visualizerConfig: defaultVisualizer,
      videoConfig: defaultVideo,
      updatedAt: 2000,
    });

    expect(updated.createdAt).toBe(1000);
    expect(updated.updatedAt).toBe(2000);
    expect(updated.audioBlobId).toBe(created.audioBlobId);
    expect(updated.artworkBlobId).toBeNull();
    expect(await db.mediaBlobs.get('art-v1')).toBeUndefined();

    const loaded = await loadProjectWithBlobs(created.id);
    expect(loaded?.project.name).toBe('Updated Title');
    expect(loaded?.artworkBlob).toBeNull();
    expect(await loaded!.audioBlob.text()).toBe('audio-data');
  });

  it('deleteProject removes project row and its unreferenced audioBlobId/artworkBlobId from mediaBlobs', async () => {
    const sharedAudio = new Blob(['shared-audio'], { type: 'audio/wav' });
    const uniqueArt = new Blob(['unique-art'], { type: 'image/png' });

    const projectA = await saveProject({
      id: 'proj-a',
      name: 'Project A',
      sourceFileName: 'a.wav',
      audioBlob: sharedAudio,
      audioBlobId: 'blob-shared-audio',
      artworkBlob: uniqueArt,
      artworkBlobId: 'blob-art-a',
      duration: 120,
      originalBpm: 130,
      params: defaultParams,
      visualizerConfig: defaultVisualizer,
      videoConfig: defaultVideo,
    });

    await saveProject({
      id: 'proj-b',
      name: 'Project B',
      sourceFileName: 'b.wav',
      audioBlobId: projectA.audioBlobId,
      duration: 120,
      originalBpm: 130,
      params: defaultParams,
      visualizerConfig: defaultVisualizer,
      videoConfig: defaultVideo,
    });

    // Deleting proj-a removes its unique artwork blob, but keeps shared audio blob referenced by proj-b
    await deleteProject('proj-a');

    expect(await db.projects.get('proj-a')).toBeUndefined();
    expect(await db.mediaBlobs.get('blob-art-a')).toBeUndefined();
    expect(await db.mediaBlobs.get('blob-shared-audio')).toBeDefined();

    // Deleting proj-b now removes the last reference to the shared audio blob
    await deleteProject('proj-b');

    expect(await db.projects.get('proj-b')).toBeUndefined();
    expect(await db.mediaBlobs.get('blob-shared-audio')).toBeUndefined();
  });

  it('loadProjectWithBlobs throws MissingMediaBlobError if referenced mediaBlob row was deleted and returns null for unknown project', async () => {
    expect(await loadProjectWithBlobs('missing-project-id')).toBeNull();

    const saved = await saveProject({
      name: 'Orphaned Audio Project',
      sourceFileName: 'orphan.mp3',
      audioBlob: new Blob(['audio'], { type: 'audio/mpeg' }),
      artworkBlob: new Blob(['art'], { type: 'image/png' }),
      duration: 90,
      originalBpm: null,
      params: defaultParams,
      visualizerConfig: defaultVisualizer,
      videoConfig: defaultVideo,
    });

    await db.mediaBlobs.delete(saved.audioBlobId);

    await expect(loadProjectWithBlobs(saved.id)).rejects.toBeInstanceOf(
      MissingMediaBlobError,
    );

    const savedArtMissing = await saveProject({
      name: 'Orphaned Artwork Project',
      sourceFileName: 'orphan2.mp3',
      audioBlob: new Blob(['audio2'], { type: 'audio/mpeg' }),
      artworkBlob: new Blob(['art2'], { type: 'image/png' }),
      duration: 90,
      originalBpm: null,
      params: defaultParams,
      visualizerConfig: defaultVisualizer,
      videoConfig: defaultVideo,
    });

    await db.mediaBlobs.delete(savedArtMissing.artworkBlobId!);

    await expect(loadProjectWithBlobs(savedArtMissing.id)).rejects.toBeInstanceOf(
      MissingMediaBlobError,
    );
  });

  it('saveProject and saveLibraryItem wrap DOMException QuotaExceededError (direct or Dexie-wrapped) into StorageQuotaError', async () => {
    const quotaError = new DOMException('Storage quota exceeded', 'QuotaExceededError');
    vi.spyOn(db.mediaBlobs, 'put').mockRejectedValueOnce(quotaError);

    await expect(
      saveProject({
        name: 'Quota Project',
        sourceFileName: 'big.wav',
        audioBlob: new Blob(['big-data'], { type: 'audio/wav' }),
        duration: 240,
        originalBpm: 140,
        params: defaultParams,
        visualizerConfig: defaultVisualizer,
        videoConfig: defaultVideo,
      }),
    ).rejects.toBeInstanceOf(StorageQuotaError);

    const wrappedError = Object.assign(new Error('Transaction aborted'), {
      name: 'AbortError',
      inner: quotaError,
    });
    vi.spyOn(db.mediaBlobs, 'put').mockRejectedValueOnce(wrappedError);

    await expect(
      saveLibraryItem({
        title: 'Quota Export',
        type: 'audio',
        format: 'mp3',
        blob: new Blob(['mp3-data'], { type: 'audio/mpeg' }),
        duration: 180,
        sampleRate: 44100,
        bitrate: 320,
      }),
    ).rejects.toBeInstanceOf(StorageQuotaError);
  });

  it('saveLibraryItem, listLibraryItems, loadLibraryBlob, deleteLibraryItem, and customPresets CRUD work cleanly', async () => {
    const exportBlob = new Blob(['encoded-mp3-bytes'], { type: 'audio/mpeg' });
    const item = await saveLibraryItem({
      projectId: 'proj-1',
      title: 'Starlight (Nightcore).mp3',
      type: 'audio',
      format: 'mp3',
      blob: exportBlob,
      duration: 150,
      sampleRate: 44100,
      bitrate: 320,
    });

    const items = await listLibraryItems();
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(item.id);
    expect(items[0].sizeBytes).toBe(exportBlob.size);

    const loadedBlob = await loadLibraryBlob(item.blobId);
    expect(await loadedBlob.text()).toBe('encoded-mp3-bytes');

    await deleteLibraryItem(item.id);
    expect(await listLibraryItems()).toHaveLength(0);
    await expect(loadLibraryBlob(item.blobId)).rejects.toBeInstanceOf(
      MissingMediaBlobError,
    );

    const preset = await saveCustomPreset({
      name: 'My Hypercore',
      description: 'Fast and bright',
      params: defaultParams,
    });

    const presets = await listCustomPresets();
    expect(presets).toHaveLength(1);
    expect(presets[0].id).toBe(preset.id);
    expect(presets[0].name).toBe('My Hypercore');

    await deleteCustomPreset(preset.id);
    expect(await listCustomPresets()).toHaveLength(0);
  });

  it('getStorageUsage reads navigator.storage.estimate when available and falls back to mediaBlobs sum', async () => {
    vi.stubGlobal('navigator', {
      storage: {
        estimate: vi.fn().mockResolvedValue({
          usage: 1024 * 1024,
          quota: 500 * 1024 * 1024,
        }),
      },
    });

    expect(await getStorageUsage()).toEqual({
      usedBytes: 1024 * 1024,
      quotaBytes: 500 * 1024 * 1024,
    });

    vi.stubGlobal('navigator', {});
    await saveLibraryItem({
      title: 'Fallback Size Check',
      type: 'audio',
      format: 'wav',
      blob: new Blob(['12345678'], { type: 'audio/wav' }),
      duration: 10,
    });

    expect(await getStorageUsage()).toEqual({
      usedBytes: 8,
      quotaBytes: 0,
    });
  });
});
