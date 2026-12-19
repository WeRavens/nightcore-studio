// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPresetShareUrl } from '../audio/presetShare';
import { BUILTIN_PRESETS } from '../audio/presets';
import { useUiStore } from '../stores/uiStore';

const mocks = vi.hoisted(() => ({
  tauriSave: vi.fn(),
  tauriWriteFile: vi.fn(),
  tauriOpenUrl: vi.fn(),
  capWriteFile: vi.fn(),
  capAppendFile: vi.fn(),
  capDeleteFile: vi.fn(),
  capGetUri: vi.fn(),
  capShare: vi.fn(),
  statusBarSetStyle: vi.fn(),
  statusBarSetBackgroundColor: vi.fn(),
  appAddListener: vi.fn(),
  appExitApp: vi.fn(),
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: mocks.tauriSave,
}));

vi.mock('@tauri-apps/plugin-fs', () => ({
  writeFile: mocks.tauriWriteFile,
}));

vi.mock('@tauri-apps/plugin-opener', () => ({
  openUrl: mocks.tauriOpenUrl,
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: {
    writeFile: mocks.capWriteFile,
    appendFile: mocks.capAppendFile,
    deleteFile: mocks.capDeleteFile,
    getUri: mocks.capGetUri,
  },
}));

vi.mock('@capacitor/share', () => ({
  Share: {
    share: mocks.capShare,
  },
}));

vi.mock('@capacitor/status-bar', () => ({
  Style: { Dark: 'DARK', Light: 'LIGHT', Default: 'DEFAULT' },
  StatusBar: {
    setStyle: mocks.statusBarSetStyle,
    setBackgroundColor: mocks.statusBarSetBackgroundColor,
  },
}));

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: mocks.appAddListener,
    exitApp: mocks.appExitApp,
  },
}));

import {
  isCapacitorNative,
  isTauriRuntime,
  openExternalUrl,
  sanitizeNativeFileName,
  saveWithCapacitor,
  saveWithTauri,
  uint8ArrayToBase64,
} from './nativeBridge';
import { initMobileLifecycle } from './mobileLifecycle';
import {
  isSaveFilePickerSupported,
  saveBlobToDisk,
  saveExportedBlob,
} from '../storage/fileSaveAdapter';

async function waitForAssertion(fn: () => void): Promise<void> {
  await vi.waitFor(fn);
}

describe('nativeBridge & mobileLifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    Reflect.deleteProperty(window, 'Capacitor');
    useUiStore.setState({
      activeRoute: 'dashboard',
      isExportModalOpen: false,
      isShortcutsModalOpen: false,
      isTheaterMode: false,
      isMobileMenuOpen: false,
      exportOverride: null,
      toasts: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    Reflect.deleteProperty(window, 'Capacitor');
  });

  it('detects Tauri and Capacitor native runtimes accurately', () => {
    expect(isTauriRuntime()).toBe(false);
    expect(isCapacitorNative()).toBe(false);

    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    expect(isTauriRuntime()).toBe(true);
    expect(isCapacitorNative()).toBe(false);

    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      value: { isNativePlatform: () => false },
    });
    expect(isCapacitorNative()).toBe(false);

    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      value: { isNativePlatform: () => true },
    });
    expect(isCapacitorNative()).toBe(true);
  });

  it('sanitizes native filenames safely and falls back to nightcore-export', () => {
    expect(sanitizeNativeFileName('../../evil/track:name?.mp3')).toBe('eviltrackname.mp3');
    expect(sanitizeNativeFileName('...hidden.wav')).toBe('hidden.wav');
    expect(sanitizeNativeFileName('///...   ')).toBe('nightcore-export');
    expect(sanitizeNativeFileName('My Track [Nightcore].flac')).toBe('My Track [Nightcore].flac');
  });

  it('encodes empty, small, and multi-chunk (>40 KB) Uint8Arrays to exact Base64', () => {
    expect(uint8ArrayToBase64(new Uint8Array(0))).toBe('');

    const small = new TextEncoder().encode('Nightcore Studio!');
    expect(uint8ArrayToBase64(small)).toBe(Buffer.from(small).toString('base64'));

    const large = new Uint8Array(45_003);
    for (let i = 0; i < large.length; i++) {
      large[i] = (i * 73 + 19) & 0xff;
    }
    expect(uint8ArrayToBase64(large)).toBe(Buffer.from(large).toString('base64'));
  });

  it('saves via Capacitor in 768 KB chunks, fetches URI, shares, and handles cancel', async () => {
    const size = 786_432 + 1_234;
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      bytes[i] = (i * 31 + 7) & 0xff;
    }
    const blob = new Blob([bytes], { type: 'audio/mpeg' });

    mocks.capWriteFile.mockResolvedValue({ uri: 'file:///cache/export-track.mp3' });
    mocks.capAppendFile.mockResolvedValue(undefined);
    mocks.capDeleteFile.mockResolvedValue(undefined);
    mocks.capGetUri.mockResolvedValue({ uri: 'file:///cache/export-track.mp3' });
    mocks.capShare.mockResolvedValue({ activityType: 'com.android.save' });

    const outcome = await saveWithCapacitor(blob, '../My Track [Nightcore].mp3', 'audio/mpeg');
    expect(outcome).toBe('download');

    expect(mocks.capWriteFile).toHaveBeenCalledTimes(1);
    expect(mocks.capAppendFile).toHaveBeenCalledTimes(1);
    const firstArg = mocks.capWriteFile.mock.calls[0][0];
    const secondArg = mocks.capAppendFile.mock.calls[0][0];
    expect(firstArg.directory).toBe('CACHE');
    expect(firstArg.path).toMatch(/^export-my-track-nightcore-\d+-\d+\.mp3$/);
    expect(firstArg.path).not.toMatch(/[\s[\]]/);
    expect(secondArg.directory).toBe('CACHE');
    expect(secondArg.path).toBe(firstArg.path);

    const reconstructed = Buffer.concat([
      Buffer.from(firstArg.data, 'base64'),
      Buffer.from(secondArg.data, 'base64'),
    ]);
    expect(Buffer.compare(reconstructed, Buffer.from(bytes))).toBe(0);

    expect(mocks.capGetUri).toHaveBeenCalledWith({
      path: firstArg.path,
      directory: 'CACHE',
    });
    expect(mocks.capShare).toHaveBeenCalledWith({
      title: '../My Track [Nightcore].mp3',
      url: 'file:///cache/export-track.mp3',
      dialogTitle: 'Save or Share Export',
    });

    // Cancellation from native share sheet resolves cleanly as 'cancelled' with unique cache name
    mocks.capShare.mockRejectedValueOnce(new Error('Share canceled by user'));
    const cancelledOutcome = await saveWithCapacitor(
      new Blob([new Uint8Array(0)]),
      'My Track [Nightcore].mp3',
      'audio/mpeg',
    );
    expect(cancelledOutcome).toBe('cancelled');
    const secondWriteArg = mocks.capWriteFile.mock.calls[1][0];
    expect(secondWriteArg.directory).toBe('CACHE');
    expect(secondWriteArg.data).toBe('');
    expect(secondWriteArg.path).toMatch(/^export-my-track-nightcore-\d+-\d+\.mp3$/);
    expect(secondWriteArg.path).not.toBe(firstArg.path);
  });

  it('deletes partial Capacitor cache file when chunked append fails', async () => {
    const size = 786_432 + 256;
    const blob = new Blob([new Uint8Array(size)], { type: 'audio/wav' });

    mocks.capWriteFile.mockResolvedValueOnce({ uri: 'file:///cache/partial.wav' });
    mocks.capAppendFile.mockRejectedValueOnce(new Error('Disk full'));
    mocks.capDeleteFile.mockRejectedValueOnce(new Error('Cleanup failed'));

    await expect(saveWithCapacitor(blob, 'Long Mix [Nightcore].wav', 'audio/wav')).rejects.toThrow(
      'Disk full',
    );

    const writtenPath = mocks.capWriteFile.mock.calls[0][0].path;
    expect(writtenPath).toMatch(/^export-long-mix-nightcore-\d+-\d+\.wav$/);
    expect(mocks.capDeleteFile).toHaveBeenCalledWith({
      path: writtenPath,
      directory: 'CACHE',
    });
    expect(mocks.capShare).not.toHaveBeenCalled();
  });

  it('opens external URLs via Tauri opener only when inside Tauri runtime', async () => {
    expect(await openExternalUrl('https://nightcore.weravens.com/privacy.html')).toBe(false);
    expect(mocks.tauriOpenUrl).not.toHaveBeenCalled();

    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    mocks.tauriOpenUrl.mockResolvedValueOnce(undefined);

    expect(await openExternalUrl('https://nightcore.weravens.com/privacy.html')).toBe(true);
    expect(mocks.tauriOpenUrl).toHaveBeenCalledWith('https://nightcore.weravens.com/privacy.html');
  });

  it('saves via Tauri dialog + fs and returns cancelled when user closes dialog', async () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const blob = new Blob([payload], { type: 'audio/wav' });

    mocks.tauriSave.mockResolvedValueOnce('C:\\Exports\\mix.wav');
    mocks.tauriWriteFile.mockResolvedValueOnce(undefined);

    const outcome = await saveWithTauri(blob, 'mix.wav', 'audio/wav');
    expect(outcome).toBe('picker');
    expect(mocks.tauriSave).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: 'mix.wav' }),
    );
    expect(mocks.tauriWriteFile).toHaveBeenCalledTimes(1);
    expect(mocks.tauriWriteFile.mock.calls[0][0]).toBe('C:\\Exports\\mix.wav');
    expect(Array.from(mocks.tauriWriteFile.mock.calls[0][1])).toEqual([1, 2, 3, 4, 5]);

    mocks.tauriSave.mockResolvedValueOnce(null);
    const cancelled = await saveWithTauri(blob, 'mix.wav', 'audio/wav');
    expect(cancelled).toBe('cancelled');
    expect(mocks.tauriWriteFile).toHaveBeenCalledTimes(1);
  });

  it('routes saveExportedBlob and saveBlobToDisk to native bridges when running natively', async () => {
    const blob = new Blob([new Uint8Array([9, 8, 7])], { type: 'audio/flac' });

    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    mocks.tauriSave.mockResolvedValue('/tmp/song.flac');
    mocks.tauriWriteFile.mockResolvedValue(undefined);

    expect(await saveExportedBlob(blob, 'song.flac', 'audio/flac')).toBe('picker');
    expect(await saveBlobToDisk(blob, 'song.flac', 'audio/flac')).toBe('picker');
    expect(mocks.tauriWriteFile).toHaveBeenCalledTimes(2);

    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      value: { isNativePlatform: () => true },
    });
    mocks.capWriteFile.mockResolvedValue({ uri: 'file:///cache/export-song.flac' });
    mocks.capGetUri.mockResolvedValue({ uri: 'file:///cache/export-song.flac' });
    mocks.capShare.mockResolvedValue({});

    expect(await saveExportedBlob(blob, 'song.flac', 'audio/flac')).toBe('download');
    expect(await saveBlobToDisk(blob, 'song.flac', 'audio/flac')).toBe('download');
    expect(mocks.capShare).toHaveBeenCalledTimes(2);
  });

  it('emits production nightcore.weravens.com share URLs on Capacitor and Tauri runtimes', () => {
    const preset = BUILTIN_PRESETS[0];

    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      value: { isNativePlatform: () => true },
    });
    const capUrl = new URL(buildPresetShareUrl(preset.name, preset.params));
    expect(capUrl.origin).toBe('https://nightcore.weravens.com');
    expect(capUrl.searchParams.get('preset')).toBeTruthy();

    Reflect.deleteProperty(window, 'Capacitor');
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    const tauriUrl = new URL(buildPresetShareUrl(preset.name, preset.params));
    expect(tauriUrl.origin).toBe('https://nightcore.weravens.com');
    expect(tauriUrl.searchParams.get('preset')).toBeTruthy();
  });

  it('handles Capacitor status bar styling, Back button priority, and early-unmount cleanup', async () => {
    // Web mode is a no-op
    const webCleanup = initMobileLifecycle();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mocks.statusBarSetStyle).not.toHaveBeenCalled();
    expect(mocks.appAddListener).not.toHaveBeenCalled();
    webCleanup();

    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      value: { isNativePlatform: () => true },
    });

    let backHandler: (() => void) | undefined;
    const removeSpy = vi.fn().mockResolvedValue(undefined);
    mocks.statusBarSetStyle.mockResolvedValue(undefined);
    mocks.statusBarSetBackgroundColor.mockResolvedValue(undefined);
    mocks.appExitApp.mockResolvedValue(undefined);
    mocks.appAddListener.mockImplementation(async (_event: string, cb: () => void) => {
      backHandler = cb;
      return { remove: removeSpy };
    });

    const cleanup = initMobileLifecycle();
    await waitForAssertion(() => {
      expect(mocks.statusBarSetStyle).toHaveBeenCalledWith({ style: 'DARK' });
      expect(mocks.statusBarSetBackgroundColor).toHaveBeenCalledWith({ color: '#050811' });
      expect(backHandler).toBeDefined();
    });

    // Priority 1: close export modal
    useUiStore.setState({
      activeRoute: 'editor',
      isExportModalOpen: true,
      isShortcutsModalOpen: true,
      isTheaterMode: true,
      isMobileMenuOpen: true,
    });
    backHandler!();
    expect(useUiStore.getState().isExportModalOpen).toBe(false);
    expect(useUiStore.getState().isShortcutsModalOpen).toBe(true);
    expect(mocks.appExitApp).not.toHaveBeenCalled();

    // Priority 2: close shortcuts modal
    backHandler!();
    expect(useUiStore.getState().isShortcutsModalOpen).toBe(false);
    expect(useUiStore.getState().isTheaterMode).toBe(true);
    expect(mocks.appExitApp).not.toHaveBeenCalled();

    // Priority 3: close theater mode
    backHandler!();
    expect(useUiStore.getState().isTheaterMode).toBe(false);
    expect(useUiStore.getState().isMobileMenuOpen).toBe(true);
    expect(mocks.appExitApp).not.toHaveBeenCalled();

    // Priority 4: close mobile drawer
    backHandler!();
    expect(useUiStore.getState().isMobileMenuOpen).toBe(false);
    expect(useUiStore.getState().activeRoute).toBe('editor');
    expect(mocks.appExitApp).not.toHaveBeenCalled();

    // Priority 5: navigate back to dashboard
    backHandler!();
    expect(useUiStore.getState().activeRoute).toBe('dashboard');
    expect(mocks.appExitApp).not.toHaveBeenCalled();

    // Priority 6: exit app on dashboard
    backHandler!();
    expect(mocks.appExitApp).toHaveBeenCalledTimes(1);

    cleanup();
    await waitForAssertion(() => {
      expect(removeSpy).toHaveBeenCalledTimes(1);
    });

    // Early unmount before addListener resolves removes the late handle immediately
    const lateRemoveSpy = vi.fn().mockResolvedValue(undefined);
    let resolveAddListener!: (handle: { remove: () => Promise<void> }) => void;
    mocks.appAddListener.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveAddListener = resolve;
        }),
    );

    const earlyCleanup = initMobileLifecycle();
    await waitForAssertion(() => {
      expect(mocks.appAddListener).toHaveBeenCalledTimes(2);
    });
    earlyCleanup();
    resolveAddListener({ remove: lateRemoveSpy });
    await waitForAssertion(() => {
      expect(lateRemoveSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('hides window.showSaveFilePicker inside Tauri and Capacitor native runtimes', () => {
    const picker = vi.fn();
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: picker,
    });

    expect(isSaveFilePickerSupported()).toBe(true);

    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {},
    });
    expect(isSaveFilePickerSupported()).toBe(false);

    Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
    Object.defineProperty(window, 'Capacitor', {
      configurable: true,
      value: { isNativePlatform: () => true },
    });
    expect(isSaveFilePickerSupported()).toBe(false);

    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });
});
