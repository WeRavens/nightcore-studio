import { useId } from 'react';

export interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue: string;
  onChange: (value: number) => void;
  ariaLabel?: string;
  sublabel?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Accessible range slider styled for NIGHTCORE STUDIO with Electric Blue to Cyan
 * progress fill and `JetBrains Mono` parameter readout.
 */
export function StudioSlider({
  label,
  value,
  min,
  max,
  step,
  displayValue,
  onChange,
  ariaLabel,
  sublabel,
  disabled = false,
  className = '',
}: StudioSliderProps) {
  const inputId = useId();
  const span = max - min;
  const percent =
    span > 0 ? Math.min(100, Math.max(0, ((value - min) / span) * 100)) : 0;

  return (
    <div className={`space-y-1.5 ${className}`.trim()}>
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={inputId}
          className="flex items-baseline gap-1.5 text-xs font-medium text-[#F1F5F9]"
        >
          <span>{label}</span>
          {sublabel && (
            <span className="font-mono-tech text-[10px] text-[#94A3B8]">
              {sublabel}
            </span>
          )}
        </label>
        <span className="font-mono-tech text-xs font-semibold text-[#22D3EE]">
          {displayValue}
        </span>
      </div>

      <input
        id={inputId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{
          background: `linear-gradient(to right, #2563EB 0%, #22D3EE ${percent}%, rgba(148, 163, 184, 0.22) ${percent}%, rgba(148, 163, 184, 0.22) 100%)`,
        }}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full accent-[#22D3EE] outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]/60 disabled:cursor-not-allowed disabled:opacity-45"
      />
    </div>
  );
}
