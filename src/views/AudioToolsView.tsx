import { Suspense, lazy, useState } from 'react';
import { Gauge, Layers, Loader2, Scissors, Sliders, Sparkles, type LucideIcon } from 'lucide-react';
import { BatchProcessorPanel } from '../components/tools/BatchProcessorPanel';
import { LoudnessPanel } from '../components/tools/LoudnessPanel';
import { TrimFadePanel } from '../components/tools/TrimFadePanel';
import { useUiStore } from '../stores/uiStore';

const StemSeparatorPanel = lazy(() =>
  import('../components/tools/StemSeparatorPanel').then((mod) => ({
    default: mod.StemSeparatorPanel,
  })),
);

type AudioToolTabId = 'trim-fade' | 'loudness' | 'batch' | 'ai-stems';

interface AudioToolTab {
  id: AudioToolTabId;
  label: string;
  icon: LucideIcon;
  description: string;
}

const AUDIO_TOOL_TABS: ReadonlyArray<AudioToolTab> = [
  {
    id: 'trim-fade',
    label: 'Trim & Fade',
    icon: Scissors,
    description: 'Slice track boundaries with smooth cosine or linear fades.',
  },
  {
    id: 'loudness',
    label: 'Loudness Normalizer',
    icon: Gauge,
    description: 'Measure ITU-R BS.1770-4 LUFS and normalize with soft-knee limiting.',
  },
  {
    id: 'batch',
    label: 'Batch Nightcore',
    icon: Layers,
    description: 'Queue multiple tracks sequentially with auto-BPM and ZIP download.',
  },
  {
    id: 'ai-stems',
    label: 'AI Stems',
    icon: Sparkles,
    description: 'Separate Vocals, Drums, Bass, and Other locally with on-demand ONNX / WebGPU AI.',
  },
];

/**
 * Tabbed Audio Tools workspace uniting Trim & Fade, ITU-R BS.1770-4 Loudness Normalizer,
 * and sequential Batch Nightcore processing.
 */
export function AudioToolsView() {
  const [activeTab, setActiveTab] = useState<AudioToolTabId>('trim-fade');
  const setRoute = useUiStore((state) => state.setRoute);

  const activeMeta = AUDIO_TOOL_TABS.find((tab) => tab.id === activeTab) ?? AUDIO_TOOL_TABS[0];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[rgba(56,189,248,0.18)] bg-[#0B1222] p-6">
        <div className="max-w-2xl space-y-1.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Audio Tools
          </h1>
          <p className="text-sm leading-relaxed text-[#94A3B8]">
            {activeMeta.description} All DSP runs 100% locally in your browser with non-destructive
            apply &amp; restore support.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRoute('editor')}
          className="inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/35 bg-[#111B30] px-4 py-2.5 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15"
        >
          <Sliders className="h-4 w-4" />
          <span>Open Nightcore Editor</span>
        </button>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Audio Tools tabs"
        className="flex flex-wrap gap-2 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-2"
      >
        {AUDIO_TOOL_TABS.map((tab) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`audio-tool-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`audio-tool-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition sm:flex-none ${
                isSelected
                  ? 'bg-gradient-to-r from-[#2563EB] to-[#06B6D4] text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)]'
                  : 'text-[#94A3B8] hover:bg-[#111B30] hover:text-[#F1F5F9]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Panel */}
      <div
        id={`audio-tool-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`audio-tool-tab-${activeTab}`}
      >
        {activeTab === 'trim-fade' && <TrimFadePanel />}
        {activeTab === 'loudness' && <LoudnessPanel />}
        {activeTab === 'batch' && <BatchProcessorPanel />}
        {activeTab === 'ai-stems' && (
          <Suspense
            fallback={
              <div className="flex items-center justify-center gap-2 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-10 text-xs text-[#94A3B8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#22D3EE]" />
                <span>Loading AI Stem Separator…</span>
              </div>
            }
          >
            <StemSeparatorPanel />
          </Suspense>
        )}
      </div>
    </div>
  );
}
