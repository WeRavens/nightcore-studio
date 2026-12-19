import { useEffect, useMemo, useRef, type ChangeEvent, type InputHTMLAttributes } from 'react';
import {
  AlertCircle,
  FolderOpen,
  Headphones,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { BUILTIN_PRESETS } from '../audio/presets';
import { formatBytes, formatSpeed } from '../components/layout/studioFormatters';
import { useAudioStore } from '../stores/audioStore';
import {
  filterAndSortDeviceTracks,
  useDeviceMusicStore,
  type DeviceMusicSortBy,
} from '../stores/deviceMusicStore';
import { useEditorStore } from '../stores/editorStore';
import { useUiStore } from '../stores/uiStore';

const QUICK_NIGHTCORE_PRESET_IDS = [
  'classic-nightcore',
  'soft-nightcore',
  'ultra-speed',
] as const;

const SORT_OPTIONS: ReadonlyArray<{ id: DeviceMusicSortBy; label: string }> = [
  { id: 'recent', label: 'Recent' },
  { id: 'title', label: 'A–Z' },
  { id: 'duration', label: 'Duration' },
];

function formatDurationSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) {
    return '—';
  }
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Device Music Library & Instant Nightcore Player supporting Android MediaStore auto-scan,
 * Tauri desktop Music folder scanning, and Web/PWA folder connection with 1-tap playback.
 */
export function DeviceMusicView() {
  const platform = useDeviceMusicStore((state) => state.platform);
  const permissionStatus = useDeviceMusicStore((state) => state.permissionStatus);
  const tracks = useDeviceMusicStore((state) => state.tracks);
  const folderLabel = useDeviceMusicStore((state) => state.folderLabel);
  const isScanning = useDeviceMusicStore((state) => state.isScanning);
  const hasScannedOnce = useDeviceMusicStore((state) => state.hasScannedOnce);
  const scanError = useDeviceMusicStore((state) => state.scanError);
  const searchQuery = useDeviceMusicStore((state) => state.searchQuery);
  const sortBy = useDeviceMusicStore((state) => state.sortBy);
  const activeTrackId = useDeviceMusicStore((state) => state.activeTrackId);
  const loadingTrackId = useDeviceMusicStore((state) => state.loadingTrackId);
  const autoPlayNext = useDeviceMusicStore((state) => state.autoPlayNext);

  const initAndAutoScan = useDeviceMusicStore((state) => state.initAndAutoScan);
  const requestPermissionAndScan = useDeviceMusicStore((state) => state.requestPermissionAndScan);
  const scan = useDeviceMusicStore((state) => state.scan);
  const pickDesktopFolderAndScan = useDeviceMusicStore((state) => state.pickDesktopFolderAndScan);
  const connectWebFolderWithPicker = useDeviceMusicStore(
    (state) => state.connectWebFolderWithPicker,
  );
  const setWebFolderFiles = useDeviceMusicStore((state) => state.setWebFolderFiles);
  const playTrack = useDeviceMusicStore((state) => state.playTrack);
  const playNextTrack = useDeviceMusicStore((state) => state.playNextTrack);
  const playPrevTrack = useDeviceMusicStore((state) => state.playPrevTrack);
  const setSearchQuery = useDeviceMusicStore((state) => state.setSearchQuery);
  const setSortBy = useDeviceMusicStore((state) => state.setSortBy);
  const setAutoPlayNext = useDeviceMusicStore((state) => state.setAutoPlayNext);
  const clearError = useDeviceMusicStore((state) => state.clearError);

  const isPlaying = useAudioStore((state) => state.isPlaying);
  const togglePlay = useAudioStore((state) => state.togglePlay);
  const hasAudioBuffer = useAudioStore((state) => state.buffer !== null);

  const speed = useEditorStore((state) => state.params.speed);
  const pitchSemitones = useEditorStore((state) => state.params.pitchSemitones);
  const activePresetId = useEditorStore((state) => state.params.activePresetId);
  const applyPreset = useEditorStore((state) => state.applyPreset);
  const setParams = useEditorStore((state) => state.setParams);

  const setRoute = useUiStore((state) => state.setRoute);
  const addToast = useUiStore((state) => state.addToast);

  const folderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void initAndAutoScan();
  }, [initAndAutoScan]);

  const filteredTracks = useMemo(
    () => filterAndSortDeviceTracks(tracks, searchQuery, sortBy),
    [tracks, searchQuery, sortBy],
  );

  const activeTrack = useMemo(
    () => tracks.find((item) => item.id === activeTrackId) ?? null,
    [tracks, activeTrackId],
  );

  const quickPresets = useMemo(
    () =>
      QUICK_NIGHTCORE_PRESET_IDS.map((id) => BUILTIN_PRESETS.find((p) => p.id === id)).filter(
        (preset): preset is (typeof BUILTIN_PRESETS)[number] => Boolean(preset),
      ),
    [],
  );

  const isNormalMode = Math.abs(speed - 1) < 0.001 && Math.abs(pitchSemitones) < 0.001;

  const handleConnectWebFolder = async () => {
    const status = await connectWebFolderWithPicker();
    if (status === 'unsupported') {
      folderInputRef.current?.click();
    } else if (status === 'picked') {
      const count = useDeviceMusicStore.getState().tracks.length;
      addToast(
        count > 0
          ? `Detected ${count} audio track${count === 1 ? '' : 's'} from folder.`
          : 'No supported audio files found in that folder.',
        count > 0 ? 'success' : 'info',
      );
    }
  };

  const handleFolderInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    event.target.value = '';
    if (!files || files.length === 0) {
      return;
    }
    setWebFolderFiles(files);
    const count = useDeviceMusicStore.getState().tracks.length;
    addToast(
      count > 0
        ? `Detected ${count} audio track${count === 1 ? '' : 's'} from folder.`
        : 'No supported audio files found in that folder.',
      count > 0 ? 'success' : 'info',
    );
  };

  const handleSetNormalMode = () => {
    const current = useEditorStore.getState().params;
    setParams({
      ...current,
      speed: 1.0,
      pitchSemitones: 0,
      activePresetId: null,
    });
    addToast('Switched to Normal (1.00×) playback.', 'info');
  };

  const platformBadge =
    platform === 'android'
      ? 'Android MediaStore'
      : platform === 'tauri'
        ? 'Desktop Music Folder'
        : 'Browser Music Folder';

  const directoryInputAttrs = {
    webkitdirectory: '',
    directory: '',
  } as unknown as InputHTMLAttributes<HTMLInputElement>;

  return (
    <div className="space-y-6">
      {/* Hidden Web folder fallback input */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac,.opus,.webm"
        aria-label="Connect music folder"
        onChange={handleFolderInputChange}
        className="hidden"
        {...directoryInputAttrs}
      />

      {/* Header & Source Card */}
      <section className="rounded-2xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#22D3EE]/35 bg-[#06B6D4]/12 px-2.5 py-1 text-[11px] font-semibold text-[#22D3EE]">
                <Headphones className="h-3.5 w-3.5" />
                <span>{platformBadge}</span>
              </span>
              {folderLabel && (
                <span className="font-mono-tech rounded-full border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-2.5 py-1 text-[11px] text-[#94A3B8]">
                  {folderLabel} · {tracks.length} track{tracks.length === 1 ? '' : 's'}
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#F1F5F9]">
              Device Music
            </h1>
            <p className="text-sm leading-relaxed text-[#94A3B8]">
              {platform === 'android'
                ? 'Automatically detect music on your Android device and tap any song to play it immediately with live Nightcore DSP.'
                : platform === 'tauri'
                  ? 'Browse your computer’s Music folder directly and launch any track straight into instant Nightcore playback.'
                  : 'Connect a local music folder once to list all tracks inside and play them instantly with zero uploading.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {platform === 'android' && permissionStatus !== 'granted' && (
              <button
                type="button"
                disabled={isScanning}
                onClick={() => {
                  void requestPermissionAndScan();
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.32)] transition hover:brightness-110 disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Grant Audio Access &amp; Scan</span>
              </button>
            )}

            {platform === 'android' && permissionStatus === 'granted' && (
              <button
                type="button"
                disabled={isScanning}
                onClick={() => {
                  void scan();
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/35 bg-[#111B30] px-4 py-2.5 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15 disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${isScanning ? 'animate-spin' : ''}`} />
                <span>Rescan Device Music</span>
              </button>
            )}

            {platform === 'tauri' && (
              <>
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => {
                    void scan();
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/35 bg-[#111B30] px-4 py-2.5 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15 disabled:opacity-50"
                >
                  <RefreshCw className={`h-4 w-4 ${isScanning ? 'animate-spin' : ''}`} />
                  <span>Rescan Music</span>
                </button>
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => {
                    void pickDesktopFolderAndScan();
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.28)] transition hover:brightness-110 disabled:opacity-50"
                >
                  <FolderOpen className="h-4 w-4" />
                  <span>Choose Folder…</span>
                </button>
              </>
            )}

            {platform === 'web' && (
              <button
                type="button"
                disabled={isScanning}
                onClick={() => {
                  void handleConnectWebFolder();
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.32)] transition hover:brightness-110 disabled:opacity-50"
              >
                <FolderOpen className="h-4 w-4" />
                <span>{tracks.length > 0 ? 'Change Music Folder' : 'Connect Music Folder'}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Error Alert */}
      {scanError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-950/35 px-4 py-3 text-xs text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{scanError}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={clearError}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-rose-300 transition hover:bg-rose-500/20 focus-visible:outline-2 focus-visible:outline-[#22D3EE]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Instant Nightcore Player Bar */}
      {(tracks.length > 0 || activeTrack) && (
        <section className="space-y-4 rounded-2xl border border-[rgba(56,189,248,0.16)] bg-[#111B30] p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#22D3EE]/35 bg-[#0B1222] text-[#22D3EE]">
                {loadingTrackId ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Music2 className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="truncate font-display text-sm font-semibold text-[#F1F5F9]">
                  {activeTrack ? activeTrack.title : 'Select any song to play instantly in Nightcore'}
                </div>
                <div className="truncate text-xs text-[#94A3B8]">
                  {activeTrack ? activeTrack.artist : `${tracks.length} detected tracks ready`} ·{' '}
                  <span className="font-mono-tech text-[#22D3EE]">{formatSpeed(speed)}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Previous track"
                disabled={tracks.length === 0}
                onClick={() => {
                  void playPrevTrack();
                }}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] text-[#F1F5F9] transition hover:border-[#22D3EE]/60 hover:text-[#22D3EE] focus-visible:outline-2 focus-visible:outline-[#22D3EE] disabled:opacity-40 sm:h-9 sm:w-9"
              >
                <SkipBack className="h-4 w-4" />
              </button>

              <button
                type="button"
                aria-label={isPlaying ? 'Pause playback' : 'Play playback'}
                disabled={!hasAudioBuffer && tracks.length === 0}
                onClick={() => {
                  if (!hasAudioBuffer && tracks.length > 0) {
                    void playTrack(filteredTracks[0]?.id ?? tracks[0].id);
                  } else {
                    void togglePlay();
                  }
                }}
                className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.32)] transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-[#22D3EE] disabled:opacity-40 sm:h-10 sm:w-10"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                )}
              </button>

              <button
                type="button"
                aria-label="Next track"
                disabled={tracks.length === 0}
                onClick={() => {
                  void playNextTrack();
                }}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] text-[#F1F5F9] transition hover:border-[#22D3EE]/60 hover:text-[#22D3EE] focus-visible:outline-2 focus-visible:outline-[#22D3EE] disabled:opacity-40 sm:h-9 sm:w-9"
              >
                <SkipForward className="h-4 w-4" />
              </button>

              <button
                type="button"
                aria-pressed={autoPlayNext}
                onClick={() => setAutoPlayNext(!autoPlayNext)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  autoPlayNext
                    ? 'border-[#22D3EE]/60 bg-[#06B6D4]/15 text-[#22D3EE]'
                    : 'border-[rgba(56,189,248,0.16)] bg-[#0B1222] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                Auto-Next
              </button>

              <button
                type="button"
                onClick={() => setRoute('editor')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.2)] bg-[#0B1222] px-3 py-2 text-xs font-semibold text-[#F1F5F9] transition hover:border-[#22D3EE]/60 hover:text-[#22D3EE]"
              >
                <Sliders className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Open Editor</span>
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label="Quick Nightcore playback mode"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              aria-pressed={isNormalMode}
              onClick={handleSetNormalMode}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                isNormalMode
                  ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#F1F5F9]'
                  : 'border-[rgba(56,189,248,0.14)] bg-[#0B1222] text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Normal (1.00×)
            </button>

            {quickPresets.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    applyPreset(preset);
                    addToast(`Applied "${preset.name}" preset.`, 'success');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#F1F5F9]'
                      : 'border-[rgba(56,189,248,0.14)] bg-[#0B1222] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  <Sparkles className="h-3 w-3 text-[#22D3EE]" />
                  <span>{preset.name}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Search & Sort Bar */}
      {tracks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search title, artist, or album…"
              aria-label="Search device music"
              className="w-full rounded-xl border border-[rgba(56,189,248,0.16)] bg-[#0B1222] py-2.5 pr-4 pl-10 text-xs text-[#F1F5F9] placeholder-[#94A3B8] outline-none transition focus:border-[#22D3EE]/60"
            />
          </div>

          <div
            role="group"
            aria-label="Sort device music"
            className="flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-1"
          >
            {SORT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={sortBy === option.id}
                onClick={() => setSortBy(option.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  sortBy === option.id
                    ? 'bg-[#2563EB]/25 text-[#22D3EE]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Track List or Empty State */}
      {isScanning ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-12 text-center"
        >
          <Loader2 className="h-6 w-6 animate-spin text-[#22D3EE]" />
          <p className="text-sm font-medium text-[#F1F5F9]">Scanning device music…</p>
        </div>
      ) : tracks.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-[rgba(56,189,248,0.22)] bg-[#0B1222] p-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#22D3EE]/30 bg-[#111B30] text-[#22D3EE]">
            <Headphones className="h-6 w-6" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              {platform === 'android' && permissionStatus !== 'granted'
                ? 'Allow Audio Access to Detect Your Songs'
                : hasScannedOnce
                  ? 'No Audio Tracks Detected'
                  : platform === 'web'
                    ? 'Connect Your Music Folder'
                    : 'Ready to Scan Your Music'}
            </h2>
            <p className="text-xs leading-relaxed text-[#94A3B8]">
              {platform === 'android' && permissionStatus !== 'granted'
                ? 'NIGHTCORE STUDIO requests read-only audio permission (no mic, camera, contacts, or photos). All playback stays 100% on your device.'
                : platform === 'web'
                  ? 'Pick a folder containing MP3, WAV, FLAC, OGG, or M4A songs to browse and play them instantly with Nightcore effects.'
                  : 'Place audio files in your Music folder or choose another folder to start instant Nightcore playback.'}
            </p>
          </div>
        </div>
      ) : filteredTracks.length === 0 ? (
        <div className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-8 text-center text-xs text-[#94A3B8]">
          No tracks match &ldquo;{searchQuery}&rdquo;.
        </div>
      ) : (
        <div className="divide-y divide-[rgba(56,189,248,0.1)] overflow-hidden rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222]">
          {filteredTracks.map((track) => {
            const isActive = track.id === activeTrackId;
            const isLoading = track.id === loadingTrackId;
            return (
              <div
                key={track.id}
                className={`flex items-center justify-between gap-3 px-4 py-3 transition ${
                  isActive ? 'bg-[#2563EB]/14' : 'hover:bg-[#111B30]/80'
                }`}
              >
                <button
                  type="button"
                  aria-label={
                    isActive && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`
                  }
                  onClick={() => {
                    if (isActive && hasAudioBuffer) {
                      void togglePlay();
                    } else {
                      void playTrack(track.id);
                    }
                  }}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-[#22D3EE]"
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                      isActive
                        ? 'border-[#22D3EE]/60 bg-[#06B6D4]/20 text-[#22D3EE]'
                        : 'border-[rgba(56,189,248,0.16)] bg-[#111B30] text-[#94A3B8]'
                    }`}
                  >
                    {isLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#22D3EE]" />
                    ) : isActive && isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="h-4 w-4 translate-x-0.5 fill-current" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate text-sm font-semibold ${
                        isActive ? 'text-[#22D3EE]' : 'text-[#F1F5F9]'
                      }`}
                    >
                      {track.title}
                    </div>
                    <div className="truncate text-xs text-[#94A3B8]">
                      {track.artist} · {track.album}
                    </div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-3">
                  <div className="font-mono-tech hidden text-right text-[11px] text-[#94A3B8] sm:block">
                    <div>{formatDurationSeconds(track.durationSec)}</div>
                    <div className="text-[10px] text-[#94A3B8]">
                      {formatBytes(track.sizeBytes)}
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label={`Open ${track.title} in Nightcore Editor`}
                    onClick={() => {
                      void playTrack(track.id, { openEditor: true });
                    }}
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-[rgba(56,189,248,0.16)] bg-[#111B30] text-[#94A3B8] transition hover:border-[#22D3EE]/60 hover:text-[#22D3EE] focus-visible:outline-2 focus-visible:outline-[#22D3EE] sm:h-8 sm:w-8"
                  >
                    <Sliders className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
