import { afterEach, describe, expect, it, vi } from 'vitest';
import * as offlineRenderer from '../audio/offlineRenderer';
import { DEFAULT_EDITOR_PARAMS } from '../audio/presets';
import * as fileSaveAdapter from '../storage/fileSaveAdapter';
import { StorageQuotaError } from '../storage/studioStorage';
import { useLibraryStore } from '../stores/libraryStore';
import { exportAudioProject } from './audioExporter';

function createMockAudioBuffer(sampleRate = 44100, length = 4410): AudioBuffer {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    left[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
    right[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
  }

  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: 2,
    getChannelData: (ch: number) => (ch === 0 ? left : right),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

describe('exportAudioProject', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders WAV audio, saves to My Library, and triggers downloadBlob by default', async () => {
    const rendered = createMockAudioBuffer(48000, 2400);
    const renderSpy = vi
      .spyOn(offlineRenderer, 'renderTransformedAudio')
      .mockResolvedValue(rendered);
    const downloadSpy = vi
      .spyOn(fileSaveAdapter, 'downloadBlob')
      .mockImplementation(() => {});
    const saveLibSpy = vi.fn().mockResolvedValue({ id: 'lib-1' });
    vi.spyOn(useLibraryStore, 'getState').mockReturnValue({
      ...useLibraryStore.getState(),
      saveLibraryItem: saveLibSpy,
    });

    const source = createMockAudioBuffer(44100, 3000);
    const result = await exportAudioProject({
      buffer: source,
      params: { ...DEFAULT_EDITOR_PARAMS, activePresetId: null },
      format: 'wav',
      sampleRate: 48000,
      fileName: 'My Track [Nightcore]',
      projectId: 'proj-1',
    });

    expect(renderSpy).toHaveBeenCalledWith(source, expect.any(Object), 48000);
    expect(result.blob.type).toBe('audio/wav');
    expect(result.sizeBytes).toBe(44 + 2400 * 4);
    expect(result.savedToLibrary).toBe(true);
    expect(result.saveOutcome).toBe('download');
    expect(downloadSpy).toHaveBeenCalledWith(
      result.blob,
      'My Track [Nightcore].wav',
      'audio/wav',
    );
    expect(saveLibSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'proj-1',
        title: 'My Track [Nightcore]',
        type: 'audio',
        format: 'wav',
        sampleRate: 48000,
        bitrate: undefined,
      }),
    );
  });

  it('supports pre-picked fileHandle in picker mode, skips library when false, and still persists to My Library even if picker cancels', async () => {
    const rendered = createMockAudioBuffer(44100, 4410);
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);
    const saveLibSpy = vi.fn().mockResolvedValue({ id: 'lib-2' });
    vi.spyOn(useLibraryStore, 'getState').mockReturnValue({
      ...useLibraryStore.getState(),
      saveLibraryItem: saveLibSpy,
    });

    const fakeHandle = {
      createWritable: vi.fn(),
    } as unknown as fileSaveAdapter.FileSystemFileHandleLike;
    const writeHandleSpy = vi
      .spyOn(fileSaveAdapter, 'writeBlobToFileHandle')
      .mockResolvedValue(undefined);

    const mp3Res = await exportAudioProject({
      buffer: rendered,
      params: { ...DEFAULT_EDITOR_PARAMS, activePresetId: null },
      format: 'mp3',
      sampleRate: 44100,
      bitrateKbps: 320,
      fileName: 'Song [Nightcore].mp3',
      saveMode: 'picker',
      fileHandle: fakeHandle,
      saveToLibrary: false,
    });
    expect(mp3Res.blob.type).toBe('audio/mpeg');
    expect(mp3Res.saveOutcome).toBe('picker');
    expect(mp3Res.savedToLibrary).toBe(false);
    expect(writeHandleSpy).toHaveBeenCalledWith(fakeHandle, mp3Res.blob);
    expect(saveLibSpy).not.toHaveBeenCalled();

    vi.spyOn(fileSaveAdapter, 'saveBlobToDisk').mockResolvedValue('cancelled');
    const cancelledRes = await exportAudioProject({
      buffer: rendered,
      params: { ...DEFAULT_EDITOR_PARAMS, activePresetId: null },
      format: 'wav',
      sampleRate: 44100,
      fileName: 'Song [Nightcore].wav',
      saveMode: 'picker',
      saveToLibrary: true,
    });
    expect(cancelledRes.saveOutcome).toBe('cancelled');
    expect(cancelledRes.savedToLibrary).toBe(true);
    expect(saveLibSpy).toHaveBeenCalledTimes(1);
  });

  it('handles StorageQuotaError gracefully and still triggers disk download', async () => {
    const rendered = createMockAudioBuffer(44100, 1000);
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);
    const downloadSpy = vi
      .spyOn(fileSaveAdapter, 'downloadBlob')
      .mockImplementation(() => {});
    vi.spyOn(useLibraryStore, 'getState').mockReturnValue({
      ...useLibraryStore.getState(),
      saveLibraryItem: vi.fn().mockRejectedValue(new StorageQuotaError('Quota exceeded')),
    });

    const result = await exportAudioProject({
      buffer: rendered,
      params: { ...DEFAULT_EDITOR_PARAMS, activePresetId: null },
      format: 'wav',
      sampleRate: 44100,
      fileName: 'QuotaTest.wav',
      saveToLibrary: true,
    });

    expect(result.savedToLibrary).toBe(false);
    expect(result.libraryWarning).toContain('Quota exceeded');
    expect(result.saveOutcome).toBe('download');
    expect(downloadSpy).toHaveBeenCalledWith(result.blob, 'QuotaTest.wav', 'audio/wav');
    expect(result.sizeBytes).toBe(44 + 1000 * 4);
  });
});
