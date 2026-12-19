import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Archive,
  FolderOpen,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import { computeTransformedBpm, formatTimecode } from '../audio/math';
import { getPresetById } from '../audio/presets';
import {
  formatShortDate,
  formatSignedNumber,
  formatSpeed,
} from '../components/layout/studioFormatters';
import { saveExportedBlob } from '../storage/fileSaveAdapter';
import {
  buildWorkspaceBackupFileName,
  exportWorkspaceBackupBlob,
  importWorkspaceBackupBlob,
} from '../storage/workspaceBackup';
import { useLibraryStore } from '../stores/libraryStore';
import { useUiStore } from '../stores/uiStore';
import type { ProjectRecord } from '../types/studio';
import { ConfirmDeleteAction } from './ConfirmDeleteAction';

/**
 * Saved projects management view allowing users to search, reopen, and delete
 * IndexedDB-persisted Nightcore projects.
 */
export function ProjectsView() {
  const projects = useLibraryStore((state) => state.projects);
  const customPresets = useLibraryStore((state) => state.customPresets);
  const refreshAll = useLibraryStore((state) => state.refreshAll);
  const openProject = useLibraryStore((state) => state.openProject);
  const deleteProject = useLibraryStore((state) => state.deleteProject);
  const setRoute = useUiStore((state) => state.setRoute);
  const addToast = useUiStore((state) => state.addToast);

  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  const isBackupBusy = isBackingUp || isRestoring;
  const canBackup = projects.length > 0 || customPresets.length > 0;

  const handleBackupWorkspace = async () => {
    if (!canBackup || isBackupBusy) {
      return;
    }
    setIsBackingUp(true);
    try {
      const zipBlob = await exportWorkspaceBackupBlob();
      const outcome = await saveExportedBlob(
        zipBlob,
        buildWorkspaceBackupFileName(),
        'application/zip',
      );
      if (outcome === 'cancelled') {
        addToast('Workspace backup cancelled.', 'info');
      } else {
        addToast(
          `Backed up ${projects.length} project(s) and ${customPresets.length} custom preset(s).`,
          'success',
        );
      }
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to create workspace backup.',
        'error',
      );
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleRestoreFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || isBackupBusy) {
      return;
    }
    setIsRestoring(true);
    try {
      const result = await importWorkspaceBackupBlob(file);
      await refreshAll();
      addToast(
        `Restored ${result.projectsRestored} project(s) and ${result.presetsRestored} custom preset(s).`,
        'success',
      );
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to restore workspace backup.',
        'error',
      );
    } finally {
      setIsRestoring(false);
    }
  };

  const filteredProjects = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return projects;
    }
    return projects.filter(
      (project) =>
        project.name.toLowerCase().includes(trimmed) ||
        project.sourceFileName.toLowerCase().includes(trimmed),
    );
  }, [projects, query]);

  const handleOpen = async (project: ProjectRecord) => {
    if (openingId) {
      return;
    }
    setOpeningId(project.id);
    try {
      const loaded = await openProject(project.id);
      if (!loaded) {
        addToast(`Project "${project.name}" could not be found.`, 'warning');
        return;
      }
      addToast(`Opened "${project.name}" in Nightcore Editor.`, 'info');
      setRoute('editor');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to open project.',
        'error',
      );
    } finally {
      setOpeningId(null);
    }
  };

  const handleDelete = async (project: ProjectRecord) => {
    setDeletingId(project.id);
    try {
      await deleteProject(project.id);
      addToast(`Deleted project "${project.name}".`, 'info');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to delete project.',
        'error',
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F1F5F9]">
            My Projects
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Local Nightcore workspaces persisted with source audio, artwork, EQ, and video settings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={restoreInputRef}
            type="file"
            accept=".zip,application/zip"
            aria-label="Restore workspace backup"
            onChange={handleRestoreFileChange}
            className="hidden"
          />

          <button
            type="button"
            disabled={!canBackup || isBackupBusy}
            onClick={() => void handleBackupWorkspace()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-3.5 py-2 text-xs font-medium text-[#F1F5F9] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isBackingUp ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
            ) : (
              <Archive className="h-3.5 w-3.5 text-[#22D3EE]" />
            )}
            <span>Backup (.zip)</span>
          </button>

          <button
            type="button"
            disabled={isBackupBusy}
            onClick={() => restoreInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-3.5 py-2 text-xs font-medium text-[#F1F5F9] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isRestoring ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#22D3EE]" />
            ) : (
              <Upload className="h-3.5 w-3.5 text-[#3B82F6]" />
            )}
            <span>Restore (.zip)</span>
          </button>

          <button
            type="button"
            onClick={() => setRoute('dashboard')}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-4 py-2 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_18px_rgba(37,99,235,0.3)] transition hover:brightness-110"
          >
            <Plus className="h-4 w-4" />
            <span>New Project</span>
          </button>
        </div>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[rgba(56,189,248,0.2)] bg-[#0B1222] px-6 py-14 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#22D3EE]/30 bg-[#111B30] text-[#22D3EE]">
            <FolderOpen className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
            No Saved Projects Yet
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#94A3B8]">
            Import a track or try the demo synth, tune your Nightcore transform, and save your
            project locally to pick up right where you left off.
          </p>
          <button
            type="button"
            onClick={() => setRoute('dashboard')}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-5 py-2.5 text-sm font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110"
          >
            <span>Create Nightcore</span>
          </button>
        </div>
      ) : (
        <>
          {/* Search Filter */}
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by project or filename…"
              aria-label="Filter projects"
              className="w-full rounded-xl border border-[rgba(56,189,248,0.16)] bg-[#0B1222] py-2 pr-3.5 pl-10 text-sm text-[#F1F5F9] placeholder-[#94A3B8]/60 outline-none transition focus:border-[#22D3EE]"
            />
          </div>

          {filteredProjects.length === 0 ? (
            <div className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] px-6 py-10 text-center text-sm text-[#94A3B8]">
              No projects match “{query}”.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredProjects.map((project) => {
                const preset = project.params.activePresetId
                  ? getPresetById(project.params.activePresetId)
                  : undefined;
                const transformedBpm = computeTransformedBpm(
                  project.originalBpm,
                  project.params.speed,
                );
                const isOpening = openingId === project.id;
                const isDeleting = deletingId === project.id;

                return (
                  <article
                    key={project.id}
                    className="flex flex-col justify-between rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-5 transition hover:border-[#3B82F6]/45"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="font-display truncate text-base font-semibold text-[#F1F5F9]">
                            {project.name}
                          </h2>
                          <p className="mt-0.5 truncate text-xs text-[#94A3B8]">
                            {project.sourceFileName}
                          </p>
                        </div>

                        {preset && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#22D3EE]/35 bg-[#06B6D4]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#22D3EE]">
                            <Sparkles className="h-3 w-3" />
                            {preset.name}
                          </span>
                        )}
                      </div>

                      <div className="font-mono-tech grid grid-cols-2 gap-2 rounded-xl border border-[rgba(56,189,248,0.12)] bg-[#050811]/70 p-3 text-xs sm:grid-cols-4">
                        <div>
                          <div className="text-[10px] uppercase text-[#94A3B8]">Speed</div>
                          <div className="mt-0.5 font-semibold text-[#22D3EE]">
                            {formatSpeed(project.params.speed)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-[#94A3B8]">Pitch</div>
                          <div className="mt-0.5 font-semibold text-[#F1F5F9]">
                            {formatSignedNumber(project.params.pitchSemitones, 2, 'st')}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-[#94A3B8]">BPM</div>
                          <div className="mt-0.5 font-semibold text-[#F1F5F9]">
                            {project.originalBpm !== null && transformedBpm !== null
                              ? `${project.originalBpm} → ${transformedBpm} BPM`
                              : '-- BPM'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-[#94A3B8]">Length</div>
                          <div className="mt-0.5 font-semibold text-[#F1F5F9]">
                            {formatTimecode(project.duration)}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(56,189,248,0.12)] pt-3.5">
                      <span className="text-xs text-[#94A3B8]">
                        Updated {formatShortDate(project.updatedAt)}
                      </span>

                      <div className="flex items-center gap-2">
                        <ConfirmDeleteAction
                          itemName={project.name}
                          isDeleting={isDeleting}
                          onConfirm={() => handleDelete(project)}
                        />
                        <button
                          type="button"
                          disabled={Boolean(openingId) || isDeleting}
                          onClick={() => handleOpen(project)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-3.5 py-1.5 text-xs font-semibold text-[#F1F5F9] shadow-[0_0_16px_rgba(37,99,235,0.28)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {isOpening && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>{isOpening ? 'Opening…' : 'Open'}</span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
