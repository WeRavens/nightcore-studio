import Dexie, { type Table } from 'dexie';
import type {
  CustomPresetRecord,
  LibraryItemRecord,
  MediaBlobRecord,
  ProjectRecord,
} from '../types/studio';

/**
 * Local IndexedDB schema for Nightcore Studio, separating lightweight
 * metadata tables from binary Blob payloads in `mediaBlobs`.
 */
export class NightcoreStudioDB extends Dexie {
  projects!: Table<ProjectRecord, string>;
  libraryItems!: Table<LibraryItemRecord, string>;
  customPresets!: Table<CustomPresetRecord, string>;
  mediaBlobs!: Table<MediaBlobRecord, string>;

  constructor(name = 'nightcore-studio') {
    super(name);
    this.version(1).stores({
      projects: '&id, updatedAt, createdAt, audioBlobId, artworkBlobId',
      libraryItems: '&id, createdAt, projectId, type, blobId',
      customPresets: '&id, createdAt, name',
      mediaBlobs: '&id, createdAt',
    });
  }
}

export const db = new NightcoreStudioDB();
