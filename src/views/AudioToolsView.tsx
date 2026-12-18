import {
  Clock,
  Cpu,
  Gauge,
  Layers,
  Mic2,
  Repeat2,
  Scissors,
  Sliders,
  type LucideIcon,
} from 'lucide-react';
import { useUiStore } from '../stores/uiStore';

interface UpcomingTool {
  id: string;
  name: string;
  description: string;
  icon: LucideIcon;
  tag: string;
}

const UPCOMING_AUDIO_TOOLS: ReadonlyArray<UpcomingTool> = [
  {
    id: 'stem-separation',
    name: 'AI Stem Separation',
    description:
      'Isolate vocals, drums, bass, and harmonic stems locally so you can pitch-shift vocals without artifacts.',
    icon: Layers,
    tag: 'WebGPU / ONNX',
  },
  {
    id: 'batch-processor',
    name: 'Batch Nightcore Processor',
    description:
      'Queue an entire folder of tracks with shared BPM targets, preset chains, and unattended MP3/WAV export.',
    icon: Repeat2,
    tag: 'Workflow Queue',
  },
  {
    id: 'formant-control',
    name: 'Formant Preservation Engine',
    description:
      'Decouple vocal timbre from pitch shifts to dial in natural anime-style highs without thin chipmunk resonance.',
    icon: Mic2,
    tag: 'DSP Worklet',
  },
  {
    id: 'key-matcher',
    name: 'Auto Key & Harmonic Match',
    description:
      'Detect musical key and Camelot notation after speed shifts for seamless DJ mixes and mashup prep.',
    icon: Cpu,
    tag: 'Music Analysis',
  },
  {
    id: 'loudness-suite',
    name: 'Loudness & Mastering Suite',
    description:
      'Integrated LUFS metering, stereo width shaping, and true-peak limiting tuned for streaming uploads.',
    icon: Gauge,
    tag: 'Mastering',
  },
  {
    id: 'loop-slicer',
    name: 'Beat-Grid Loop & Drop Slicer',
    description:
      'Snap edit markers to detected BPM bars for clean intro edits, build-up risers, and loop transitions.',
    icon: Scissors,
    tag: 'Timeline Edit',
  },
];

/**
 * Preview roadmap for MVP 6 Advanced Audio Tools planned for v2,
 * clearly marked "Coming Soon" with quick return to the active Nightcore Editor.
 */
export function AudioToolsView() {
  const setRoute = useUiStore((state) => state.setRoute);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] p-6">
        <div className="max-w-2xl space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#22D3EE]/35 bg-[#06B6D4]/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
            <Clock className="h-3.5 w-3.5" />
            <span>Coming Soon · Studio v2 (MVP 6)</span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Audio Tools
          </h1>
          <p className="text-sm leading-relaxed text-[#94A3B8]">
            Next-generation local DSP and AI remix utilities scheduled for NIGHTCORE STUDIO v2.
            All real-time Speed, Pitch, 5-Band EQ, Reverb, Visualizer, and MP3/MP4 export tools
            are live now in the Nightcore Editor.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRoute('editor')}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110"
        >
          <Sliders className="h-4 w-4" />
          <span>Open Nightcore Editor</span>
        </button>
      </div>

      {/* Upcoming Tool Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {UPCOMING_AUDIO_TOOLS.map((tool) => {
          const Icon = tool.icon;
          return (
            <article
              key={tool.id}
              className="flex flex-col justify-between rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-5"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#22D3EE]/30 bg-[#2563EB]/15 text-[#22D3EE]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full border border-[#22D3EE]/35 bg-[#06B6D4]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#22D3EE]">
                    Coming Soon
                  </span>
                </div>

                <div>
                  <h2 className="font-display text-base font-semibold text-[#F1F5F9]">
                    {tool.name}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#94A3B8]">
                    {tool.description}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-[rgba(56,189,248,0.12)] pt-3 text-[11px]">
                <span className="font-mono-tech text-[#3B82F6]">{tool.tag}</span>
                <span className="text-[#94A3B8]">Planned for v2</span>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
