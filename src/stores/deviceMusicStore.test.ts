import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as deviceMusicBridge from '../platform/deviceMusicBridge';
import type { DeviceAudioTrack } from '../platform/deviceMusicBridge';
import { useAudioStore } from './audioStore';
import {
  filterAndSortDeviceTracks,
  useDeviceMusicStore,
} from './deviceMusicStore';
import { useUiStore } from './uiStore';

function makeTrack(overrides: Partial<DeviceAudioTrack> & { id: string }): DeviceAudioTrack {
  return {
    title: 'Untitled',
    artist: 'Artist',
    album: 'Album',
    fileName: `${overrides.id}.mp3`,
    durationSec: 180,
    sizeBytes: 1024,
    mimeType: 'audio/mpeg',
    dateAdded: 100,
    source: 'web',
    webFile: new File([new Uint8Array([1, 2, 3])], `${overrides.id}.mp3`, {
      type: 'audio/mpeg',
    }),
    ...overrides,
  };
}

describe('deviceMusicStore', () => {
  const loadAudioFileSpy = vi.fn(async () => {});
  const playSpy = vi.fn(async () => {});

  beforeEach(() => {
    loadAudioFileSpy.mockClear();
    playSpy.mockClear();
    useDeviceMusicStore.getState().reset();
    useUiStore.setState({ activeRoute: 'device-music', projectId: 'old', projectName: 'Old' });
    useAudioStore.setState({
      loadAudioFile: loadAudioFileSpy,
      play: playSpy,
      isPlaying: false,
      isLooping: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('filters by query and sorts by recent, title, and duration', () => {
    const tracks = [
      makeTrack({ id: 'a', title: 'Zephyr', artist: 'Claris', dateAdded: 10, durationSec: 120 }),
      makeTrack({ id: 'b', title: 'Aurora', artist: 'Sawano', dateAdded: 30, durationSec: 240 }),
      makeTrack({ id: 'c', title: 'Eclipse', artist: 'Aimer', dateAdded: 20, durationSec: 180 }),
    ];

    expect(filterAndSortDeviceTracks(tracks, '', 'recent').map((t) => t.id)).toEqual([
      'b',
      'c',
      'a',
    ]);
    expect(filterAndSortDeviceTracks(tracks, '', 'title').map((t) => t.id)).toEqual([
      'b',
      'c',
      'a',
    ]);
    expect(filterAndSortDeviceTracks(tracks, '', 'duration').map((t) => t.id)).toEqual([
      'b',
      'c',
      'a',
    ]);
    expect(filterAndSortDeviceTracks(tracks, 'aimer', 'recent').map((t) => t.id)).toEqual(['c']);
  });

  it('plays a track immediately, updates project header, and ignores stale rapid clicks', async () => {
    const trackA = makeTrack({ id: 't1', title: 'First Song' });
    const trackB = makeTrack({ id: 't2', title: 'Second Song' });
    useDeviceMusicStore.setState({ tracks: [trackA, trackB] });

    let resolveFirst!: (val: { blob: Blob; fileName: string }) => void;
    const firstPromise = new Promise<{ blob: Blob; fileName: string }>((res) => {
      resolveFirst = res;
    });
    const loadSpy = vi
      .spyOn(deviceMusicBridge, 'loadDeviceTrackAsBlob')
      .mockImplementationOnce(() => firstPromise)
      .mockResolvedValueOnce({ blob: trackB.webFile!, fileName: trackB.fileName });

    const p1 = useDeviceMusicStore.getState().playTrack('t1');
    const p2 = useDeviceMusicStore.getState().playTrack('t2');

    expect(await p2).toBe(true);
    resolveFirst({ blob: trackA.webFile!, fileName: trackA.fileName });
    expect(await p1).toBe(false);

    expect(loadSpy).toHaveBeenCalledTimes(2);
    expect(useDeviceMusicStore.getState().activeTrackId).toBe('t2');
    expect(useUiStore.getState().projectName).toBe('Second Song');
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it('wraps cleanly for playNextTrack and playPrevTrack', async () => {
    const tracks = [
      makeTrack({ id: 't1', title: 'One', dateAdded: 30 }),
      makeTrack({ id: 't2', title: 'Two', dateAdded: 20 }),
      makeTrack({ id: 't3', title: 'Three', dateAdded: 10 }),
    ];
    useDeviceMusicStore.setState({ tracks, activeTrackId: 't3', sortBy: 'recent' });

    await useDeviceMusicStore.getState().playNextTrack();
    expect(useDeviceMusicStore.getState().activeTrackId).toBe('t1');

    await useDeviceMusicStore.getState().playPrevTrack();
    expect(useDeviceMusicStore.getState().activeTrackId).toBe('t3');
  });
});
