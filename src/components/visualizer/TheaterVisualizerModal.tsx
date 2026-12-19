import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { computeTransformedBpm } from '../../audio/math';
import { useAudioStore } from '../../stores/audioStore';
import { useEditorStore } from '../../stores/editorStore';
import { useUiStore } from '../../stores/uiStore';
import { useVideoMakerStore } from '../../stores/videoMakerStore';
import { useVisualizerStore } from '../../stores/visualizerStore';
import type { ParticleEffect, VisualizerMode } from '../../types/studio';
import { VisualizerCanvas } from './VisualizerCanvas';

const VISUALIZER_MODES: ReadonlyArray<{ id: VisualizerMode; label: string }> = [
  { id: 'spectrum', label: 'Spectrum' },
  { id: 'bars', label: 'Bars' },
  { id: 'circular', label: 'Circular' },
  { id: 'beat', label: 'Beat' },
  { id: 'waveform', label: 'Waveform' },
];

const PARTICLE_OPTIONS: ReadonlyArray<{ id: ParticleEffect; label: string }> = [
  { id: 'none', label: 'Off' },
  { id: 'rain', label: 'Rain' },
  { id: 'snow', label: 'Snow' },
  { id: 'sparks', label: 'Sparks' },
];

const HUD_HIDE_DELAY_MS = 3000;

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as HTMLElement;
  const tag = el.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

/**
 * Fullscreen-style Theater Visualizer overlay with auto-hiding HUD controls,
 * quick visualizer mode & particle selectors, and optional browser Fullscreen API toggle.
 */
export function TheaterVisualizerModal() {
  const isTheaterMode = useUiStore((state) => state.isTheaterMode);
  const setTheaterMode = useUiStore((state) => state.setTheaterMode);
  const projectName = useUiStore((state) => state.projectName);

  const fileName = useAudioStore((state) => state.fileName);
  const isPlaying = useAudioStore((state) => state.isPlaying);
  const originalBpm = useAudioStore((state) => state.originalBpm);
  const togglePlay = useAudioStore((state) => state.togglePlay);
  const hasAudio = useAudioStore((state) => Boolean(state.buffer));

  const speed = useEditorStore((state) => state.params.speed);
  const abMode = useEditorStore((state) => state.abMode);
  const toggleABMode = useEditorStore((state) => state.toggleABMode);

  const visualizerMode = useVisualizerStore((state) => state.config.mode);
  const setVisualizerMode = useVisualizerStore((state) => state.setMode);

  const defaultParticle = useVideoMakerStore((state) => state.config.particleEffect ?? 'none');
  const particleIntensity = useVideoMakerStore((state) => state.config.particleIntensity ?? 60);

  const [particleEffect, setParticleEffect] = useState<ParticleEffect>(defaultParticle);
  const [isHudVisible, setIsHudVisible] = useState(true);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const canUseFullscreen =
    typeof document !== 'undefined' &&
    typeof document.documentElement?.requestFullscreen === 'function';

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const revealHud = useCallback(() => {
    setIsHudVisible(true);
    clearHideTimer();
    if (useAudioStore.getState().isPlaying) {
      hideTimerRef.current = window.setTimeout(() => {
        setIsHudVisible(false);
      }, HUD_HIDE_DELAY_MS);
    }
  }, [clearHideTimer]);

  const exitTheater = useCallback(() => {
    if (
      typeof document !== 'undefined' &&
      document.fullscreenElement &&
      typeof document.exitFullscreen === 'function'
    ) {
      void document.exitFullscreen().catch(() => {});
    }
    setTheaterMode(false);
  }, [setTheaterMode]);

  useEffect(() => {
    setParticleEffect(defaultParticle);
  }, [defaultParticle]);

  useEffect(() => {
    if (!isPlaying) {
      clearHideTimer();
      setIsHudVisible(true);
      return;
    }
    revealHud();
    return clearHideTimer;
  }, [isPlaying, revealHud, clearHideTimer]);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const handleFullscreenChange = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!isTheaterMode) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      const ui = useUiStore.getState();
      if (ui.isExportModalOpen || ui.isShortcutsModalOpen) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      if (isEditableTarget(event.target) || isEditableTarget(activeEl)) {
        return;
      }
      if (event.key === 'Escape' || event.key.toLowerCase() === 'f') {
        event.preventDefault();
        exitTheater();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      clearHideTimer();
    };
  }, [isTheaterMode, exitTheater, clearHideTimer]);

  if (!isTheaterMode) {
    return null;
  }

  const transformedBpm = computeTransformedBpm(originalBpm, speed);
  const trackTitle =
    fileName?.trim() || (projectName && projectName !== 'Untitled Project' ? projectName : 'Nightcore Stage');

  const handleToggleFullscreen = () => {
    if (!canUseFullscreen || !containerRef.current) {
      return;
    }
    if (document.fullscreenElement) {
      if (typeof document.exitFullscreen === 'function') {
        void document.exitFullscreen().catch(() => {});
      }
    } else if (typeof containerRef.current.requestFullscreen === 'function') {
      void containerRef.current.requestFullscreen().catch(() => {});
    }
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Theater visualizer mode"
      onMouseMove={revealHud}
      onTouchStart={revealHud}
      onFocusCapture={revealHud}
      className="fixed inset-0 z-50 flex flex-col bg-[#050811] text-[#F1F5F9]"
    >
      <VisualizerCanvas
        className="h-full w-full rounded-none border-0 shadow-none"
        particleEffect={particleEffect}
        particleIntensity={particleIntensity}
      />

      {/* Top HUD */}
      <div
        data-testid="theater-hud-top"
        className={`safe-area-header pointer-events-auto fixed inset-x-0 top-0 flex flex-wrap items-center justify-between gap-3 bg-gradient-to-b from-[#050811]/90 via-[#050811]/55 to-transparent pr-[max(1.25rem,env(safe-area-inset-right))] pb-6 pl-[max(1.25rem,env(safe-area-inset-left))] transition-opacity duration-300 ${
          isHudVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <h2 className="font-display truncate text-base font-semibold text-[#F1F5F9] sm:text-lg">
              {trackTitle}
            </h2>
            <div className="font-mono-tech flex items-center gap-1.5 text-xs text-[#94A3B8]">
              <Activity className="h-3.5 w-3.5 text-[#22D3EE]" />
              {originalBpm !== null && transformedBpm !== null ? (
                <span>
                  {originalBpm} → <span className="font-semibold text-[#22D3EE]">{transformedBpm} BPM</span>
                </span>
              ) : (
                <span>Theater Stage</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canUseFullscreen && (
            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label={isBrowserFullscreen ? 'Exit browser fullscreen' : 'Enter browser fullscreen'}
              title={isBrowserFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[rgba(56,189,248,0.2)] bg-[#0B1222]/85 text-[#F1F5F9] backdrop-blur-sm transition hover:border-[#22D3EE] hover:text-[#22D3EE]"
            >
              {isBrowserFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={exitTheater}
            aria-label="Exit Theater Mode"
            title="Exit Theater Mode (Esc / F)"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.24)] bg-[#0B1222]/85 px-3 py-2 text-xs font-semibold text-[#F1F5F9] backdrop-blur-sm transition hover:border-[#22D3EE] hover:text-[#22D3EE]"
          >
            <X className="h-4 w-4" />
            <span>Exit</span>
          </button>
        </div>
      </div>

      {/* Bottom HUD */}
      <div
        data-testid="theater-hud-bottom"
        className={`fixed inset-x-0 bottom-0 flex flex-col gap-3 bg-gradient-to-t from-[#050811]/95 via-[#050811]/65 to-transparent pt-8 pr-[max(1.25rem,env(safe-area-inset-right))] pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] transition-opacity duration-300 sm:flex-row sm:items-center sm:justify-between ${
          isHudVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!hasAudio}
            onClick={() => void togglePlay()}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.4)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={toggleABMode}
            aria-pressed={abMode === 'B'}
            aria-label="Toggle A/B comparison"
            className={`font-mono-tech inline-flex h-10 items-center rounded-xl border px-3 text-xs font-semibold transition ${
              abMode === 'B'
                ? 'border-[#22D3EE]/60 bg-[#2563EB]/25 text-[#F1F5F9]'
                : 'border-amber-400/50 bg-amber-500/15 text-amber-200'
            }`}
          >
            {abMode === 'B' ? 'B · Nightcore' : 'A · Original'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Mode Switcher */}
          <div
            role="group"
            aria-label="Theater visualizer mode"
            className="flex flex-wrap items-center gap-1 rounded-xl border border-[rgba(56,189,248,0.16)] bg-[#0B1222]/85 p-1 backdrop-blur-sm"
          >
            {VISUALIZER_MODES.map((mode) => {
              const active = visualizerMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setVisualizerMode(mode.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-[#2563EB]/30 text-[#22D3EE] ring-1 ring-[#22D3EE]/40'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          {/* Particle Quick Toggle */}
          <div
            role="group"
            aria-label="Theater particle effects"
            className="flex items-center gap-1 rounded-xl border border-[rgba(56,189,248,0.16)] bg-[#0B1222]/85 p-1 backdrop-blur-sm"
          >
            <Sparkles className="mx-1.5 h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
            {PARTICLE_OPTIONS.map((option) => {
              const active = particleEffect === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setParticleEffect(option.id)}
                  className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-[#06B6D4]/25 text-[#22D3EE] ring-1 ring-[#22D3EE]/40'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
