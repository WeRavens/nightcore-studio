// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as deviceMusicBridge from '../platform/deviceMusicBridge';
import { useAudioStore } from '../stores/audioStore';
import { useDeviceMusicStore } from '../stores/deviceMusicStore';
import { useEditorStore } from '../stores/editorStore';
import { useUiStore } from '../stores/uiStore';
import { DeviceMusicView } from './DeviceMusicView';

describe('DeviceMusicView', () => {
  const loadAudioFileSpy = vi.fn(async () => {});
  const playSpy = vi.fn(async () => {});

  beforeEach(() => {
    loadAudioFileSpy.mockClear();
    playSpy.mockClear();
    useEditorStore.getState().resetAll();
    useDeviceMusicStore.getState().reset();
    useDeviceMusicStore.setState({ platform: 'web', permissionStatus: 'not-needed' });
    useUiStore.setState({ activeRoute: 'device-music', toasts: [] });
    useAudioStore.setState({
      buffer: null,
      isPlaying: false,
      loadAudioFile: loadAudioFileSpy,
      play: playSpy,
    });
    vi.spyOn(deviceMusicBridge, 'getDeviceMusicPlatform').mockReturnValue('web');
    vi.spyOn(deviceMusicBridge, 'checkDeviceMusicPermission').mockResolvedValue('not-needed');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('connects a web music folder, filters tracks, plays on 1 tap, and switches quick presets', async () => {
    render(<DeviceMusicView />);

    expect(screen.getByRole('heading', { level: 1, name: /Device Music/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Connect Music Folder/i })).toBeInTheDocument();

    const fileA = new File([new Uint8Array([1, 2, 3])], 'Aimer - Brave Shine.mp3', {
      type: 'audio/mpeg',
      lastModified: 1_700_000_000_000,
    });
    const fileB = new File([new Uint8Array([4, 5, 6])], 'LiSA - Crossing Field.mp3', {
      type: 'audio/mpeg',
      lastModified: 1_700_000_010_000,
    });

    const input = screen.getByLabelText(/Connect music folder/i);
    fireEvent.change(input, { target: { files: [fileA, fileB] } });

    expect(await screen.findByText('Brave Shine')).toBeInTheDocument();
    expect(screen.getByText('Crossing Field')).toBeInTheDocument();

    // Search filters tracks
    fireEvent.change(screen.getByLabelText(/Search device music/i), {
      target: { value: 'aimer' },
    });
    expect(screen.getByText('Brave Shine')).toBeInTheDocument();
    expect(screen.queryByText('Crossing Field')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Search device music/i), { target: { value: '' } });

    // 1-tap play
    fireEvent.click(screen.getByRole('button', { name: /Play Brave Shine/i }));
    await waitFor(() => {
      expect(loadAudioFileSpy).toHaveBeenCalledTimes(1);
      expect(playSpy).toHaveBeenCalledTimes(1);
    });

    // Quick preset pill applies Classic Nightcore
    fireEvent.click(screen.getByRole('button', { name: /Classic Nightcore/i }));
    expect(useEditorStore.getState().params.speed).toBeCloseTo(1.25, 2);

    // Auto-Next toggle works
    const autoNext = screen.getByRole('button', { name: /Auto-Next/i });
    expect(autoNext).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(autoNext);
    expect(autoNext).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows Android audio permission prompt and scans once granted', async () => {
    vi.spyOn(deviceMusicBridge, 'getDeviceMusicPlatform').mockReturnValue('android');
    vi.spyOn(deviceMusicBridge, 'checkDeviceMusicPermission').mockResolvedValue('prompt');
    vi.spyOn(deviceMusicBridge, 'requestDeviceMusicPermission').mockResolvedValue('granted');
    vi.spyOn(deviceMusicBridge, 'scanDeviceMusic').mockResolvedValue({
      folderLabel: 'Device Music',
      tracks: [
        {
          id: 'android-1',
          title: 'Unravel',
          artist: 'TK',
          album: 'Tokyo Ghoul',
          fileName: 'unravel.mp3',
          durationSec: 238,
          sizeBytes: 5_000_000,
          mimeType: 'audio/mpeg',
          dateAdded: 500,
          source: 'android',
          contentUri: 'content://media/external/audio/media/1',
        },
      ],
    });

    act(() => {
      useDeviceMusicStore.setState({ platform: 'android', permissionStatus: 'prompt' });
    });

    render(<DeviceMusicView />);

    const grantBtn = await screen.findByRole('button', { name: /Grant Audio Access & Scan/i });
    fireEvent.click(grantBtn);

    expect(await screen.findByText('Unravel')).toBeInTheDocument();
    expect(screen.getByText(/TK · Tokyo Ghoul/i)).toBeInTheDocument();
  });
});
