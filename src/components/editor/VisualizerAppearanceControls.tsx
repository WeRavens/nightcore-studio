import { useRef, type ChangeEvent } from 'react';
import {
  Activity,
  AudioWaveform,
  BarChart3,
  CircleDot,
  ImagePlus,
  Sparkles,
  Trash2,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { useVisualizerStore } from '../../stores/visualizerStore';
import type { VisualizerColorScheme, VisualizerMode } from '../../types/studio';
import { StudioSlider } from './StudioSlider';

export interface VisualizerModeOption {
  id: VisualizerMode;
  label: string;
  title: string;
  icon: LucideIcon;
}

export const VISUALIZER_MODE_OPTIONS: ReadonlyArray<VisualizerModeOption> = [
  { id: 'spectrum', label: 'Spectrum', title: 'Spectrum Analyzer', icon: Waves },
  { id: 'bars', label: 'Bars', title: 'Frequency Bars', icon: BarChart3 },
  { id: 'circular', label: 'Circular', title: 'Circular Audio Visualizer', icon: CircleDot },
  { id: 'beat', label: 'Beat', title: 'Beat Visualization', icon: Activity },
  { id: 'waveform', label: 'Waveform', title: 'Audio Waveform', icon: AudioWaveform },
];

export const VISUALIZER_COLOR_OPTIONS: ReadonlyArray<{
  id: VisualizerColorScheme;
  label: string;
  gradientClass: string;
}> = [
  {
    id: 'electric-blue',
    label: 'Electric Blue',
    gradientClass: 'from-[#2563EB] to-[#3B82F6]',
  },
  {
    id: 'cyan-ice',
    label: 'Cyan Ice',
    gradientClass: 'from-[#06B6D4] to-[#22D3EE]',
  },
  {
    id: 'dual-glow',
    label: 'Dual Glow',
    gradientClass: 'from-[#2563EB] to-[#22D3EE]',
  },
];

export interface VisualizerModeBarProps {
  disabled?: boolean;
  className?: string;
}

/**
 * 5-mode visualizer selector pills synchronized with `useVisualizerStore`.
 */
export function VisualizerModeBar({
  disabled = false,
  className = '',
}: VisualizerModeBarProps) {
  const mode = useVisualizerStore((state) => state.config.mode);
  const setMode = useVisualizerStore((state) => state.setMode);

  return (
    <div
      role="group"
      aria-label="Visualizer mode"
      className={`flex flex-wrap items-center gap-1.5 ${className}`.trim()}
    >
      {VISUALIZER_MODE_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = mode === option.id;
        return (
          <button
            key={option.id}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            title={option.title}
            onClick={() => setMode(option.id)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45 ${
              active
                ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#22D3EE] shadow-[0_0_16px_rgba(37,99,235,0.22)]'
                : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface VisualizerBackdropControlsProps {
  disabled?: boolean;
  className?: string;
}

/**
 * Shared visualizer color scheme, cover artwork upload/clear, background dim/blur,
 * and beat-reactive zoom controls used by both Nightcore Editor and Video Maker.
 */
export function VisualizerBackdropControls({
  disabled = false,
  className = '',
}: VisualizerBackdropControlsProps) {
  const config = useVisualizerStore((state) => state.config);
  const setColorScheme = useVisualizerStore((state) => state.setColorScheme);
  const setDimPercent = useVisualizerStore((state) => state.setDimPercent);
  const setBlurPx = useVisualizerStore((state) => state.setBlurPx);
  const setBeatZoom = useVisualizerStore((state) => state.setBeatZoom);
  const setArtwork = useVisualizerStore((state) => state.setArtwork);

  const artworkInputRef = useRef<HTMLInputElement | null>(null);

  const handleArtworkChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      setArtwork(file);
    }
  };

  const hasArtwork = Boolean(config.artworkBlob || config.artworkUrl);

  return (
    <div className={`space-y-4 ${className}`.trim()}>
      {/* Color Scheme */}
      <div>
        <span className="mb-2 block text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
          Color Scheme
        </span>
        <div
          role="group"
          aria-label="Visualizer color scheme"
          className="grid grid-cols-3 gap-2"
        >
          {VISUALIZER_COLOR_OPTIONS.map((scheme) => {
            const active = config.colorScheme === scheme.id;
            return (
              <button
                key={scheme.id}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => setColorScheme(scheme.id)}
                className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                  active
                    ? 'border-[#22D3EE]/70 bg-[#2563EB]/20 text-[#F1F5F9]'
                    : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#3B82F6]/45 hover:text-[#F1F5F9]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-3 w-3 shrink-0 rounded-full bg-gradient-to-br ${scheme.gradientClass}`}
                />
                <span className="truncate">{scheme.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Artwork Upload + Beat-Reactive Zoom */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <input
            ref={artworkInputRef}
            type="file"
            accept="image/*"
            aria-label="Upload cover artwork"
            onChange={handleArtworkChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => artworkInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] transition hover:border-[#22D3EE]/60 hover:text-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <ImagePlus className="h-3.5 w-3.5 text-[#22D3EE]" />
            <span>{hasArtwork ? 'Replace Artwork' : 'Upload Artwork'}</span>
          </button>

          {hasArtwork && (
            <button
              type="button"
              disabled={disabled}
              aria-label="Clear artwork"
              onClick={() => setArtwork(null)}
              className="inline-flex items-center gap-1 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#050811]/70 px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-red-400/50 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={disabled}
          aria-pressed={config.beatZoom}
          onClick={() => setBeatZoom(!config.beatZoom)}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            config.beatZoom
              ? 'border-[#22D3EE]/60 bg-[#06B6D4]/15 text-[#22D3EE]'
              : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Beat-Reactive Zoom</span>
        </button>
      </div>

      {/* Dim & Blur Sliders */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StudioSlider
          label="Background Dim"
          value={Math.min(80, Math.max(0, config.dimPercent))}
          min={0}
          max={80}
          step={1}
          disabled={disabled}
          displayValue={`${Math.round(config.dimPercent)}%`}
          onChange={setDimPercent}
        />
        <StudioSlider
          label="Background Blur"
          value={Math.min(20, Math.max(0, config.blurPx))}
          min={0}
          max={20}
          step={1}
          disabled={disabled}
          displayValue={`${Math.round(config.blurPx)} px`}
          onChange={setBlurPx}
        />
      </div>
    </div>
  );
}
