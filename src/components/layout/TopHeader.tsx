import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  Activity,
  Download,
  Keyboard,
  Loader2,
  Menu,
  Pencil,
  Save,
} from 'lucide-react';
import { transposeMusicalKey } from '../../audio/keyDetector';
import { computeTransformedBpm } from '../../audio/math';
import { useAudioStore } from '../../stores/audioStore';
import { useEditorStore } from '../../stores/editorStore';
import { useLibraryStore } from '../../stores/libraryStore';
import { useUiStore } from '../../stores/uiStore';
import { formatSpeed } from './studioFormatters';

export interface TopHeaderProps {
  onOpenMobileMenu?: () => void;
  className?: string;
}

/**
 * Top studio context bar displaying click-to-edit project name, live BPM transformation badge,
 * A/B Comparison toggle, Save Project action, and Export modal trigger.
 */
export function TopHeader({
  onOpenMobileMenu,
  className = '',
}: TopHeaderProps) {
  const projectId = useUiStore((state) => state.projectId);
  const projectName = useUiStore((state) => state.projectName);
  const setProjectName = useUiStore((state) => state.setProjectName);
  const setExportModalOpen = useUiStore((state) => state.setExportModalOpen);
  const setShortcutsModalOpen = useUiStore((state) => state.setShortcutsModalOpen);
  const addToast = useUiStore((state) => state.addToast);

  const buffer = useAudioStore((state) => state.buffer);
  const audioBlob = useAudioStore((state) => state.audioBlob);
  const fileName = useAudioStore((state) => state.fileName);
  const originalBpm = useAudioStore((state) => state.originalBpm);
  const originalKey = useAudioStore((state) => state.originalKey);
  const isBpmDetecting = useAudioStore((state) => state.isBpmDetecting);

  const speed = useEditorStore((state) => state.params.speed);
  const pitchSemitones = useEditorStore((state) => state.params.pitchSemitones);
  const abMode = useEditorStore((state) => state.abMode);
  const toggleABMode = useEditorStore((state) => state.toggleABMode);

  const saveCurrentProject = useLibraryStore((state) => state.saveCurrentProject);

  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const skipNextBlurCommitRef = useRef(false);

  useEffect(() => {
    if (!isEditingName) {
      setDraftName(projectName);
    }
  }, [projectName, isEditingName]);

  useEffect(() => {
    if (isEditingName) {
      skipNextBlurCommitRef.current = false;
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditingName]);

  const startEditing = () => {
    setDraftName(projectName);
    setIsEditingName(true);
  };

  const commitName = () => {
    if (skipNextBlurCommitRef.current) {
      skipNextBlurCommitRef.current = false;
      return;
    }
    const trimmed = draftName.trim();
    if (trimmed) {
      setProjectName(trimmed);
    } else {
      setDraftName(projectName);
    }
    setIsEditingName(false);
  };

  const handleNameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitName();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      skipNextBlurCommitRef.current = true;
      setDraftName(projectName);
      setIsEditingName(false);
    }
  };

  const transformedBpm = computeTransformedBpm(originalBpm, speed);
  const transposedKey =
    originalKey && abMode === 'B'
      ? transposeMusicalKey(originalKey, pitchSemitones)
      : null;
  const canSave = Boolean(buffer || audioBlob || projectId);
  const canExport = Boolean(buffer);

  const handleSave = async () => {
    if (!canSave || isSaving) {
      return;
    }
    setIsSaving(true);
    try {
      const saved = await saveCurrentProject();
      addToast(`Saved "${saved.name}" to My Projects.`, 'success');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to save project.',
        'error',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <header
      className={`safe-area-header sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(56,189,248,0.14)] bg-[#0B1222]/95 px-4 pb-3 backdrop-blur-md sm:px-6 ${className}`}
    >
      {/* Left: Mobile Menu + Editable Project Name */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] transition hover:border-[#3B82F6]/50 hover:text-[#F1F5F9] lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}

        <div className="min-w-0 flex-1">
          {isEditingName ? (
            <input
              ref={inputRef}
              type="text"
              aria-label="Project name"
              value={draftName}
              maxLength={80}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitName}
              onKeyDown={handleNameKeyDown}
              className="font-display w-full max-w-xs rounded-lg border border-[#22D3EE] bg-[#050811] px-2.5 py-1 text-sm font-semibold text-[#F1F5F9] outline-none sm:text-base"
            />
          ) : (
            <button
              type="button"
              onClick={startEditing}
              title="Click to rename project"
              aria-label={`Project name: ${projectName}. Click to rename`}
              className="group inline-flex max-w-full items-center gap-2 rounded-lg border border-transparent px-2 py-1 text-left transition hover:border-[rgba(56,189,248,0.14)] hover:bg-[#111B30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
            >
              <span className="font-display truncate text-sm font-semibold text-[#F1F5F9] sm:text-base">
                {projectName}
              </span>
              <Pencil className="h-3.5 w-3.5 shrink-0 text-[#94A3B8] opacity-60 transition group-hover:text-[#22D3EE] group-hover:opacity-100" />
            </button>
          )}

          {fileName && (
            <div className="truncate px-2 text-[11px] text-[#94A3B8]">
              {fileName}
            </div>
          )}
        </div>
      </div>

      {/* Right: BPM Badge + A/B Comparison + Save + Export */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
        {/* BPM Badge */}
        <div
          data-testid="header-bpm-badge"
          className="font-mono-tech inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-3 py-1.5 text-xs text-[#F1F5F9]"
        >
          <Activity className="h-3.5 w-3.5 text-[#22D3EE]" />
          {isBpmDetecting ? (
            <span className="text-[#94A3B8]">Detecting BPM…</span>
          ) : originalBpm !== null && transformedBpm !== null ? (
            <span>
              <span className="text-[#94A3B8]">{originalBpm}</span>
              <span className="mx-1 text-[#3B82F6]">→</span>
              <span className="font-semibold text-[#22D3EE]">
                {transformedBpm} BPM
              </span>
              <span className="ml-1.5 hidden text-[#94A3B8] sm:inline">
                ({formatSpeed(speed)})
              </span>
            </span>
          ) : (
            <span className="text-[#94A3B8]">-- BPM</span>
          )}
        </div>

        {/* Key & Camelot Badge */}
        {originalKey && (
          <div
            data-testid="header-key-badge"
            title={
              transposedKey && transposedKey.semitoneShift !== 0
                ? `Musical Key: ${originalKey.label} (${originalKey.camelot}) → ${transposedKey.key.label} (${transposedKey.key.camelot})`
                : `Musical Key: ${originalKey.label} (${originalKey.camelot})`
            }
            className="font-mono-tech hidden items-center gap-1 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-2.5 py-1.5 text-xs text-[#F1F5F9] md:inline-flex"
          >
            {transposedKey && transposedKey.semitoneShift !== 0 ? (
              <span>
                <span className="text-[#94A3B8]">{originalKey.shortLabel}</span>
                <span className="mx-1 text-[#3B82F6]">→</span>
                <span className="font-semibold text-[#22D3EE]">
                  {transposedKey.key.shortLabel}
                </span>
                <span className="ml-1 text-[10px] text-[#94A3B8]">
                  {transposedKey.key.camelot}
                </span>
              </span>
            ) : (
              <span className="font-semibold text-[#22D3EE]">
                {originalKey.shortLabel} · {originalKey.camelot}
              </span>
            )}
          </div>
        )}

        {/* A/B Comparison Toggle */}
        <button
          type="button"
          onClick={toggleABMode}
          aria-label="A/B Comparison"
          aria-pressed={abMode === 'B'}
          title="Toggle A (Original) vs B (Nightcore) [Shortcut: B]"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] ${
            abMode === 'B'
              ? 'border-[#22D3EE]/50 bg-[#2563EB]/20 text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.2)]'
              : 'border-amber-400/50 bg-amber-500/10 text-amber-200'
          }`}
        >
          <span className="font-mono-tech font-semibold">
            {abMode === 'B' ? 'B · Nightcore' : 'A · Original'}
          </span>
          <kbd className="hidden rounded border border-[rgba(56,189,248,0.2)] bg-[#050811]/70 px-1.5 py-0.5 text-[10px] text-[#94A3B8] sm:inline">
            B
          </kbd>
        </button>

        {/* Keyboard Shortcuts */}
        <button
          type="button"
          onClick={() => setShortcutsModalOpen(true)}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] text-[#94A3B8] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
        >
          <Keyboard className="h-4 w-4" />
        </button>

        {/* Save Project */}
        <button
          type="button"
          onClick={handleSave}
          disabled={!canSave || isSaving}
          title={canSave ? 'Save project to My Projects' : 'Load an audio track to save'}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] transition hover:border-[#3B82F6]/60 hover:bg-[#111B30]/90 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {isSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
          ) : (
            <Save className="h-3.5 w-3.5 text-[#3B82F6]" />
          )}
          <span>{isSaving ? 'Saving…' : 'Save'}</span>
        </button>

        {/* Export Audio */}
        <button
          type="button"
          onClick={() => setExportModalOpen(true)}
          disabled={!canExport}
          title={canExport ? 'Export Nightcore MP3 or WAV' : 'Load an audio track to export'}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-3.5 py-1.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_18px_rgba(37,99,235,0.35)] transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
}
