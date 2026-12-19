import { useId } from 'react';
import { Power, RotateCcw, Sliders } from 'lucide-react';
import { useEditorStore } from '../../stores/editorStore';
import { DEFAULT_EQ_FREQUENCIES } from '../../types/studio';
import { formatSignedNumber } from '../layout/studioFormatters';
import { MasterOutputMeter } from './MasterOutputMeter';
import { StudioSlider } from './StudioSlider';

export interface ToneAndEqDeckProps {
  className?: string;
}

const EQ_LABELS = ['60 Hz', '250 Hz', '1 kHz', '4 kHz', '12 kHz'] as const;

function formatDb(value: number): string {
  const decimals = Number.isInteger(value) ? 0 : 1;
  return formatSignedNumber(value, decimals, 'dB');
}

/**
 * Tone & Space DSP controls (Volume 0–150%, Bass 100 Hz, Treble 6000 Hz, Reverb Mix & Decay)
 * paired with the 5-Band Peaking Equalizer (60 / 250 / 1k / 4k / 12k Hz) + Bypass & Reset.
 */
export function ToneAndEqDeck({ className = '' }: ToneAndEqDeckProps) {
  const baseId = useId();

  const params = useEditorStore((state) => state.params);
  const setVolume = useEditorStore((state) => state.setVolume);
  const setBass = useEditorStore((state) => state.setBass);
  const setTreble = useEditorStore((state) => state.setTreble);
  const setReverbMix = useEditorStore((state) => state.setReverbMix);
  const setReverbDecay = useEditorStore((state) => state.setReverbDecay);
  const setStereoWidth = useEditorStore((state) => state.setStereoWidth);
  const setFormantShift = useEditorStore((state) => state.setFormantShift);
  const setEqBand = useEditorStore((state) => state.setEqBand);
  const toggleEqBypass = useEditorStore((state) => state.toggleEqBypass);
  const resetEq = useEditorStore((state) => state.resetEq);

  const isEqBypassed = !params.eqEnabled;
  const stereoWidth = params.stereoWidth ?? 100;
  const formantShift = params.formantShift ?? 0;

  const stereoWidthLabel =
    stereoWidth === 0
      ? 'Mono'
      : stereoWidth > 100
        ? `${Math.round(stereoWidth)}% Wide`
        : `${Math.round(stereoWidth)}%`;
  const formantLabel =
    formantShift === 0
      ? 'Natural'
      : formantShift > 0
        ? `+${Math.round(formantShift)} Bright`
        : `${Math.round(formantShift)} Deep`;

  return (
    <div className={`space-y-5 ${className}`.trim()}>
      {/* Tone & Space Card */}
      <section
        aria-label="Tone and space controls"
        className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold tracking-tight text-[#F1F5F9]">
              Tone &amp; Space
            </h2>
            <p className="text-[11px] text-[#94A3B8]">
              Master gain, shelving EQ, and stereo hall reverb
            </p>
          </div>
          <span className="font-mono-tech rounded-md border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-2 py-0.5 text-[10px] text-[#94A3B8]">
            Limiter -1.5 dB
          </span>
        </div>

        <div className="space-y-4 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#111B30] p-4">
          <MasterOutputMeter />

          <StudioSlider
            label="Volume"
            sublabel="0% – 150%"
            value={params.volume}
            min={0}
            max={150}
            step={1}
            displayValue={`${Math.round(params.volume)}%`}
            onChange={setVolume}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <StudioSlider
              label="Bass"
              sublabel="100 Hz"
              value={params.bassDb}
              min={-12}
              max={12}
              step={0.5}
              displayValue={formatDb(params.bassDb)}
              onChange={setBass}
            />
            <StudioSlider
              label="Treble"
              sublabel="6000 Hz"
              value={params.trebleDb}
              min={-12}
              max={12}
              step={0.5}
              displayValue={formatDb(params.trebleDb)}
              onChange={setTreble}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <StudioSlider
              label="Reverb Mix"
              sublabel="Wet/Dry"
              value={params.reverbMix}
              min={0}
              max={100}
              step={1}
              displayValue={`${Math.round(params.reverbMix)}%`}
              onChange={setReverbMix}
            />
            <StudioSlider
              label="Reverb Decay"
              sublabel={params.reverbMix === 0 ? 'Dry' : 'Hall Tail'}
              value={params.reverbDecay}
              min={1.5}
              max={3.8}
              step={0.1}
              displayValue={`${params.reverbDecay.toFixed(1)}s`}
              onChange={setReverbDecay}
            />
          </div>

          {/* Pro Audio Shaper: Stereo Width & Vocal Formant */}
          <div className="grid grid-cols-1 gap-4 border-t border-[rgba(56,189,248,0.1)] pt-3 sm:grid-cols-2">
            <StudioSlider
              label="Stereo Width"
              ariaLabel="Stereo Width"
              sublabel="Mid/Side"
              value={stereoWidth}
              min={0}
              max={200}
              step={5}
              displayValue={stereoWidthLabel}
              onChange={setStereoWidth}
            />
            <StudioSlider
              label="Vocal Formant"
              ariaLabel="Vocal Formant"
              sublabel="Character"
              value={formantShift}
              min={-100}
              max={100}
              step={5}
              displayValue={formantLabel}
              onChange={setFormantShift}
            />
          </div>
        </div>
      </section>

      {/* 5-Band Equalizer Card */}
      <section
        aria-label="5-Band Equalizer"
        className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-5"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#3B82F6]" />
            <div>
              <h2 className="font-display text-base font-semibold tracking-tight text-[#F1F5F9]">
                5-Band Equalizer
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                Peaking filters · -12 to +12 dB
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetEq}
              className="inline-flex items-center gap-1 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset Flat</span>
            </button>

            <button
              type="button"
              aria-pressed={isEqBypassed}
              onClick={toggleEqBypass}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] ${
                isEqBypassed
                  ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                  : 'border-[#22D3EE]/50 bg-[#06B6D4]/15 text-[#22D3EE]'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              <span>{isEqBypassed ? 'Bypassed' : 'Bypass'}</span>
            </button>
          </div>
        </div>

        <div
          className={`space-y-3 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#111B30] p-4 transition-opacity ${
            isEqBypassed ? 'opacity-55' : 'opacity-100'
          }`}
        >
          {DEFAULT_EQ_FREQUENCIES.map((freq, idx) => {
            const label = EQ_LABELS[idx] ?? `${freq} Hz`;
            const gain = params.eqBands[idx] ?? 0;
            const inputId = `${baseId}-eq-${freq}`;
            const normalized = ((gain + 12) / 24) * 100;

            return (
              <div key={freq} className="grid grid-cols-[54px_1fr_56px] items-center gap-3">
                <label
                  htmlFor={inputId}
                  className="font-mono-tech text-xs font-medium text-[#94A3B8]"
                >
                  {label}
                </label>

                <input
                  id={inputId}
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={gain}
                  aria-label={`EQ ${label}`}
                  onChange={(event) => setEqBand(idx, Number(event.target.value))}
                  style={{
                    background: `linear-gradient(to right, #2563EB 0%, #22D3EE ${normalized}%, rgba(148, 163, 184, 0.22) ${normalized}%, rgba(148, 163, 184, 0.22) 100%)`,
                  }}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full accent-[#22D3EE] outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]/60"
                />

                <span
                  className={`font-mono-tech text-right text-xs font-semibold ${
                    gain > 0
                      ? 'text-[#22D3EE]'
                      : gain < 0
                        ? 'text-[#3B82F6]'
                        : 'text-[#94A3B8]'
                  }`}
                >
                  {formatDb(gain)}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
