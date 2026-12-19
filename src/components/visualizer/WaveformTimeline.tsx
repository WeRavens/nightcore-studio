import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { Pause, Play, Repeat, RotateCcw, RotateCw, SkipBack, SkipForward, X } from 'lucide-react';
import {
  clampSourceTime,
  computeTransformedDuration,
  formatTimecode,
} from '../../audio/math';
import { useAudioStore } from '../../stores/audioStore';
import { useDeviceMusicStore } from '../../stores/deviceMusicStore';
import { useEditorStore } from '../../stores/editorStore';

export interface WaveformTimelineProps {
  className?: string;
}

const SVG_WIDTH = 800;
const SVG_HEIGHT = 72;
const FALLBACK_BAR_COUNT = 120;
const SEEK_STEP_SECONDS = 5;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Interactive waveform timeline with SVG peak bars, pointer click & drag scrubbing,
 * `JetBrains Mono` elapsed/transformed duration readouts, and transport controls.
 */
export function WaveformTimeline({ className = '' }: WaveformTimelineProps) {
  const rawId = useId();
  const gradientId = `waveform-grad-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const buffer = useAudioStore((state) => state.buffer);
  const peaks = useAudioStore((state) => state.peaks);
  const duration = useAudioStore((state) => state.duration);
  const currentTime = useAudioStore((state) => state.currentTime);
  const isPlaying = useAudioStore((state) => state.isPlaying);
  const isLooping = useAudioStore((state) => state.isLooping);
  const loopRegion = useAudioStore((state) => state.loopRegion);
  const loopMarkerA = useAudioStore((state) => state.loopMarkerA);
  const togglePlay = useAudioStore((state) => state.togglePlay);
  const seek = useAudioStore((state) => state.seek);
  const setLoop = useAudioStore((state) => state.setLoop);
  const setLoopMarkerA = useAudioStore((state) => state.setLoopMarkerA);
  const setLoopMarkerB = useAudioStore((state) => state.setLoopMarkerB);
  const clearLoopRegion = useAudioStore((state) => state.clearLoopRegion);

  const speed = useEditorStore((state) => state.params.speed);
  const abMode = useEditorStore((state) => state.abMode);

  const deviceTracksCount = useDeviceMusicStore((state) => state.tracks.length);
  const activeDeviceTrackId = useDeviceMusicStore((state) => state.activeTrackId);
  const playPrevDeviceTrack = useDeviceMusicStore((state) => state.playPrevTrack);
  const playNextDeviceTrack = useDeviceMusicStore((state) => state.playNextTrack);
  const hasDeviceQueue = deviceTracksCount > 1 && Boolean(activeDeviceTrackId);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const dragTimeRef = useRef<number | null>(null);

  const [dragTime, setDragTime] = useState<number | null>(null);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  const hasTrack = Boolean(buffer) || duration > 0;
  const effectiveSpeed = abMode === 'A' ? 1.0 : speed;
  const displaySourceTime = dragTime !== null ? dragTime : currentTime;

  const progress =
    hasTrack && duration > 0
      ? clampUnit(displaySourceTime / duration)
      : 0;
  const progressPercent = (progress * 100).toFixed(3);
  const playheadX = progress * SVG_WIDTH;

  const transformedElapsed = computeTransformedDuration(
    displaySourceTime,
    effectiveSpeed,
  );
  const transformedTotal = computeTransformedDuration(duration, effectiveSpeed);

  const barRects = useMemo(() => {
    const count =
      peaks.length > 0 ? peaks.length : FALLBACK_BAR_COUNT;
    const slotW = SVG_WIDTH / count;
    const barW = Math.max(1.6, slotW * 0.62);
    const offset = (slotW - barW) * 0.5;
    const centerY = SVG_HEIGHT / 2;
    const maxHalfH = SVG_HEIGHT * 0.44;

    const rects: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
    }> = [];

    for (let i = 0; i < count; i++) {
      const amp =
        peaks.length > 0
          ? clampUnit(peaks[i])
          : hasTrack
            ? 0.14
            : 0.06;
      const barH = Math.max(3, amp * maxHalfH * 2);
      rects.push({
        x: i * slotW + offset,
        y: centerY - barH / 2,
        width: barW,
        height: barH,
      });
    }

    return rects;
  }, [peaks, hasTrack]);

  const clientXToRatio = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) {
      return 0;
    }
    const rect = el.getBoundingClientRect();
    if (!Number.isFinite(rect.width) || rect.width <= 0) {
      return 0;
    }
    return clampUnit((clientX - rect.left) / rect.width);
  };

  const ratioToSourceTime = (ratio: number): number => {
    if (duration <= 0) {
      return 0;
    }
    return clampSourceTime(ratio * duration, duration);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!hasTrack || duration <= 0) {
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    const pointerId = event.pointerId ?? 0;
    const ratio = clientXToRatio(event.clientX);
    const targetTime = ratioToSourceTime(ratio);

    activePointerIdRef.current = pointerId;
    dragTimeRef.current = targetTime;
    setDragTime(targetTime);
    setHoverRatio(ratio);

    try {
      event.currentTarget.setPointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic pointer capture failures in non-browser tests.
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!hasTrack || duration <= 0) {
      return;
    }
    const pointerId = event.pointerId ?? 0;
    const ratio = clientXToRatio(event.clientX);
    setHoverRatio(ratio);

    if (activePointerIdRef.current === pointerId) {
      const targetTime = ratioToSourceTime(ratio);
      dragTimeRef.current = targetTime;
      setDragTime(targetTime);
    }
  };

  const finishScrub = (event: PointerEvent<HTMLDivElement>, commit: boolean) => {
    const pointerId = event.pointerId ?? 0;
    if (activePointerIdRef.current !== pointerId) {
      return;
    }

    const ratio = clientXToRatio(event.clientX);
    const resolvedTime =
      dragTimeRef.current !== null && ratio === 0 && !trackRef.current?.getBoundingClientRect().width
        ? dragTimeRef.current
        : ratioToSourceTime(ratio);

    activePointerIdRef.current = null;
    dragTimeRef.current = null;
    setDragTime(null);

    try {
      if (event.currentTarget.hasPointerCapture?.(pointerId)) {
        event.currentTarget.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore pointer capture release errors.
    }

    if (commit && hasTrack) {
      seek(resolvedTime);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!hasTrack || duration <= 0) {
      return;
    }
    const sourceStep = SEEK_STEP_SECONDS * effectiveSpeed;

    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        seek(clampSourceTime(currentTime - sourceStep, duration));
        break;
      case 'ArrowRight':
        event.preventDefault();
        seek(clampSourceTime(currentTime + sourceStep, duration));
        break;
      case 'Home':
        event.preventDefault();
        seek(0);
        break;
      case 'End':
        event.preventDefault();
        seek(duration);
        break;
      case ' ':
        event.preventDefault();
        void togglePlay();
        break;
    }
  };

  const handleStepSeek = (direction: -1 | 1) => {
    if (!hasTrack || duration <= 0) {
      return;
    }
    const delta = direction * SEEK_STEP_SECONDS * effectiveSpeed;
    seek(clampSourceTime(displaySourceTime + delta, duration));
  };

  const hoverTimeFormatted =
    hoverRatio !== null && hasTrack && duration > 0
      ? formatTimecode(
          computeTransformedDuration(ratioToSourceTime(hoverRatio), effectiveSpeed),
        )
      : null;

  return (
    <div
      className={`flex flex-col gap-3 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-4 ${className}`.trim()}
    >
      {/* Interactive SVG Waveform Scrubber */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={hasTrack ? 0 : -1}
        aria-label="Waveform timeline scrubber"
        aria-valuemin={0}
        aria-valuemax={Math.round(transformedTotal)}
        aria-valuenow={Math.round(transformedElapsed)}
        aria-valuetext={`${formatTimecode(transformedElapsed)} of ${formatTimecode(transformedTotal)}`}
        aria-disabled={!hasTrack}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishScrub(e, true)}
        onPointerCancel={(e) => finishScrub(e, false)}
        onPointerLeave={() => {
          if (activePointerIdRef.current === null) {
            setHoverRatio(null);
          }
        }}
        onKeyDown={handleKeyDown}
        className={`group relative h-20 w-full select-none overflow-hidden rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#050811] px-2 py-2 outline-none transition-colors focus-visible:border-[#22D3EE] ${
          hasTrack ? 'cursor-pointer touch-none' : 'cursor-not-allowed opacity-60'
        }`}
      >
        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          className="h-full w-full overflow-visible"
        >
          <defs>
            <linearGradient
              id={gradientId}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="0"
              x2={SVG_WIDTH}
              y2="0"
            >
              <stop offset="0%" stopColor="#2563EB" />
              <stop offset={`${progressPercent}%`} stopColor="#22D3EE" />
              <stop
                offset={`${progressPercent}%`}
                stopColor="rgba(148, 163, 184, 0.28)"
              />
              <stop offset="100%" stopColor="rgba(148, 163, 184, 0.28)" />
            </linearGradient>
          </defs>

          <line
            x1={0}
            y1={SVG_HEIGHT / 2}
            x2={SVG_WIDTH}
            y2={SVG_HEIGHT / 2}
            stroke="rgba(56, 189, 248, 0.10)"
            strokeWidth={1}
          />

          <g fill={`url(#${gradientId})`}>
            {barRects.map((rect, index) => (
              <rect
                key={index}
                x={rect.x}
                y={rect.y}
                width={rect.width}
                height={rect.height}
                rx={1}
              />
            ))}
          </g>

          {hasTrack && duration > 0 && loopRegion && (
            <g data-testid="waveform-loop-region" opacity={isLooping ? 1 : 0.45}>
              <rect
                x={clampUnit(loopRegion.startSec / duration) * SVG_WIDTH}
                y={0}
                width={
                  Math.max(
                    2,
                    clampUnit((loopRegion.endSec - loopRegion.startSec) / duration) * SVG_WIDTH,
                  )
                }
                height={SVG_HEIGHT}
                fill="rgba(6, 182, 212, 0.16)"
              />
              <line
                x1={clampUnit(loopRegion.startSec / duration) * SVG_WIDTH}
                y1={0}
                x2={clampUnit(loopRegion.startSec / duration) * SVG_WIDTH}
                y2={SVG_HEIGHT}
                stroke="#3B82F6"
                strokeWidth={2}
              />
              <line
                x1={clampUnit(loopRegion.endSec / duration) * SVG_WIDTH}
                y1={0}
                x2={clampUnit(loopRegion.endSec / duration) * SVG_WIDTH}
                y2={SVG_HEIGHT}
                stroke="#22D3EE"
                strokeWidth={2}
              />
            </g>
          )}

          {hasTrack && duration > 0 && !loopRegion && loopMarkerA !== null && (
            <line
              data-testid="waveform-marker-a"
              x1={clampUnit(loopMarkerA / duration) * SVG_WIDTH}
              y1={0}
              x2={clampUnit(loopMarkerA / duration) * SVG_WIDTH}
              y2={SVG_HEIGHT}
              stroke="#3B82F6"
              strokeWidth={2}
              strokeDasharray="4 3"
            />
          )}

          {hasTrack && (
            <g>
              <line
                x1={playheadX}
                y1={0}
                x2={playheadX}
                y2={SVG_HEIGHT}
                stroke="#22D3EE"
                strokeWidth={2}
              />
              <circle cx={playheadX} cy={4} r={3} fill="#22D3EE" />
            </g>
          )}
        </svg>

        {hoverRatio !== null && hoverTimeFormatted && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-1 w-px bg-[rgba(34,211,238,0.45)]"
              style={{ left: `${hoverRatio * 100}%` }}
            />
            <div
              aria-hidden="true"
              className="font-mono-tech pointer-events-none absolute top-1.5 -translate-x-1/2 rounded bg-[#111B30]/95 px-1.5 py-0.5 text-[11px] font-medium text-[#22D3EE] ring-1 ring-[rgba(56,189,248,0.22)]"
              style={{ left: `${Math.min(94, Math.max(6, hoverRatio * 100))}%` }}
            >
              {hoverTimeFormatted}
            </div>
          </>
        )}
      </div>

      {/* Transport Buttons & JetBrains Mono Timecode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleStepSeek(-1)}
            disabled={!hasTrack}
            aria-label="Seek back 5 seconds"
            title="Seek back 5s"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-2.5 text-xs font-medium text-[#F1F5F9] transition hover:border-[#38BDF8]/40 hover:bg-[#16233D] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span className="font-mono-tech">-5s</span>
          </button>

          {hasDeviceQueue && (
            <button
              type="button"
              onClick={() => void playPrevDeviceTrack()}
              aria-label="Previous device track"
              title="Previous track"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#F1F5F9] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE]"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void togglePlay()}
            disabled={!hasTrack}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause' : 'Play'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#06B6D4] text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.4)] transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 translate-x-[1px] fill-current" />
            )}
          </button>

          {hasDeviceQueue && (
            <button
              type="button"
              onClick={() => void playNextDeviceTrack()}
              aria-label="Next device track"
              title="Next track"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#F1F5F9] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE]"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => handleStepSeek(1)}
            disabled={!hasTrack}
            aria-label="Seek forward 5 seconds"
            title="Seek forward 5s"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-2.5 text-xs font-medium text-[#F1F5F9] transition hover:border-[#38BDF8]/40 hover:bg-[#16233D] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="font-mono-tech">+5s</span>
            <RotateCw className="h-3.5 w-3.5 text-[#38BDF8]" />
          </button>

          <button
            type="button"
            onClick={() => setLoop(!isLooping)}
            aria-label="Toggle loop"
            aria-pressed={isLooping}
            title={isLooping ? 'Loop enabled' : 'Loop disabled'}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
              isLooping
                ? 'border-[#22D3EE]/60 bg-[#06B6D4]/15 text-[#22D3EE] shadow-[0_0_12px_rgba(6,182,212,0.22)]'
                : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
            <span>Loop</span>
          </button>

          <div className="flex items-center gap-1" role="group" aria-label="A-B loop markers">
            <button
              type="button"
              disabled={!hasTrack}
              onClick={() => setLoopMarkerA()}
              aria-label="Set loop point A"
              title="Set A–B loop start ([)"
              className={`font-mono-tech inline-flex h-9 items-center rounded-lg border px-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                loopMarkerA !== null
                  ? 'border-[#3B82F6]/70 bg-[#2563EB]/20 text-[#60A5FA]'
                  : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]'
              }`}
            >
              A
            </button>
            <button
              type="button"
              disabled={!hasTrack}
              onClick={() => setLoopMarkerB()}
              aria-label="Set loop point B"
              title="Set A–B loop end (])"
              className={`font-mono-tech inline-flex h-9 items-center rounded-lg border px-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                loopRegion !== null
                  ? 'border-[#22D3EE]/70 bg-[#06B6D4]/20 text-[#22D3EE]'
                  : 'border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] hover:border-[#22D3EE]/50 hover:text-[#F1F5F9]'
              }`}
            >
              B
            </button>
            {(loopRegion !== null || loopMarkerA !== null) && (
              <button
                type="button"
                onClick={clearLoopRegion}
                aria-label="Clear A-B loop"
                title="Clear A–B loop markers"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] transition hover:border-red-400/45 hover:text-red-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Transformed Elapsed & Total Timecode */}
        <div className="flex items-center gap-2.5">
          {abMode === 'A' ? (
            <span className="font-mono-tech rounded-md border border-[rgba(56,189,248,0.22)] bg-[#111B30] px-2 py-0.5 text-[11px] font-medium text-[#94A3B8]">
              ORIG 1.00×
            </span>
          ) : (
            effectiveSpeed !== 1 && (
              <span className="font-mono-tech rounded-md border border-[#22D3EE]/30 bg-[#06B6D4]/10 px-2 py-0.5 text-[11px] font-medium text-[#22D3EE]">
                {effectiveSpeed.toFixed(2)}×
              </span>
            )
          )}
          <div className="font-mono-tech flex items-baseline gap-1 text-sm font-medium tracking-tight">
            <span data-testid="waveform-elapsed" className="text-[#F1F5F9]">
              {formatTimecode(transformedElapsed)}
            </span>
            <span className="text-[#94A3B8]/60">/</span>
            <span data-testid="waveform-total" className="text-[#94A3B8]">
              {formatTimecode(transformedTotal)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
