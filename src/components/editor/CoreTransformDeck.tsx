import { useRef } from 'react';
import { Activity, Link2, Redo2, RotateCcw, Undo2, Unlink2, Zap } from 'lucide-react';
import { transposeMusicalKey } from '../../audio/keyDetector';
import {
  computeTransformedBpm,
  recommendNightcoreSpeed,
} from '../../audio/math';
import {
  computeTapTempoBpm,
  MAX_MANUAL_BPM,
  MAX_TAP_SAMPLES,
  MIN_MANUAL_BPM,
  TAP_RESET_GAP_MS,
} from '../../audio/tapTempo';
import { useAudioStore } from '../../stores/audioStore';
import { useEditorStore } from '../../stores/editorStore';
import { useUiStore } from '../../stores/uiStore';
import { formatSignedNumber, formatSpeed } from '../layout/studioFormatters';
import { StudioSlider } from './StudioSlider';

export interface CoreTransformDeckProps {
  className?: string;
}

/**
 * Core Nightcore Speed/Pitch transformation rack with Classic Varispeed Link toggle
 * (`playbackRate`) vs Independent SoundTouch DSP mode and Auto Nightcore BPM recommendation.
 */
export function CoreTransformDeck({ className = '' }: CoreTransformDeckProps) {
  const params = useEditorStore((state) => state.params);
  const setSpeed = useEditorStore((state) => state.setSpeed);
  const setPitch = useEditorStore((state) => state.setPitch);
  const toggleLink = useEditorStore((state) => state.toggleLink);
  const canUndo = useEditorStore((state) => state.canUndo);
  const canRedo = useEditorStore((state) => state.canRedo);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);

  const originalBpm = useAudioStore((state) => state.originalBpm);
  const originalKey = useAudioStore((state) => state.originalKey);
  const originalDetectedBpm = useAudioStore((state) => state.originalDetectedBpm);
  const isBpmDetecting = useAudioStore((state) => state.isBpmDetecting);
  const isBpmManual = useAudioStore((state) => state.isBpmManual);
  const setManualBpm = useAudioStore((state) => state.setManualBpm);
  const resetDetectedBpm = useAudioStore((state) => state.resetDetectedBpm);
  const addToast = useUiStore((state) => state.addToast);

  const tapTimestampsRef = useRef<number[]>([]);

  const handleTapTempo = () => {
    const now = Date.now();
    const prev = tapTimestampsRef.current;
    if (prev.length > 0 && now - prev[prev.length - 1] > TAP_RESET_GAP_MS) {
      tapTimestampsRef.current = [now];
      return;
    }
    const next = [...prev, now].slice(-MAX_TAP_SAMPLES);
    tapTimestampsRef.current = next;
    const computed = computeTapTempoBpm(next);
    if (computed !== null) {
      setManualBpm(computed);
    }
  };

  const canHalveBpm = originalBpm !== null && Math.round(originalBpm / 2) >= MIN_MANUAL_BPM;
  const canDoubleBpm = originalBpm !== null && Math.round(originalBpm * 2) <= MAX_MANUAL_BPM;

  const transformedBpm = computeTransformedBpm(originalBpm, params.speed);
  const transposedKey = originalKey
    ? transposeMusicalKey(originalKey, params.pitchSemitones)
    : null;
  const recommendedSpeed = recommendNightcoreSpeed(originalBpm);
  const recommendedBpm = computeTransformedBpm(originalBpm, recommendedSpeed);

  const handleAutoNightcoreBpm = () => {
    setSpeed(recommendedSpeed);
    const nextBpm = computeTransformedBpm(originalBpm, recommendedSpeed);
    addToast(
      nextBpm !== null
        ? `Auto Nightcore BPM set speed to ${formatSpeed(recommendedSpeed)} (${nextBpm} BPM).`
        : `Auto Nightcore BPM set speed to ${formatSpeed(recommendedSpeed)}.`,
      'success',
    );
  };

  return (
    <section
      aria-label="Core transform controls"
      className={`rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5 ${className}`.trim()}
    >
      {/* Header & Link Toggle */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight text-[#F1F5F9]">
            Core Transform
          </h2>
          <p className="text-[11px] text-[#94A3B8]">
            {params.linked
              ? 'Classic Varispeed · Pitch follows speed'
              : 'Independent DSP · SoundTouch time/pitch'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] text-[#94A3B8] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={!canRedo}
            onClick={redo}
            aria-label="Redo"
            title="Redo (Ctrl+Y)"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] text-[#94A3B8] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            aria-pressed={params.linked}
            onClick={toggleLink}
            title={
              params.linked
                ? 'Linked (Classic Varispeed) — click to unlink Speed & Pitch'
                : 'Unlinked (Independent) — click to link Speed & Pitch'
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] ${
              params.linked
                ? 'border-[#22D3EE]/60 bg-[#2563EB]/20 text-[#22D3EE] shadow-[0_0_16px_rgba(37,99,235,0.2)]'
                : 'border-[rgba(56,189,248,0.18)] bg-[#111B30] text-[#94A3B8] hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]'
            }`}
          >
            {params.linked ? (
              <Link2 className="h-3.5 w-3.5" />
            ) : (
              <Unlink2 className="h-3.5 w-3.5" />
            )}
            <span>{params.linked ? 'Linked' : 'Unlinked'}</span>
          </button>
        </div>
      </div>

      {/* Speed & Pitch Sliders */}
      <div className="space-y-4 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#111B30] p-4">
        <StudioSlider
          label="Speed"
          sublabel="0.50× – 2.00×"
          value={params.speed}
          min={0.5}
          max={2.0}
          step={0.01}
          displayValue={formatSpeed(params.speed)}
          onChange={setSpeed}
        />

        <StudioSlider
          label="Pitch"
          sublabel="-12.0 – +12.0 st"
          value={params.pitchSemitones}
          min={-12}
          max={12}
          step={0.1}
          displayValue={formatSignedNumber(params.pitchSemitones, 2, 'st')}
          onChange={setPitch}
        />
      </div>

      {/* Smart Beat Detection & Auto Nightcore BPM */}
      <div className="mt-4 space-y-2.5 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30]/75 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
              <Activity className="h-3.5 w-3.5 text-[#22D3EE]" />
              <span>Smart Beat Detection</span>
              {isBpmManual && (
                <span className="font-mono-tech rounded border border-[#22D3EE]/35 bg-[#06B6D4]/15 px-1.5 py-0.5 text-[9px] font-semibold text-[#22D3EE]">
                  Manual
                </span>
              )}
            </div>
            <div className="font-mono-tech text-xs text-[#F1F5F9]">
              {isBpmDetecting ? (
                <span className="text-[#94A3B8]">Analyzing beat grid…</span>
              ) : originalBpm !== null && transformedBpm !== null ? (
                <span>
                  <span className="text-[#94A3B8]">{originalBpm} BPM</span>
                  <span className="mx-1.5 text-[#3B82F6]">→</span>
                  <span className="font-semibold text-[#22D3EE]">
                    {transformedBpm} BPM
                  </span>
                </span>
              ) : (
                <span className="text-[#94A3B8]">
                  -- BPM (defaults to {formatSpeed(recommendedSpeed)})
                </span>
              )}
            </div>
            {originalKey && transposedKey && (
              <div
                data-testid="core-key-readout"
                className="font-mono-tech text-[11px] text-[#94A3B8]"
              >
                Key:{' '}
                <span className="text-[#F1F5F9]">
                  {originalKey.shortLabel} ({originalKey.camelot})
                </span>
                {transposedKey.semitoneShift !== 0 && (
                  <>
                    <span className="mx-1 text-[#3B82F6]">→</span>
                    <span className="font-semibold text-[#22D3EE]">
                      {transposedKey.key.shortLabel} ({transposedKey.key.camelot})
                    </span>
                  </>
                )}
                {transposedKey.centsRemainder !== 0 && (
                  <span className="ml-1 text-[10px] text-[#94A3B8]">
                    {transposedKey.centsRemainder > 0 ? '+' : ''}
                    {transposedKey.centsRemainder}¢
                  </span>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleAutoNightcoreBpm}
            title={
              recommendedBpm !== null
                ? `Recommended ${formatSpeed(recommendedSpeed)} (${recommendedBpm} BPM)`
                : `Recommended ${formatSpeed(recommendedSpeed)}`
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-3.5 py-2 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.3)] transition hover:brightness-110 active:scale-[0.99]"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Auto Nightcore BPM</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-[rgba(56,189,248,0.1)] pt-2">
          <button
            type="button"
            disabled={!canHalveBpm}
            onClick={() => originalBpm !== null && setManualBpm(Math.round(originalBpm / 2))}
            aria-label="Halve BPM"
            title="Halve detected BPM (÷2)"
            className="font-mono-tech rounded-lg border border-[rgba(56,189,248,0.16)] bg-[#050811] px-2.5 py-1 text-[11px] font-medium text-[#94A3B8] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-40"
          >
            ÷2
          </button>
          <button
            type="button"
            disabled={!canDoubleBpm}
            onClick={() => originalBpm !== null && setManualBpm(Math.round(originalBpm * 2))}
            aria-label="Double BPM"
            title="Double detected BPM (×2)"
            className="font-mono-tech rounded-lg border border-[rgba(56,189,248,0.16)] bg-[#050811] px-2.5 py-1 text-[11px] font-medium text-[#94A3B8] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-40"
          >
            ×2
          </button>
          <button
            type="button"
            onClick={handleTapTempo}
            aria-label="Tap tempo"
            title="Tap repeatedly to set BPM manually"
            className="rounded-lg border border-[rgba(56,189,248,0.2)] bg-[#050811] px-3 py-1 text-[11px] font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15 active:scale-95"
          >
            Tap
          </button>
          {isBpmManual && originalDetectedBpm !== null && (
            <button
              type="button"
              onClick={resetDetectedBpm}
              aria-label="Reset detected BPM"
              title={`Restore detected ${originalDetectedBpm} BPM`}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-transparent px-2 py-1 text-[11px] text-[#94A3B8] transition hover:border-[rgba(56,189,248,0.16)] hover:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset ({originalDetectedBpm})</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
