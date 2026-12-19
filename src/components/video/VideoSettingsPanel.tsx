import { useId, useMemo, useRef, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Ban,
  CloudRain,
  FileText,
  Film,
  ImagePlus,
  Loader2,
  Monitor,
  Smartphone,
  Snowflake,
  Sparkles,
  Trash2,
  Type,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  getVideoDimensions,
  type VideoExportStrategy,
} from '../../export/videoCapabilities';
import type { VideoExportStage } from '../../export/videoExporter';
import { useAudioStore } from '../../stores/audioStore';
import { useUiStore } from '../../stores/uiStore';
import { useVideoMakerStore } from '../../stores/videoMakerStore';
import { useVisualizerStore } from '../../stores/visualizerStore';
import type {
  ParticleEffect,
  VideoAspectRatio,
  VideoFps,
  VideoResolution,
  WatermarkPosition,
} from '../../types/studio';
import { parseLyrics } from '../../video/lyricsParser';
import {
  applyVideoTemplate,
  detectActiveVideoTemplate,
  VIDEO_TEMPLATES,
  type VideoTemplateDefinition,
} from '../../video/videoTemplates';
import { StudioSlider } from '../editor/StudioSlider';
import {
  VisualizerBackdropControls,
  VisualizerModeBar,
} from '../editor/VisualizerAppearanceControls';

export interface VideoSettingsPanelProps {
  strategy: VideoExportStrategy | null;
  saveToLibrary: boolean;
  onToggleSaveToLibrary: (checked: boolean) => void;
  onRenderVideo: () => void;
  onCancelRender: () => void;
  renderStage: VideoExportStage | null;
  estimatedRemainingSeconds: number | null;
  errorMessage: string | null;
  className?: string;
}

const ASPECT_OPTIONS: ReadonlyArray<{
  value: VideoAspectRatio;
  label: string;
  hint: string;
}> = [
  { value: '16:9', label: '16:9', hint: 'YouTube' },
  { value: '9:16', label: '9:16', hint: 'Shorts / Reels' },
];

const RESOLUTION_OPTIONS: ReadonlyArray<VideoResolution> = ['720p', '1080p'];
const FPS_OPTIONS: ReadonlyArray<VideoFps> = [30, 60];
const PARTICLE_OPTIONS: ReadonlyArray<{
  value: ParticleEffect;
  label: string;
}> = [
  { value: 'none', label: 'None' },
  { value: 'rain', label: 'Rain' },
  { value: 'snow', label: 'Snow' },
  { value: 'sparks', label: 'Glow Sparks' },
];
const LYRICS_POSITION_OPTIONS = ['top', 'center', 'bottom'] as const;
const MAX_LYRICS_FILE_BYTES = 2 * 1024 * 1024;
const MAX_WATERMARK_FILE_BYTES = 5 * 1024 * 1024;
const WATERMARK_POSITION_OPTIONS: ReadonlyArray<{
  value: WatermarkPosition;
  shortLabel: string;
  label: string;
}> = [
  { value: 'top-left', shortLabel: 'TL', label: 'Top Left' },
  { value: 'top-right', shortLabel: 'TR', label: 'Top Right' },
  { value: 'bottom-left', shortLabel: 'BL', label: 'Bottom Left' },
  { value: 'bottom-right', shortLabel: 'BR', label: 'Bottom Right' },
];

function getRenderStageLabel(stage: VideoExportStage | null): string {
  switch (stage) {
    case 'rendering-audio':
      return 'Rendering transformed Nightcore audio…';
    case 'encoding-video':
      return 'Encoding video frames (H.264)…';
    case 'muxing':
      return 'Muxing AAC audio & finalizing MP4…';
    case 'recording-fallback':
      return 'Recording WebM fallback stream…';
    default:
      return 'Preparing video export…';
  }
}

function formatStrategyBadge(strategy: VideoExportStrategy | null): {
  label: string;
  toneClass: string;
} {
  switch (strategy) {
    case 'webcodecs-mp4':
      return {
        label: 'MP4 · WebCodecs H.264 + AAC',
        toneClass: 'border-[#22D3EE]/40 bg-[#06B6D4]/10 text-[#22D3EE]',
      };
    case 'mediarecorder-webm':
      return {
        label: 'WebM · MediaRecorder Fallback',
        toneClass: 'border-amber-400/40 bg-amber-500/10 text-amber-200',
      };
    case 'unsupported':
      return {
        label: 'Video Export Unavailable',
        toneClass: 'border-red-400/40 bg-red-500/10 text-red-200',
      };
    default:
      return {
        label: 'Checking codec support…',
        toneClass: 'border-[rgba(56,189,248,0.18)] bg-[#111B30] text-[#94A3B8]',
      };
  }
}

/**
 * Right-hand settings & render control deck for Music Video Maker:
 * aspect ratio (`16:9` / `9:16`), resolution (`720p` / `1080p`), frame rate (`30` / `60` fps),
 * visualizer style & backdrop, optional text overlay, and cancelable Render Video workflow.
 */
export function VideoSettingsPanel({
  strategy,
  saveToLibrary,
  onToggleSaveToLibrary,
  onRenderVideo,
  onCancelRender,
  renderStage,
  estimatedRemainingSeconds,
  errorMessage,
  className = '',
}: VideoSettingsPanelProps) {
  const titleId = useId();
  const subtitleId = useId();
  const libraryCheckboxId = useId();
  const lyricsTextareaId = useId();
  const lyricsSyncId = useId();
  const lyricsInputRef = useRef<HTMLInputElement | null>(null);
  const watermarkInputRef = useRef<HTMLInputElement | null>(null);

  const hasAudio = useAudioStore((state) => Boolean(state.buffer));

  const config = useVideoMakerStore((state) => state.config);
  const watermarkUrl = useVideoMakerStore((state) => state.watermarkUrl);
  const setWatermark = useVideoMakerStore((state) => state.setWatermark);
  const isRendering = useVideoMakerStore((state) => state.isRendering);
  const renderProgress = useVideoMakerStore((state) => state.renderProgress);
  const setConfig = useVideoMakerStore((state) => state.setConfig);
  const replaceConfig = useVideoMakerStore((state) => state.replaceConfig);

  const visualizerConfig = useVisualizerStore((state) => state.config);
  const setVisualizerConfig = useVisualizerStore((state) => state.setConfig);
  const activeTemplateId = useMemo(
    () => detectActiveVideoTemplate(config, visualizerConfig),
    [config, visualizerConfig],
  );

  const handleApplyTemplate = (template: VideoTemplateDefinition) => {
    const applied = applyVideoTemplate(template.id, config, visualizerConfig);
    replaceConfig(applied.videoConfig);
    setVisualizerConfig(applied.visualizerConfig);
    useUiStore.getState().addToast(`Applied ${template.name} template.`, 'success');
  };

  const particleEffect = config.particleEffect ?? 'none';
  const particleIntensity = Math.min(100, Math.max(0, config.particleIntensity ?? 60));
  const lyricsText = config.lyricsText ?? '';
  const lyricsSyncToSpeed = config.lyricsSyncToSpeed ?? true;
  const rawLyricsOffsetSec = Math.min(5, Math.max(-5, config.lyricsOffsetSec ?? 0));
  const lyricsOffsetSec = Math.abs(rawLyricsOffsetSec) < 0.001 ? 0 : rawLyricsOffsetSec;
  const lyricsPosition = config.lyricsPosition ?? 'bottom';
  const formattedLyricsOffset = `${lyricsOffsetSec > 0 ? '+' : ''}${lyricsOffsetSec.toFixed(1)}s`;
  const watermarkPosition = config.watermarkPosition ?? 'top-right';
  const watermarkOpacity = Math.min(100, Math.max(10, config.watermarkOpacity ?? 75));
  const watermarkSizePercent = Math.min(25, Math.max(5, config.watermarkSizePercent ?? 12));

  const handleWatermarkFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    if (file.type && !file.type.startsWith('image/')) {
      useUiStore
        .getState()
        .addToast('Please select a valid image file (PNG, WebP, JPG, or SVG).', 'warning');
      return;
    }
    if (file.size > MAX_WATERMARK_FILE_BYTES) {
      useUiStore
        .getState()
        .addToast('Logo image is too large (max 5 MB).', 'warning');
      return;
    }
    setWatermark(file);
  };

  const lyricsCues = useMemo(
    () => (lyricsText ? parseLyrics(lyricsText) : []),
    [lyricsText],
  );

  const handleLyricsFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    if (file.size > MAX_LYRICS_FILE_BYTES) {
      useUiStore
        .getState()
        .addToast('Lyrics file is too large (max 2 MB).', 'warning');
      return;
    }
    try {
      const text =
        typeof file.text === 'function'
          ? await file.text()
          : await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                resolve(typeof reader.result === 'string' ? reader.result : '');
              reader.onerror = () =>
                reject(reader.error ?? new Error('Failed to read lyrics file.'));
              reader.readAsText(file);
            });
      setConfig({ lyricsText: text });
    } catch {
      // Keep existing lyrics intact if reading fails.
      useUiStore
        .getState()
        .addToast('Could not read lyrics file.', 'warning');
    }
  };

  const dims = getVideoDimensions(config.aspectRatio, config.resolution);
  const strategyBadge = formatStrategyBadge(strategy);
  const progressPercent = Math.round(Math.min(100, Math.max(0, renderProgress)));

  return (
    <aside
      aria-label="Video export settings"
      className={`space-y-5 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5 ${className}`.trim()}
    >
      {/* Panel Header & Output Dimensions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(56,189,248,0.14)] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#22D3EE]/30 bg-[#2563EB]/15 text-[#22D3EE]">
            <Film className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
              Video Export Settings
            </h2>
            <div className="font-mono-tech text-xs text-[#22D3EE]">
              {dims.width} × {dims.height} · {config.fps} fps
            </div>
          </div>
        </div>

        <span
          className={`font-mono-tech rounded-lg border px-2.5 py-1 text-[10px] font-semibold ${strategyBadge.toneClass}`}
        >
          {strategyBadge.label}
        </span>
      </div>

      {/* Quick Templates */}
      <div>
        <span className="mb-2 block text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
          Quick Templates
        </span>
        <div
          role="group"
          aria-label="Video maker quick templates"
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        >
          {VIDEO_TEMPLATES.map((template) => {
            const active = activeTemplateId === template.id;
            return (
              <button
                key={template.id}
                type="button"
                disabled={isRendering}
                aria-pressed={active}
                onClick={() => handleApplyTemplate(template)}
                className={`flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  active
                    ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.2)]'
                    : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[#F1F5F9]">
                    {template.name}
                  </span>
                </div>
                <span className="font-mono-tech text-[10px] text-[#22D3EE]">
                  {template.badge}
                </span>
                <span className="text-[11px] leading-tight text-[#94A3B8]">
                  {template.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Format: Aspect Ratio, Resolution, FPS */}
      <div className="space-y-4">
        <div>
          <span className="mb-2 block text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
            Aspect Ratio
          </span>
          <div
            role="group"
            aria-label="Aspect ratio"
            className="grid grid-cols-2 gap-2.5"
          >
            {ASPECT_OPTIONS.map((option) => {
              const active = config.aspectRatio === option.value;
              const Icon = option.value === '16:9' ? Monitor : Smartphone;
              return (
                <button
                  key={option.value}
                  type="button"
                  disabled={isRendering}
                  aria-pressed={active}
                  onClick={() => setConfig({ aspectRatio: option.value })}
                  className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.2)]'
                      : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#22D3EE]' : 'text-[#94A3B8]'
                    }`}
                  />
                  <div>
                    <div className="font-mono-tech text-xs font-semibold">
                      {option.label}
                    </div>
                    <div className="text-[11px] text-[#94A3B8]">{option.hint}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <span className="mb-2 block text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
              Resolution
            </span>
            <div
              role="group"
              aria-label="Resolution"
              className="grid grid-cols-2 gap-2"
            >
              {RESOLUTION_OPTIONS.map((res) => {
                const active = config.resolution === res;
                return (
                  <button
                    key={res}
                    type="button"
                    disabled={isRendering}
                    aria-pressed={active}
                    onClick={() => setConfig({ resolution: res })}
                    className={`font-mono-tech rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      active
                        ? 'border-[#22D3EE]/70 bg-[#06B6D4]/15 text-[#22D3EE]'
                        : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]'
                    }`}
                  >
                    {res}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="mb-2 block text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
              Frame Rate
            </span>
            <div
              role="group"
              aria-label="Frame rate"
              className="grid grid-cols-2 gap-2"
            >
              {FPS_OPTIONS.map((fps) => {
                const active = config.fps === fps;
                return (
                  <button
                    key={fps}
                    type="button"
                    disabled={isRendering}
                    aria-pressed={active}
                    onClick={() => setConfig({ fps })}
                    className={`font-mono-tech rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      active
                        ? 'border-[#22D3EE]/70 bg-[#06B6D4]/15 text-[#22D3EE]'
                        : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]'
                    }`}
                  >
                    {fps} fps
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Visualizer Mode & Artwork Backdrop */}
      <div className="space-y-4 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#111B30]/75 p-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 text-[#22D3EE]" />
          <span className="font-display text-xs font-semibold uppercase tracking-wider text-[#F1F5F9]">
            Visualizer &amp; Backdrop
          </span>
        </div>

        <VisualizerModeBar disabled={isRendering} />
        <VisualizerBackdropControls disabled={isRendering} />
      </div>

      {/* Particle Atmosphere */}
      <div className="space-y-3 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#111B30]/75 p-4">
        <div className="flex items-center gap-2">
          <CloudRain className="h-3.5 w-3.5 text-[#22D3EE]" />
          <span className="font-display text-xs font-semibold uppercase tracking-wider text-[#F1F5F9]">
            Particle Atmosphere
          </span>
        </div>

        <div
          role="group"
          aria-label="Particle effect"
          className="grid grid-cols-2 gap-2"
        >
          {PARTICLE_OPTIONS.map((option) => {
            const active = particleEffect === option.value;
            const Icon =
              option.value === 'none'
                ? Ban
                : option.value === 'rain'
                  ? CloudRain
                  : option.value === 'snow'
                    ? Snowflake
                    : Sparkles;
            return (
              <button
                key={option.value}
                type="button"
                disabled={isRendering}
                aria-pressed={active}
                onClick={() => setConfig({ particleEffect: option.value })}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45 ${
                  active
                    ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#22D3EE] shadow-[0_0_16px_rgba(37,99,235,0.2)]'
                    : 'border-[rgba(56,189,248,0.14)] bg-[#050811] text-[#94A3B8] hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{option.label}</span>
              </button>
            );
          })}
        </div>

        {particleEffect !== 'none' && (
          <StudioSlider
            label="Intensity"
            ariaLabel="Particle intensity"
            value={particleIntensity}
            min={0}
            max={100}
            step={1}
            disabled={isRendering}
            displayValue={`${Math.round(particleIntensity)}%`}
            onChange={(value) => setConfig({ particleIntensity: value })}
          />
        )}
      </div>

      {/* Optional Text Overlay */}
      <div className="space-y-3 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#111B30]/75 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Type className="h-3.5 w-3.5 text-[#3B82F6]" />
            <span className="font-display text-xs font-semibold uppercase tracking-wider text-[#F1F5F9]">
              Title Overlay (Optional)
            </span>
          </div>

          <div
            role="group"
            aria-label="Text position"
            className="inline-flex rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#050811] p-0.5"
          >
            {(['top', 'bottom'] as const).map((pos) => {
              const active = config.textPosition === pos;
              return (
                <button
                  key={pos}
                  type="button"
                  disabled={isRendering}
                  aria-pressed={active}
                  onClick={() => setConfig({ textPosition: pos })}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                    active
                      ? 'bg-[#2563EB]/25 text-[#22D3EE]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {pos}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor={titleId}
              className="mb-1 block text-xs font-medium text-[#94A3B8]"
            >
              Song Title
            </label>
            <input
              id={titleId}
              type="text"
              disabled={isRendering}
              value={config.title}
              maxLength={80}
              onChange={(e) => setConfig({ title: e.target.value })}
              placeholder="e.g. Moonlight Rush"
              className="w-full rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#050811] px-3 py-2 text-xs text-[#F1F5F9] placeholder-[#94A3B8]/50 outline-none focus:border-[#22D3EE] disabled:opacity-50"
            />
          </div>

          <div>
            <label
              htmlFor={subtitleId}
              className="mb-1 block text-xs font-medium text-[#94A3B8]"
            >
              Subtitle / Artist
            </label>
            <input
              id={subtitleId}
              type="text"
              disabled={isRendering}
              value={config.subtitle}
              maxLength={80}
              onChange={(e) => setConfig({ subtitle: e.target.value })}
              placeholder="e.g. Nightcore Edit · 160 BPM"
              className="w-full rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#050811] px-3 py-2 text-xs text-[#F1F5F9] placeholder-[#94A3B8]/50 outline-none focus:border-[#22D3EE] disabled:opacity-50"
            />
          </div>
        </div>
      </div>

      {/* Synced Lyrics (.lrc / .srt) */}
      <div className="space-y-3.5 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#111B30]/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-3.5 w-3.5 text-[#3B82F6]" />
            <span className="font-display text-xs font-semibold uppercase tracking-wider text-[#F1F5F9]">
              Synced Lyrics (.lrc / .srt)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`font-mono-tech rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                lyricsCues.length > 0
                  ? 'border-[#22D3EE]/35 bg-[#06B6D4]/10 text-[#22D3EE]'
                  : 'border-[rgba(56,189,248,0.14)] bg-[#050811] text-[#94A3B8]'
              }`}
            >
              {lyricsCues.length} {lyricsCues.length === 1 ? 'cue' : 'cues'}
            </span>

            {lyricsText.length > 0 && (
              <button
                type="button"
                disabled={isRendering}
                onClick={() => setConfig({ lyricsText: '' })}
                className="inline-flex items-center gap-1 rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#050811] px-2 py-0.5 text-[11px] font-medium text-[#94A3B8] transition hover:border-red-400/50 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            ref={lyricsInputRef}
            type="file"
            accept=".lrc,.srt,.txt"
            disabled={isRendering}
            aria-label="Upload lyrics file"
            onChange={(event) => {
              void handleLyricsFileChange(event);
            }}
            className="hidden"
          />
          <button
            type="button"
            disabled={isRendering}
            onClick={() => lyricsInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#050811] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] transition hover:border-[#22D3EE]/60 hover:text-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Upload className="h-3.5 w-3.5 text-[#22D3EE]" />
            <span>Upload .lrc / .srt</span>
          </button>

          <div
            role="group"
            aria-label="Lyrics position"
            className="inline-flex rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#050811] p-0.5"
          >
            {LYRICS_POSITION_OPTIONS.map((pos) => {
              const active = lyricsPosition === pos;
              return (
                <button
                  key={pos}
                  type="button"
                  disabled={isRendering}
                  aria-pressed={active}
                  onClick={() => setConfig({ lyricsPosition: pos })}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    active
                      ? 'bg-[#2563EB]/25 text-[#22D3EE]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {pos}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor={lyricsTextareaId} className="sr-only">
            Synced lyrics (.lrc or .srt)
          </label>
          <textarea
            id={lyricsTextareaId}
            aria-label="Synced lyrics (.lrc or .srt)"
            rows={4}
            disabled={isRendering}
            value={lyricsText}
            onChange={(e) => setConfig({ lyricsText: e.target.value })}
            placeholder={'[00:05.00] Paste .lrc or .srt lyrics here...\n[00:10.00] Auto-synced to your Nightcore speed'}
            className="font-mono-tech w-full resize-y rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#050811] px-3 py-2 text-xs leading-relaxed text-[#F1F5F9] placeholder-[#94A3B8]/50 outline-none focus:border-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-50"
          />
        </div>

        <label
          htmlFor={lyricsSyncId}
          className="flex cursor-pointer items-center justify-between rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#050811]/70 px-3 py-2 text-xs"
        >
          <div>
            <div className="font-medium text-[#F1F5F9]">Auto-Sync to Nightcore Speed</div>
            <div className="text-[11px] text-[#94A3B8]">
              Scale cue timestamps with current playback speed
            </div>
          </div>
          <input
            id={lyricsSyncId}
            type="checkbox"
            disabled={isRendering}
            checked={lyricsSyncToSpeed}
            onChange={(e) => setConfig({ lyricsSyncToSpeed: e.target.checked })}
            className="h-4 w-4 accent-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-50"
          />
        </label>

        <StudioSlider
          label="Timing Offset"
          ariaLabel="Lyrics timing offset"
          value={lyricsOffsetSec}
          min={-5}
          max={5}
          step={0.1}
          disabled={isRendering}
          displayValue={formattedLyricsOffset}
          onChange={(value) => setConfig({ lyricsOffsetSec: value })}
        />
      </div>

      {/* Channel Logo / Watermark Overlay */}
      <div className="space-y-3 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#111B30] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-[#F1F5F9]">
            <ImagePlus className="h-3.5 w-3.5 text-[#22D3EE]" />
            <span>Channel Logo / Watermark</span>
          </div>

          <input
            ref={watermarkInputRef}
            type="file"
            accept="image/png,image/webp,image/jpeg,image/svg+xml"
            aria-label="Upload channel logo watermark"
            onChange={handleWatermarkFileChange}
            className="hidden"
          />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isRendering}
              onClick={() => watermarkInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(56,189,248,0.2)] bg-[#050811] px-2.5 py-1.5 text-[11px] font-medium text-[#22D3EE] transition hover:border-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Upload className="h-3 w-3" />
              <span>{watermarkUrl ? 'Replace' : 'Upload Logo'}</span>
            </button>

            {watermarkUrl && (
              <button
                type="button"
                disabled={isRendering}
                onClick={() => setWatermark(null)}
                aria-label="Remove channel logo"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[rgba(56,189,248,0.18)] bg-[#050811] text-[#94A3B8] transition hover:border-red-400/50 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {watermarkUrl && (
          <div className="flex items-center gap-3 rounded-lg border border-[rgba(56,189,248,0.12)] bg-[#050811]/70 px-3 py-2">
            <img
              src={watermarkUrl}
              alt="Channel watermark preview"
              className="h-8 w-8 rounded object-contain"
            />
            <span className="text-[11px] text-[#94A3B8]">
              Active overlay · {WATERMARK_POSITION_OPTIONS.find((p) => p.value === watermarkPosition)?.label}
            </span>
          </div>
        )}

        <div>
          <span className="mb-1.5 block text-[11px] text-[#94A3B8]">Corner Position</span>
          <div
            role="group"
            aria-label="Watermark position"
            className="grid grid-cols-4 gap-1.5 rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#050811] p-1"
          >
            {WATERMARK_POSITION_OPTIONS.map((opt) => {
              const active = watermarkPosition === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isRendering}
                  aria-label={opt.label}
                  aria-pressed={active}
                  onClick={() => setConfig({ watermarkPosition: opt.value })}
                  className={`font-mono-tech rounded-md px-2 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                    active
                      ? 'bg-[#2563EB]/25 text-[#22D3EE]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        <StudioSlider
          label="Logo Opacity"
          ariaLabel="Watermark opacity"
          value={watermarkOpacity}
          min={10}
          max={100}
          step={5}
          disabled={isRendering}
          displayValue={`${Math.round(watermarkOpacity)}%`}
          onChange={(value) => setConfig({ watermarkOpacity: value })}
        />

        <StudioSlider
          label="Logo Size"
          ariaLabel="Watermark size"
          value={watermarkSizePercent}
          min={5}
          max={25}
          step={1}
          disabled={isRendering}
          displayValue={`${Math.round(watermarkSizePercent)}%`}
          onChange={(value) => setConfig({ watermarkSizePercent: value })}
        />
      </div>

      {/* Save to Library Checkbox */}
      <label
        htmlFor={libraryCheckboxId}
        className="flex cursor-pointer items-center justify-between rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-3.5 py-2.5 text-xs"
      >
        <div>
          <div className="font-medium text-[#F1F5F9]">Save to My Library</div>
          <div className="text-[11px] text-[#94A3B8]">
            Keep the rendered video inside local studio storage
          </div>
        </div>
        <input
          id={libraryCheckboxId}
          type="checkbox"
          disabled={isRendering}
          checked={saveToLibrary}
          onChange={(e) => onToggleSaveToLibrary(e.target.checked)}
          className="h-4 w-4 accent-[#22D3EE]"
        />
      </label>

      {/* Cancelable Render Progress Bar */}
      {isRendering && (
        <div
          className="space-y-2.5 rounded-xl border border-[#22D3EE]/30 bg-[#111B30] p-3.5"
          aria-live="polite"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#F1F5F9]">{getRenderStageLabel(renderStage)}</span>
            <div className="font-mono-tech flex items-center gap-2 text-[#22D3EE]">
              {estimatedRemainingSeconds !== null && estimatedRemainingSeconds > 0 && (
                <span className="text-[11px] text-[#94A3B8]">
                  ~{Math.ceil(estimatedRemainingSeconds)}s left
                </span>
              )}
              <span className="font-semibold">{progressPercent}%</span>
            </div>
          </div>

          <div
            role="progressbar"
            aria-label="Video render progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            className="h-2 w-full overflow-hidden rounded-full bg-[#050811]"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#22D3EE] transition-all duration-150"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onCancelRender}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-200 transition hover:bg-red-500/20"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Cancel Render</span>
            </button>
          </div>
        </div>
      )}

      {/* Error Banner */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-950/35 px-3.5 py-2.5 text-xs text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Primary Render Video Action */}
      <button
        type="button"
        disabled={!hasAudio || isRendering}
        onClick={onRenderVideo}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-5 py-3 text-sm font-semibold text-[#F1F5F9] shadow-[0_0_22px_rgba(37,99,235,0.35)] transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
      >
        {isRendering ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Rendering Video…</span>
          </>
        ) : (
          <>
            <Film className="h-4 w-4" />
            <span>Render Video</span>
          </>
        )}
      </button>
    </aside>
  );
}
