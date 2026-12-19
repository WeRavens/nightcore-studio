import { useEffect, useRef, useState } from 'react';
import { getAudioEngine } from '../../audio/hybridAudioEngine';
import { useAudioStore } from '../../stores/audioStore';

const FLOOR_DB = -60;
const PEAK_HOLD_MS = 1200;
const PEAK_DECAY_DB_PER_SEC = 24;
const CLIP_LATCH_MS = 2000;

function dbToPercent(db: number): number {
  if (!Number.isFinite(db) || db <= FLOOR_DB) {
    return 0;
  }
  return Math.min(100, Math.max(0, ((db - FLOOR_DB) / (0 - FLOOR_DB)) * 100));
}

function formatDbLabel(db: number): string {
  if (!Number.isFinite(db) || db <= FLOOR_DB + 0.5) {
    return '-∞ dB';
  }
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

interface MeterSnapshot {
  leftPeakDb: number;
  rightPeakDb: number;
  rmsDb: number;
  holdLeftDb: number;
  holdRightDb: number;
  clipping: boolean;
}

const IDLE_SNAPSHOT: MeterSnapshot = {
  leftPeakDb: FLOOR_DB,
  rightPeakDb: FLOOR_DB,
  rmsDb: FLOOR_DB,
  holdLeftDb: FLOOR_DB,
  holdRightDb: FLOOR_DB,
  clipping: false,
};

/**
 * Real-time post-limiter stereo Peak (L/R) & RMS output meter with peak-hold ticks
 * and clipping indicator, polling via `requestAnimationFrame` only while playing.
 */
export function MasterOutputMeter({ className = '' }: { className?: string }) {
  const isPlaying = useAudioStore((state) => state.isPlaying);
  const [levels, setLevels] = useState<MeterSnapshot>(IDLE_SNAPSHOT);

  const holdRef = useRef({
    leftDb: FLOOR_DB,
    rightDb: FLOOR_DB,
    leftAt: 0,
    rightAt: 0,
    clipUntil: 0,
    lastFrameMs: 0,
  });

  useEffect(() => {
    if (!isPlaying) {
      holdRef.current = {
        leftDb: FLOOR_DB,
        rightDb: FLOOR_DB,
        leftAt: 0,
        rightAt: 0,
        clipUntil: 0,
        lastFrameMs: 0,
      };
      setLevels(IDLE_SNAPSHOT);
      return;
    }

    let rafId: number | null = null;
    let disposed = false;

    const tick = (nowMs: number) => {
      if (disposed) {
        return;
      }

      const raw = getAudioEngine().getOutputLevels();
      const hold = holdRef.current;
      const dtSec =
        hold.lastFrameMs > 0 ? Math.min(0.2, Math.max(0, (nowMs - hold.lastFrameMs) / 1000)) : 0;
      hold.lastFrameMs = nowMs;
      const decayDb = PEAK_DECAY_DB_PER_SEC * dtSec;

      if (raw.leftPeakDb >= hold.leftDb) {
        hold.leftDb = raw.leftPeakDb;
        hold.leftAt = nowMs;
      } else if (nowMs - hold.leftAt > PEAK_HOLD_MS) {
        hold.leftDb = Math.max(raw.leftPeakDb, hold.leftDb - decayDb);
      }

      if (raw.rightPeakDb >= hold.rightDb) {
        hold.rightDb = raw.rightPeakDb;
        hold.rightAt = nowMs;
      } else if (nowMs - hold.rightAt > PEAK_HOLD_MS) {
        hold.rightDb = Math.max(raw.rightPeakDb, hold.rightDb - decayDb);
      }

      if (raw.clipping) {
        hold.clipUntil = nowMs + CLIP_LATCH_MS;
      }
      const clippingLatched = raw.clipping || nowMs < hold.clipUntil;

      setLevels({
        leftPeakDb: raw.leftPeakDb,
        rightPeakDb: raw.rightPeakDb,
        rmsDb: raw.rmsDb,
        holdLeftDb: hold.leftDb,
        holdRightDb: hold.rightDb,
        clipping: clippingLatched,
      });

      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(tick);
    } else {
      tick(0);
    }

    return () => {
      disposed = true;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
    };
  }, [isPlaying]);

  const peakMaxDb = Math.max(levels.leftPeakDb, levels.rightPeakDb);
  const leftPct = dbToPercent(levels.leftPeakDb);
  const rightPct = dbToPercent(levels.rightPeakDb);
  const holdLeftPct = dbToPercent(levels.holdLeftDb);
  const holdRightPct = dbToPercent(levels.holdRightDb);

  return (
    <div
      role="meter"
      aria-label="Master stereo output level"
      aria-valuemin={FLOOR_DB}
      aria-valuemax={0}
      aria-valuenow={Math.round(Math.min(0, Math.max(FLOOR_DB, peakMaxDb)))}
      aria-valuetext={formatDbLabel(peakMaxDb)}
      className={`space-y-2 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#050811]/80 px-3.5 py-2.5 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-medium uppercase tracking-wider text-[#94A3B8]">
            Master Output
          </span>
          {levels.clipping && (
            <span
              data-testid="meter-clip-badge"
              className="font-mono-tech rounded border border-red-400/60 bg-red-500/20 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-red-300"
            >
              CLIP
            </span>
          )}
        </div>

        <div className="font-mono-tech flex items-center gap-3 text-[11px]">
          <span className="text-[#94A3B8]">
            Peak{' '}
            <span className={levels.clipping ? 'font-semibold text-red-300' : 'text-[#22D3EE]'}>
              {formatDbLabel(peakMaxDb)}
            </span>
          </span>
          <span className="text-[#94A3B8]">
            RMS <span className="text-[#F1F5F9]">{formatDbLabel(levels.rmsDb)}</span>
          </span>
        </div>
      </div>

      {/* Stereo L / R Meter Bars */}
      <div className="space-y-1.5">
        {([
          { label: 'L', pct: leftPct, holdPct: holdLeftPct },
          { label: 'R', pct: rightPct, holdPct: holdRightPct },
        ] as const).map((channel) => (
          <div key={channel.label} className="grid grid-cols-[14px_1fr] items-center gap-2">
            <span className="font-mono-tech text-[10px] font-semibold text-[#94A3B8]">
              {channel.label}
            </span>
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-[#111B30]">
              <div
                className="h-full w-full origin-left rounded-full"
                style={{
                  transform: `scaleX(${(channel.pct / 100).toFixed(3)})`,
                  background:
                    'linear-gradient(to right, #2563EB 0%, #22D3EE 70%, #F59E0B 90%, #EF4444 100%)',
                }}
              />
              {channel.holdPct > 1 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 w-0.5 bg-[#F1F5F9]/85"
                  style={{ left: `${Math.min(99, channel.holdPct)}%` }}
                />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
