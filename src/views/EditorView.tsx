import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  Film,
  Loader2,
  Maximize2,
  Music2,
  Palette,
  Upload,
} from 'lucide-react';
import { CoreTransformDeck } from '../components/editor/CoreTransformDeck';
import { PresetStrip } from '../components/editor/PresetStrip';
import { ToneAndEqDeck } from '../components/editor/ToneAndEqDeck';
import {
  VisualizerBackdropControls,
  VisualizerModeBar,
} from '../components/editor/VisualizerAppearanceControls';
import { VisualizerCanvas } from '../components/visualizer/VisualizerCanvas';
import { WaveformTimeline } from '../components/visualizer/WaveformTimeline';
import { sanitizeBaseTrackName } from '../export/audioExporter';
import { useAudioStore } from '../stores/audioStore';
import { useEditorStore } from '../stores/editorStore';
import { useUiStore } from '../stores/uiStore';

const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'color',
]);

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as HTMLElement;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (tag === 'INPUT') {
    const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  return Boolean(el.isContentEditable);
}

function isInteractiveButtonOrSlider(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as HTMLElement;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'BUTTON' || tag === 'A') {
    return true;
  }
  const role = typeof el.getAttribute === 'function' ? el.getAttribute('role') : null;
  return role === 'button' || role === 'slider';
}

/**
 * Primary real-time Nightcore Editor view combining the 5-mode Visualizer stage,
 * interactive WaveformTimeline, PresetStrip, CoreTransformDeck, ToneAndEqDeck,
 * and guarded studio keyboard shortcuts (`Space`, `B`, `L`).
 */
export function EditorView() {
  const buffer = useAudioStore((state) => state.buffer);
  const fileName = useAudioStore((state) => state.fileName);
  const loadAudioFile = useAudioStore((state) => state.loadAudioFile);
  const loadDemoTrack = useAudioStore((state) => state.loadDemoTrack);

  const setRoute = useUiStore((state) => state.setRoute);
  const setProjectId = useUiStore((state) => state.setProjectId);
  const setProjectName = useUiStore((state) => state.setProjectName);
  const setTheaterMode = useUiStore((state) => state.setTheaterMode);
  const addToast = useUiStore((state) => state.addToast);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [loadingMode, setLoadingMode] = useState<'file' | 'demo' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isBusy = loadingMode !== null;

  // Global Nightcore Editor shortcuts: Space (Play/Pause), B (A/B toggle), L (Loop toggle).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        useUiStore.getState().isExportModalOpen ||
        useUiStore.getState().isShortcutsModalOpen ||
        event.defaultPrevented ||
        event.repeat
      ) {
        return;
      }

      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      if (isEditableKeyboardTarget(event.target) || isEditableKeyboardTarget(activeEl)) {
        return;
      }

      const lower = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        if (lower === 'z' && !event.shiftKey) {
          event.preventDefault();
          useEditorStore.getState().undo();
        } else if (lower === 'y' || (lower === 'z' && event.shiftKey)) {
          event.preventDefault();
          useEditorStore.getState().redo();
        }
        return;
      }

      if (event.altKey) {
        return;
      }

      if (event.code === 'Space' || event.key === ' ') {
        if (isInteractiveButtonOrSlider(event.target) || isInteractiveButtonOrSlider(activeEl)) {
          return;
        }
        event.preventDefault();
        void useAudioStore.getState().togglePlay();
        return;
      }

      if (lower === 'b') {
        event.preventDefault();
        useEditorStore.getState().toggleABMode();
      } else if (lower === 'l') {
        event.preventDefault();
        const audio = useAudioStore.getState();
        audio.setLoop(!audio.isLooping);
      } else if (event.key === '[') {
        event.preventDefault();
        useAudioStore.getState().setLoopMarkerA();
      } else if (event.key === ']') {
        event.preventDefault();
        useAudioStore.getState().setLoopMarkerB();
      } else if (lower === 'f') {
        event.preventDefault();
        const ui = useUiStore.getState();
        if (!ui.isTheaterMode) {
          ui.setTheaterMode(true);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSelectedFile = async (file: File) => {
    if (isBusy) {
      return;
    }
    setErrorMessage(null);
    setLoadingMode('file');
    try {
      await loadAudioFile(file);
      setProjectId(null);
      setProjectName(sanitizeBaseTrackName(file.name));
      addToast(`Loaded "${file.name}" into Nightcore Editor.`, 'success');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to decode the selected audio file.';
      setErrorMessage(message);
      addToast(message, 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void handleSelectedFile(file);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void handleSelectedFile(file);
    }
  };

  const handleTryDemo = async () => {
    if (isBusy) {
      return;
    }
    setErrorMessage(null);
    setLoadingMode('demo');
    try {
      await loadDemoTrack();
      setProjectId(null);
      setProjectName('Nightcore Demo');
      addToast('Loaded 128 BPM Nightcore Demo Track.', 'success');
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to generate demo track.';
      setErrorMessage(message);
      addToast(message, 'error');
    } finally {
      setLoadingMode(null);
    }
  };

  return (
    <div
      className="space-y-6"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragging) {
          setIsDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragging(false);
        }
      }}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac"
        aria-label="Upload audio track"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Load Track CTA Banner when no audio buffer is loaded */}
      {buffer ? (
        <h1 className="sr-only">Nightcore Editor</h1>
      ) : (
        <section
          className={`flex flex-col items-center justify-between gap-4 rounded-2xl border-2 border-dashed p-5 transition sm:flex-row ${
            isDragging
              ? 'border-[#22D3EE] bg-[#2563EB]/15 shadow-[0_0_24px_rgba(34,211,238,0.2)]'
              : 'border-[rgba(56,189,248,0.24)] bg-[#0B1222]'
          }`}
        >
          <div className="space-y-1 text-center sm:text-left">
            <h1 className="font-display text-lg font-bold tracking-tight text-[#F1F5F9]">
              Nightcore Editor
            </h1>
            <p className="text-xs text-[#94A3B8]">
              Drop an audio file anywhere here or launch our 128 BPM synthetic demo track to begin editing.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.3)] transition hover:brightness-110 disabled:opacity-50"
            >
              {loadingMode === 'file' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>Choose Audio File</span>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={handleTryDemo}
              className="inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/45 bg-[#111B30] px-4 py-2 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15 disabled:opacity-50"
            >
              {loadingMode === 'demo' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Music2 className="h-3.5 w-3.5" />
              )}
              <span>Try Demo Track</span>
            </button>
          </div>
        </section>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-950/35 px-4 py-3 text-xs text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* One-Click Presets Strip */}
      <PresetStrip />

      {/* Main Split Studio Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Visualizer Stage + Waveform Timeline + Visual Backdrop */}
        <div className="space-y-4 xl:col-span-7">
          {/* Visualizer Mode Bar + Track Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] px-4 py-3">
            <VisualizerModeBar />

            <div className="flex items-center gap-2">
              {buffer && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => fileInputRef.current?.click()}
                  title={fileName ? `Current: ${fileName}` : 'Replace audio track'}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-[#3B82F6]/50 hover:text-[#F1F5F9]"
                >
                  <Upload className="h-3.5 w-3.5 text-[#3B82F6]" />
                  <span>Change Track</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setTheaterMode(true)}
                aria-label="Theater Mode"
                title="Fullscreen Visualizer Theater Mode [Shortcut: F]"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE]"
              >
                <Maximize2 className="h-3.5 w-3.5 text-[#22D3EE]" />
                <span className="hidden sm:inline">Theater</span>
              </button>

              <button
                type="button"
                onClick={() => setRoute('video-maker')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#22D3EE]/35 bg-[#06B6D4]/10 px-3 py-1.5 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/20"
              >
                <Film className="h-3.5 w-3.5" />
                <span>Video Maker</span>
              </button>
            </div>
          </div>

          {/* 60fps Live Audio Visualizer */}
          <VisualizerCanvas className="h-[260px] w-full sm:h-[320px] lg:h-[360px]" />

          {/* Interactive Waveform Timeline & Transport */}
          <WaveformTimeline />

          {/* Stage Backdrop & Color Scheme Controls */}
          <section
            aria-label="Stage visuals and artwork"
            className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-[#22D3EE]" />
                <h2 className="font-display text-sm font-semibold text-[#F1F5F9]">
                  Stage Visuals &amp; Cover Art
                </h2>
              </div>
              <div className="hidden items-center gap-2 text-[11px] text-[#94A3B8] sm:flex">
                <kbd className="rounded border border-[rgba(56,189,248,0.2)] bg-[#050811] px-1.5 py-0.5 font-mono-tech text-[10px]">
                  Space
                </kbd>
                <span>Play/Pause</span>
                <kbd className="rounded border border-[rgba(56,189,248,0.2)] bg-[#050811] px-1.5 py-0.5 font-mono-tech text-[10px]">
                  B
                </kbd>
                <span>A/B</span>
                <kbd className="rounded border border-[rgba(56,189,248,0.2)] bg-[#050811] px-1.5 py-0.5 font-mono-tech text-[10px]">
                  L
                </kbd>
                <span>Loop</span>
              </div>
            </div>

            <VisualizerBackdropControls />
          </section>
        </div>

        {/* Right: DSP Control Rack */}
        <div className="space-y-5 xl:col-span-5">
          <CoreTransformDeck />
          <ToneAndEqDeck />
        </div>
      </div>
    </div>
  );
}
