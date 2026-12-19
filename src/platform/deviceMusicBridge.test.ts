import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_DEVICE_AUDIO_BYTES,
  isSupportedAudioFileName,
  loadDeviceTrackAsBlob,
  parseArtistAndTitleFromFileName,
  scanWebDirectoryFiles,
  type DeviceAudioTrack,
} from './deviceMusicBridge';

describe('deviceMusicBridge', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('parses Artist - Title filenames cleanly', () => {
    expect(parseArtistAndTitleFromFileName('Aimer - StarRingChild.mp3')).toEqual({
      artist: 'Aimer',
      title: 'StarRingChild',
    });
    expect(parseArtistAndTitleFromFileName('nightcore_intro.wav')).toEqual({
      artist: 'Unknown Artist',
      title: 'nightcore_intro',
    });
  });

  it('detects supported audio extensions and MIME types', () => {
    expect(isSupportedAudioFileName('song.mp3')).toBe(true);
    expect(isSupportedAudioFileName('lossless.FLAC')).toBe(true);
    expect(isSupportedAudioFileName('clip.bin', 'audio/ogg')).toBe(true);
    expect(isSupportedAudioFileName('cover.png', 'image/png')).toBe(false);
    expect(isSupportedAudioFileName('notes.txt', 'text/plain')).toBe(false);
  });

  it('filters non-audio and oversized files from Web directory FileLists', () => {
    const valid = new File([new Uint8Array([1, 2, 3])], 'Kenshi - Kick Back.mp3', {
      type: 'audio/mpeg',
      lastModified: 1_700_000_000_000,
    });
    Object.defineProperty(valid, 'webkitRelativePath', {
      value: 'Music/Anime/Kenshi - Kick Back.mp3',
    });
    const image = new File([new Uint8Array([1, 2])], 'cover.jpg', { type: 'image/jpeg' });
    const tooLarge = new File([new Uint8Array([1])], 'huge.wav', { type: 'audio/wav' });
    Object.defineProperty(tooLarge, 'size', { value: MAX_DEVICE_AUDIO_BYTES + 1 });

    const result = scanWebDirectoryFiles([valid, image, tooLarge]);
    expect(result.folderLabel).toBe('Music');
    expect(result.tracks).toHaveLength(1);
    expect(result.tracks[0]).toMatchObject({
      artist: 'Kenshi',
      title: 'Kick Back',
      album: 'Anime',
      fileName: 'Kenshi - Kick Back.mp3',
      source: 'web',
    });
  });

  it('loads a Web track blob directly and rejects missing file references', async () => {
    const file = new File([new Uint8Array([4, 5, 6])], 'demo.mp3', { type: 'audio/mpeg' });
    const webTrack: DeviceAudioTrack = {
      id: 'w1',
      title: 'demo',
      artist: 'Unknown Artist',
      album: 'Music',
      fileName: 'demo.mp3',
      durationSec: null,
      sizeBytes: 3,
      mimeType: 'audio/mpeg',
      dateAdded: 1,
      source: 'web',
      webFile: file,
    };

    const loaded = await loadDeviceTrackAsBlob(webTrack);
    expect(loaded.blob).toBe(file);
    expect(loaded.fileName).toBe('demo.mp3');

    await expect(
      loadDeviceTrackAsBlob({ ...webTrack, webFile: undefined }),
    ).rejects.toThrow(/reconnect/i);
  });
});
