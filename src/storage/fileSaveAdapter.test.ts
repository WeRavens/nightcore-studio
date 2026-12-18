// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  downloadBlob,
  isSaveFilePickerSupported,
  pickSaveFileHandle,
  saveBlobToDisk,
  writeBlobToFileHandle,
} from './fileSaveAdapter';

describe('fileSaveAdapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });

  it('uses showSaveFilePicker when available and returns picker', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const abort = vi.fn().mockResolvedValue(undefined);
    const picker = vi.fn().mockResolvedValue({
      createWritable: vi.fn().mockResolvedValue({ write, close, abort }),
    });
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: picker,
    });

    const blob = new Blob(['mp3-content'], { type: 'audio/mpeg' });
    const result = await saveBlobToDisk(blob, 'track.mp3', 'audio/mpeg');

    expect(result).toBe('picker');
    expect(picker).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(blob);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('returns cancelled when showSaveFilePicker throws AbortError', async () => {
    const abortErr = new DOMException('User cancelled', 'AbortError');
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: vi.fn().mockRejectedValue(abortErr),
    });

    const blob = new Blob(['mp3-content'], { type: 'audio/mpeg' });
    const result = await saveBlobToDisk(blob, 'track.mp3', 'audio/mpeg');

    expect(result).toBe('cancelled');
  });

  it('falls back to anchor download when showSaveFilePicker is unavailable', async () => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');

    const createObjectURL = vi.fn().mockReturnValue('blob:mock-url');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    const blob = new Blob(['wav-content'], { type: 'audio/wav' });
    const result = await saveBlobToDisk(blob, 'track.wav', 'audio/wav');

    expect(result).toBe('download');
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to anchor download when showSaveFilePicker throws SecurityError', async () => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: vi.fn().mockRejectedValue(new DOMException('Cross-origin blocked', 'SecurityError')),
    });

    const createObjectURL = vi.fn().mockReturnValue('blob:fallback-url');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const blob = new Blob(['mp4-content'], { type: 'video/mp4' });
    const result = await saveBlobToDisk(blob, 'video.mp4', 'video/mp4');

    expect(result).toBe('download');
    expect(createObjectURL).toHaveBeenCalledWith(blob);
  });

  it('strips codec parameters from mimeType when building showSaveFilePicker types', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const abort = vi.fn().mockResolvedValue(undefined);
    const picker = vi.fn().mockResolvedValue({
      createWritable: vi.fn().mockResolvedValue({ write, close, abort }),
    });
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: picker,
    });

    const blob = new Blob(['webm-content'], { type: 'video/webm;codecs=vp9,opus' });
    const result = await saveBlobToDisk(blob, 'video.webm', 'video/webm;codecs=vp9,opus');

    expect(result).toBe('picker');
    expect(picker).toHaveBeenCalledWith({
      suggestedName: 'video.webm',
      types: [
        {
          description: 'Media file',
          accept: { 'video/webm': ['.webm'] },
        },
      ],
    });
  });

  it('omits picker types when mimeType is not a valid type/subtype essence', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const abort = vi.fn().mockResolvedValue(undefined);
    const picker = vi.fn().mockResolvedValue({
      createWritable: vi.fn().mockResolvedValue({ write, close, abort }),
    });
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: picker,
    });

    const blob = new Blob(['raw-content']);
    const result = await saveBlobToDisk(blob, 'output.bin', 'invalid-mime');

    expect(result).toBe('picker');
    expect(picker).toHaveBeenCalledWith({
      suggestedName: 'output.bin',
    });
  });

  it('downloadBlob and saveMode="download" trigger anchor download directly without invoking showSaveFilePicker', async () => {
    const picker = vi.fn();
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: picker,
    });

    const createObjectURL = vi.fn().mockReturnValue('blob:direct-url');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    const blob = new Blob(['direct-mp3'], { type: 'audio/mpeg' });
    downloadBlob(blob, 'direct.mp3');
    expect(picker).not.toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    const diskRes = await saveBlobToDisk(blob, 'direct2.mp3', 'audio/mpeg', {
      saveMode: 'download',
    });
    expect(diskRes).toBe('download');
    expect(picker).not.toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalledTimes(2);
  });

  it('supports pickSaveFileHandle and writeBlobToFileHandle cleanly', async () => {
    expect(isSaveFilePickerSupported()).toBe(false);

    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const abort = vi.fn().mockResolvedValue(undefined);
    const fakeHandle = {
      createWritable: vi.fn().mockResolvedValue({ write, close, abort }),
    };

    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: vi.fn().mockResolvedValue(fakeHandle),
    });
    expect(isSaveFilePickerSupported()).toBe(true);

    const handle = await pickSaveFileHandle('mix.wav', 'audio/wav');
    expect(handle).toBe(fakeHandle);

    const blob = new Blob(['wav-bytes'], { type: 'audio/wav' });
    await writeBlobToFileHandle(handle!, blob);
    expect(write).toHaveBeenCalledWith(blob);
    expect(close).toHaveBeenCalledTimes(1);

    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError')),
    });
    expect(await pickSaveFileHandle('mix.wav', 'audio/wav')).toBeNull();
  });
});
