import { useState } from 'react';
import { LayoutDashboard, Loader2, Music2, Sparkles } from 'lucide-react';
import { useAudioStore } from '../../stores/audioStore';
import { useUiStore } from '../../stores/uiStore';

export interface NoTrackLoadedStateProps {
  toolName: string;
  description: string;
}

/** Empty state shown inside single-track Audio Tools when no audio buffer is loaded. */
export function NoTrackLoadedState({ toolName, description }: NoTrackLoadedStateProps) {
  const loadDemoTrack = useAudioStore((state) => state.loadDemoTrack);
  const setRoute = useUiStore((state) => state.setRoute);
  const setProjectId = useUiStore((state) => state.setProjectId);
  const setProjectName = useUiStore((state) => state.setProjectName);
  const addToast = useUiStore((state) => state.addToast);
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);

  const handleLoadDemo = async () => {
    if (isLoadingDemo) {
      return;
    }
    setIsLoadingDemo(true);
    try {
      await loadDemoTrack();
      setProjectId(null);
      setProjectName('Nightcore Demo');
      addToast('Loaded 128 BPM Nightcore Demo Track.', 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to generate demo track.',
        'error',
      );
    } finally {
      setIsLoadingDemo(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[rgba(56,189,248,0.22)] bg-[#0B1222] px-6 py-14 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#22D3EE]/30 bg-[#2563EB]/15 text-[#22D3EE]">
        <Music2 className="h-6 w-6" />
      </div>
      <h2 className="font-display mt-4 text-lg font-semibold text-[#F1F5F9]">
        No Audio Track Loaded
      </h2>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#94A3B8]">
        {description} Load the demo track to try <span className="text-[#F1F5F9]">{toolName}</span>{' '}
        instantly, or drop your own song on the Dashboard.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          disabled={isLoadingDemo}
          onClick={() => void handleLoadDemo()}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isLoadingDemo ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          <span>{isLoadingDemo ? 'Loading Demo…' : 'Load Demo Track'}</span>
        </button>

        <button
          type="button"
          onClick={() => setRoute('dashboard')}
          className="inline-flex items-center gap-2 rounded-xl border border-[rgba(56,189,248,0.2)] bg-[#111B30] px-4 py-2.5 text-xs font-semibold text-[#F1F5F9] transition hover:border-[#22D3EE]/60 hover:text-[#22D3EE]"
        >
          <LayoutDashboard className="h-4 w-4" />
          <span>Open Dashboard</span>
        </button>
      </div>
    </div>
  );
}
