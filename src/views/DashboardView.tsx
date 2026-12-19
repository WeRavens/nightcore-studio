import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  ArrowRight,
  Disc3,
  Film,
  FolderOpen,
  Headphones,
  Loader2,
  Music2,
  Sparkles,
  Upload,
  Zap,
} from 'lucide-react';
import { computeTransformedBpm, formatTimecode } from '../audio/math';
import { BUILTIN_PRESETS } from '../audio/presets';
import {
  formatBytes,
  formatShortDate,
  formatSignedNumber,
  formatSpeed,
} from '../components/layout/studioFormatters';
import { sanitizeBaseTrackName } from '../export/audioExporter';
import { getDeviceMusicPlatform } from '../platform/deviceMusicBridge';
import { useAudioStore } from '../stores/audioStore';
import { useEditorStore } from '../stores/editorStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useUiStore } from '../stores/uiStore';
import type { PresetDefinition } from '../types/studio';

/**
 * Primary studio landing view featuring the "Create Nightcore" audio dropzone,
 * synthetic 128 BPM demo launcher, popular presets, recent projects, and library summary.
 */
export function DashboardView() {
  const loadAudioFile = useAudioStore((state) => state.loadAudioFile);
  const loadDemoTrack = useAudioStore((state) => state.loadDemoTrack);

  const applyPreset = useEditorStore((state) => state.applyPreset);
  const activePresetId = useEditorStore((state) => state.params.activePresetId);

  const projects = useLibraryStore((state) => state.projects);
  const libraryItems = useLibraryStore((state) => state.libraryItems);
  const openProject = useLibraryStore((state) => state.openProject);

  const setRoute = useUiStore((state) => state.setRoute);
  const setProjectId = useUiStore((state) => state.setProjectId);
  const setProjectName = useUiStore((state) => state.setProjectName);
  const addToast = useUiStore((state) => state.addToast);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [loadingMode, setLoadingMode] = useState<'file' | 'demo' | null>(null);
  const [openingProjectId, setOpeningProjectId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isBusy = loadingMode !== null;

  const handleSelectedFile = async (file: File) => {
    if (isBusy) {
      return;
    }
    setErrorMessage(null);
    setLoadingMode('file');
    try {
      await loadAudioFile(file);
      setProjectId(null);
      setProjectName(sanitizeBaseTrackName(file.name));
      addToast(`Loaded "${file.name}" into Nightcore Editor.`, 'success');
      setRoute('editor');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to decode the selected audio file.';
      setErrorMessage(message);
      addToast(message, 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void handleSelectedFile(file);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void handleSelectedFile(file);
    }
  };

  const handleTryDemo = async () => {
    if (isBusy) {
      return;
    }
    setErrorMessage(null);
    setLoadingMode('demo');
    try {
      await loadDemoTrack();
      setProjectId(null);
      setProjectName('Nightcore Demo');
      addToast('Loaded 128 BPM Nightcore Demo Track.', 'success');
      setRoute('editor');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to generate demo track.';
      setErrorMessage(message);
      addToast(message, 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  const handleQuickPreset = (preset: PresetDefinition) => {
    applyPreset(preset);
    addToast(`Applied "${preset.name}" preset.`, 'success');
    setRoute('editor');
  };

  const handleOpenRecentProject = async (id: string, name: string) => {
    if (openingProjectId) {
      return;
    }
    setOpeningProjectId(id);
    try {
      const loaded = await openProject(id);
      if (!loaded) {
        addToast(`Project "${name}" was not found.`, 'warning');
        return;
      }
      addToast(`Opened "${name}".`, 'info');
      setRoute('editor');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to open project.',
        'error',
      );
    } finally {
      setOpeningProjectId(null);
    }
  };

  const recentProjects = projects.slice(0, 4);
  const recentExports = libraryItems.slice(0, 3);
  const featuredPresets = BUILTIN_PRESETS.slice(0, 4);
  const audioCount = libraryItems.filter((item) => item.type === 'audio').length;
  const videoCount = libraryItems.filter((item) => item.type === 'video').length;
  const totalLibraryBytes = libraryItems.reduce(
    (sum, item) => sum + item.sizeBytes,
    0,
  );

  return (
    <div className="space-y-8">
      {/* Hero: Create Nightcore */}
      <section className="relative overflow-hidden rounded-2xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] p-6 shadow-[0_20px_60px_rgba(5,8,17,0.75)] sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-[#2563EB]/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-[#06B6D4]/15 blur-3xl"
        />

        <div className="relative space-y-6">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#22D3EE]/30 bg-[#06B6D4]/10 px-3 py-1 text-xs font-medium text-[#22D3EE]">
              <Zap className="h-3.5 w-3.5" />
              <span>100% Client-Side Web Audio Studio</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#F1F5F9] sm:text-3xl">
              Create Nightcore
            </h1>
            <p className="text-sm leading-relaxed text-[#94A3B8]">
              Drop a local audio track or launch our synthesized 128 BPM demo to sculpt
              speed, pitch, 5-band EQ, reverb, live visualizers, and MP3/MP4 exports in
              real time.
            </p>
          </div>

          <div
            data-testid="dashboard-dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              if (!isDragging) {
                setIsDragging(true);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setIsDragging(false);
              }
            }}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-between gap-6 rounded-2xl border-2 border-dashed p-6 text-center transition sm:flex-row sm:p-7 sm:text-left ${
              isDragging
                ? 'border-[#22D3EE] bg-[#2563EB]/15 shadow-[0_0_28px_rgba(34,211,238,0.2)]'
                : 'border-[rgba(56,189,248,0.22)] bg-[#111B30]/80 hover:border-[#3B82F6]/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac"
              aria-label="Upload audio file"
              onChange={handleFileInputChange}
              className="hidden"
            />

            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#22D3EE]/30 bg-[#2563EB]/15 text-[#22D3EE]">
                {loadingMode === 'file' ? (
                  <Loader2 className="h-6 w-6 animate-spin" />
                ) : (
                  <Upload className="h-6 w-6" />
                )}
              </div>
              <div className="space-y-1">
                <div className="font-display text-base font-semibold text-[#F1F5F9]">
                  {loadingMode === 'file'
                    ? 'Decoding audio & detecting BPM…'
                    : 'Drag & drop your audio file here'}
                </div>
                <p className="text-xs text-[#94A3B8]">
                  Supports local <span className="font-mono-tech text-[#F1F5F9]">MP3</span>,{' '}
                  <span className="font-mono-tech text-[#F1F5F9]">WAV</span>,{' '}
                  <span className="font-mono-tech text-[#F1F5F9]">OGG</span>,{' '}
                  <span className="font-mono-tech text-[#F1F5F9]">M4A</span>, and{' '}
                  <span className="font-mono-tech text-[#F1F5F9]">FLAC</span> — never
                  uploaded to any server.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-sm font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                <span>Choose Audio File</span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => setRoute('device-music')}
                className="inline-flex items-center gap-2 rounded-xl border border-[rgba(56,189,248,0.28)] bg-[#111B30] px-4 py-2.5 text-sm font-semibold text-[#F1F5F9] transition hover:border-[#22D3EE]/70 hover:bg-[#06B6D4]/12 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Headphones className="h-4 w-4 text-[#22D3EE]" />
                <span>
                  {getDeviceMusicPlatform() === 'web' ? 'Connect Folder' : 'Device Music'}
                </span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={handleTryDemo}
                className="inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/40 bg-[#050811]/80 px-4 py-2.5 text-sm font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loadingMode === 'demo' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Music2 className="h-4 w-4" />
                )}
                <span>
                  {loadingMode === 'demo' ? 'Generating Demo…' : 'Try Demo Track'}
                </span>
              </button>
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-950/35 px-4 py-3 text-xs text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>
      </section>

      {/* Popular Presets */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
              Popular Presets
            </h2>
            <p className="text-xs text-[#94A3B8]">
              One-click voice & speed profiles ready for the Nightcore Editor
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRoute('presets')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22D3EE] transition hover:text-[#3B82F6]"
          >
            <span>View All Presets</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {featuredPresets.map((preset) => {
            const isActive = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleQuickPreset(preset)}
                className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                  isActive
                    ? 'border-[#22D3EE]/60 bg-[#2563EB]/15 shadow-[0_0_20px_rgba(37,99,235,0.2)]'
                    : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] hover:border-[#3B82F6]/50 hover:bg-[#111B30]/90'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-[#F1F5F9]">
                      <Sparkles className="h-3.5 w-3.5 text-[#22D3EE]" />
                      {preset.name}
                    </span>
                    <span className="rounded-md border border-[rgba(56,189,248,0.18)] bg-[#050811]/70 px-1.5 py-0.5 text-[10px] font-medium text-[#94A3B8]">
                      {preset.params.linked ? 'Linked' : 'Unlinked'}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#94A3B8]">
                    {preset.description}
                  </p>
                </div>

                <div className="font-mono-tech mt-4 flex items-center justify-between border-t border-[rgba(56,189,248,0.12)] pt-3 text-xs">
                  <span className="font-semibold text-[#22D3EE]">
                    {formatSpeed(preset.params.speed)}
                  </span>
                  <span className="text-[#F1F5F9]">
                    {formatSignedNumber(preset.params.pitchSemitones, 2, 'st')}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Projects & My Library Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Projects */}
        <section className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <FolderOpen className="h-4 w-4 text-[#3B82F6]" />
              <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                Recent Projects
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setRoute('projects')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#22D3EE] transition hover:text-[#3B82F6]"
            >
              <span>Manage All</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentProjects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[rgba(56,189,248,0.14)] bg-[#111B30]/50 px-4 py-6 text-center">
              <p className="text-sm font-medium text-[#F1F5F9]">No saved projects yet</p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Load a track and click Save in the top header to store it locally.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {recentProjects.map((project) => {
                const transformedBpm = computeTransformedBpm(
                  project.originalBpm,
                  project.params.speed,
                );
                return (
                  <div
                    key={project.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="font-display truncate text-sm font-semibold text-[#F1F5F9]">
                        {project.name}
                      </div>
                      <div className="font-mono-tech mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#94A3B8]">
                        <span>{formatSpeed(project.params.speed)}</span>
                        <span>·</span>
                        <span>{formatTimecode(project.duration)}</span>
                        {transformedBpm !== null && (
                          <>
                            <span>·</span>
                            <span className="text-[#22D3EE]">{transformedBpm} BPM</span>
                          </>
                        )}
                        <span>·</span>
                        <span>{formatShortDate(project.updatedAt)}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={openingProjectId === project.id}
                      onClick={() => handleOpenRecentProject(project.id, project.name)}
                      className="shrink-0 rounded-xl border border-[#3B82F6]/40 bg-[#2563EB]/15 px-3 py-1.5 text-xs font-semibold text-[#F1F5F9] transition hover:border-[#22D3EE] hover:bg-[#2563EB]/25 disabled:opacity-50"
                    >
                      {openingProjectId === project.id ? 'Opening…' : 'Open'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* My Library Summary */}
        <section className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Disc3 className="h-4 w-4 text-[#22D3EE]" />
              <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                My Library
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setRoute('library')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#22D3EE] transition hover:text-[#3B82F6]"
            >
              <span>Open Library</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mb-4 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-3">
              <div className="text-[11px] text-[#94A3B8]">Audio Exports</div>
              <div className="font-mono-tech mt-1 text-lg font-bold text-[#F1F5F9]">
                {audioCount}
              </div>
            </div>
            <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-3">
              <div className="text-[11px] text-[#94A3B8]">Music Videos</div>
              <div className="font-mono-tech mt-1 text-lg font-bold text-[#F1F5F9]">
                {videoCount}
              </div>
            </div>
            <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-3">
              <div className="text-[11px] text-[#94A3B8]">Total Size</div>
              <div className="font-mono-tech mt-1 text-lg font-bold text-[#22D3EE]">
                {formatBytes(totalLibraryBytes)}
              </div>
            </div>
          </div>

          {recentExports.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[rgba(56,189,248,0.14)] bg-[#111B30]/50 px-4 py-5 text-center">
              <p className="text-xs text-[#94A3B8]">
                Exported MP3, WAV, and MP4 tracks saved to your library will show here.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {recentExports.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-3.5 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.type === 'video' ? (
                      <Film className="h-4 w-4 shrink-0 text-[#3B82F6]" />
                    ) : (
                      <Music2 className="h-4 w-4 shrink-0 text-[#22D3EE]" />
                    )}
                    <span className="truncate text-xs font-medium text-[#F1F5F9]">
                      {item.title}
                    </span>
                  </div>
                  <div className="font-mono-tech flex shrink-0 items-center gap-2 text-[11px] text-[#94A3B8]">
                    <span className="rounded border border-[#22D3EE]/30 bg-[#06B6D4]/10 px-1.5 py-0.5 uppercase text-[#22D3EE]">
                      {item.format}
                    </span>
                    <span>{formatBytes(item.sizeBytes)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
