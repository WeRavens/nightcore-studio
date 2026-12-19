// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_EDITOR_PARAMS } from '../audio/presets';
import { db } from '../storage/db';
import { WORKSPACE_BACKUP_SCHEMA_VERSION } from '../storage/workspaceBackup';
import { useLibraryStore } from '../stores/libraryStore';
import { useUiStore } from '../stores/uiStore';
import { ProjectsView } from './ProjectsView';

describe('ProjectsView Backup & Restore', () => {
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
    useLibraryStore.setState({
      projects: [],
      libraryItems: [],
      customPresets: [],
      storageUsage: { usedBytes: 0, quotaBytes: 0 },
      isLoading: false,
    });
    useUiStore.setState({ toasts: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders Backup and Restore buttons even when empty and restores from file input', async () => {
    render(<ProjectsView />);

    const backupBtn = screen.getByRole('button', { name: /backup \(\.zip\)/i });
    const restoreBtn = screen.getByRole('button', { name: /restore \(\.zip\)/i });
    expect(backupBtn).toBeDisabled();
    expect(restoreBtn).not.toBeDisabled();

    const validZip = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          schemaVersion: WORKSPACE_BACKUP_SCHEMA_VERSION,
          appVersion: '1.1.0',
          exportedAt: Date.now(),
          projects: [],
          customPresets: [
            {
              id: 'preset-1',
              name: 'Restored Vibe',
              description: '',
              params: { ...DEFAULT_EDITOR_PARAMS, speed: 1.2 },
              createdAt: Date.now(),
            },
          ],
          blobMimeTypes: {},
        }),
      ),
    });
    const file = new File([new Uint8Array(validZip)], 'backup.zip', { type: 'application/zip' });
    const input = screen.getByLabelText(/restore workspace backup/i);
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(useLibraryStore.getState().customPresets).toHaveLength(1);
    });
    expect(
      useUiStore
        .getState()
        .toasts.some((t) => t.message.includes('Restored 0 project(s) and 1 custom preset(s).')),
    ).toBe(true);
  });
});
