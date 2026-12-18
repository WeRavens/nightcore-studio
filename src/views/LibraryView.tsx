import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  Download,
  FileAudio,
  Film,
  Loader2,
  Play,
  Square,
} from 'lucide-react';
import { formatTimecode } from '../audio/math';
import {
  formatBytes,
  formatShortDate,
  getLibraryDownloadMeta,
} from '../components/layout/studioFormatters';
import { saveBlobToDisk } from '../storage/fileSaveAdapter';
import { loadLibraryBlob } from '../storage/studioStorage';
import { useLibraryStore } from '../stores/libraryStore';
import { useUiStore } from '../stores/uiStore';
import type { LibraryItemRecord } from '../types/studio';
import { ConfirmDeleteAction } from './ConfirmDeleteAction';

type LibraryFilter = 'all' | 'audio' | 'video';

interface ActivePreview {
  itemId: string;
  url: string;
  type: 'audio' | 'video';
}

function revokeObjectUrlSafely(url: string | null | undefined): void {
  if (
    url &&
    typeof URL !== 'undefined' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    URL.revokeObjectURL(url);
  }
}

/**
 * Local exported media vault displaying MP3/WAV audio and MP4/WebM music videos
 * with inline HTML5 preview, re-download via `saveBlobToDisk`, and deletion.
 */
export function LibraryView() {
  const libraryItems = useLibraryStore((state) => state.libraryItems);
  const deleteLibraryItem = useLibraryStore((state) => state.deleteLibraryItem);
  const setRoute = useUiStore((state) => state.setRoute);
  const addToast = useUiStore((state) => state.addToast);

  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [preview, setPreview] = useState<ActivePreview | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const activePreviewUrlRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const previewRequestIdRef = useRef(0);

  useEffect(() => {
    activePreviewUrlRef.current = preview?.url ?? null;
  }, [preview]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      previewRequestIdRef.current++;
      revokeObjectUrlSafely(activePreviewUrlRef.current);
    };
  }, []);

  const stopPreview = () => {
    previewRequestIdRef.current++;
    setPreview((current) => {
      if (current) {
        revokeObjectUrlSafely(current.url);
      }
      return null;
    });
  };

  const filteredItems = useMemo(() => {
    if (filter === 'all') {
      return libraryItems;
    }
    return libraryItems.filter((item) => item.type === filter);
  }, [libraryItems, filter]);

  const handleTogglePreview = async (item: LibraryItemRecord) => {
    if (preview?.itemId === item.id) {
      stopPreview();
      return;
    }

    if (
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      addToast('Media preview is unavailable in this environment.', 'warning');
      return;
    }

    const requestId = ++previewRequestIdRef.current;
    setLoadingPreviewId(item.id);
    try {
      const blob = await loadLibraryBlob(item.blobId);
      if (!isMountedRef.current || requestId !== previewRequestIdRef.current) {
        return;
      }
      const nextUrl = URL.createObjectURL(blob);
      setPreview((current) => {
        if (current) {
          revokeObjectUrlSafely(current.url);
        }
        return { itemId: item.id, url: nextUrl, type: item.type };
      });
    } catch (err) {
      if (isMountedRef.current && requestId === previewRequestIdRef.current) {
        addToast(
          err instanceof Error ? err.message : 'Failed to load media preview.',
          'error',
        );
      }
    } finally {
      if (isMountedRef.current && requestId === previewRequestIdRef.current) {
        setLoadingPreviewId(null);
      }
    }
  };

  const handleDownload = async (item: LibraryItemRecord) => {
    setDownloadingId(item.id);
    try {
      const blob = await loadLibraryBlob(item.blobId);
      const { fileName, mimeType } = getLibraryDownloadMeta(item);
      const outcome = await saveBlobToDisk(blob, fileName, mimeType);
      if (outcome === 'cancelled') {
        addToast('Download cancelled.', 'info');
      } else {
        addToast(`Saved "${fileName}".`, 'success');
      }
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to download exported file.',
        'error',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (item: LibraryItemRecord) => {
    setDeletingId(item.id);
    try {
      if (preview?.itemId === item.id) {
        stopPreview();
      }
      await deleteLibraryItem(item.id);
      addToast(`Removed "${item.title}" from My Library.`, 'info');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Failed to delete library item.',
        'error',
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F1F5F9]">
            My Library
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Exported MP3, WAV, MP4, and WebM productions stored locally for instant playback.
          </p>
        </div>

        {libraryItems.length > 0 && (
          <div
            role="group"
            aria-label="Filter library items"
            className="inline-flex rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-1"
          >
            {(['all', 'audio', 'video'] as const).map((tab) => {
              const active = filter === tab;
              const label =
                tab === 'all' ? 'All' : tab === 'audio' ? 'Audio' : 'Video';
              return (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(tab)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-[#2563EB]/25 text-[#22D3EE] shadow-[0_0_12px_rgba(37,99,235,0.2)]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {libraryItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[rgba(56,189,248,0.2)] bg-[#0B1222] px-6 py-14 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#22D3EE]/30 bg-[#111B30] text-[#22D3EE]">
            <Disc3 className="h-6 w-6" />
          </div>
          <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
            Your Studio Library Is Empty
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#94A3B8]">
            Export a Nightcore mix or music video with “Save to My Library” enabled to keep a
            playable archive right inside the studio.
          </p>
          <button
            type="button"
            onClick={() => setRoute('editor')}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#06B6D4] px-5 py-2.5 text-sm font-semibold text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.35)] transition hover:brightness-110"
          >
            <span>Open Nightcore Editor</span>
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] px-6 py-10 text-center text-sm text-[#94A3B8]">
          No {filter} exports found in your library.
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredItems.map((item) => {
            const isPreviewing = preview?.itemId === item.id;
            const isLoadingPreview = loadingPreviewId === item.id;
            const isDownloading = downloadingId === item.id;
            const isDeleting = deletingId === item.id;

            return (
              <article
                key={item.id}
                className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-4 transition hover:border-[#3B82F6]/45 sm:p-5"
              >
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                        item.type === 'video'
                          ? 'border-[#3B82F6]/35 bg-[#2563EB]/15 text-[#3B82F6]'
                          : 'border-[#22D3EE]/35 bg-[#06B6D4]/15 text-[#22D3EE]'
                      }`}
                    >
                      {item.type === 'video' ? (
                        <Film className="h-5 w-5" />
                      ) : (
                        <FileAudio className="h-5 w-5" />
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display truncate text-base font-semibold text-[#F1F5F9]">
                          {item.title}
                        </h2>
                        <span className="font-mono-tech rounded-md border border-[#22D3EE]/35 bg-[#06B6D4]/10 px-2 py-0.5 text-[11px] font-semibold uppercase text-[#22D3EE]">
                          {item.format}
                        </span>
                      </div>

                      <div className="font-mono-tech mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#94A3B8]">
                        <span>{formatTimecode(item.duration)}</span>
                        <span>·</span>
                        <span>{formatBytes(item.sizeBytes)}</span>
                        {item.bitrate && (
                          <>
                            <span>·</span>
                            <span>{item.bitrate} kbps</span>
                          </>
                        )}
                        {item.sampleRate && (
                          <>
                            <span>·</span>
                            <span>{(item.sampleRate / 1000).toFixed(1)} kHz</span>
                          </>
                        )}
                        {item.resolution && (
                          <>
                            <span>·</span>
                            <span>{item.resolution}</span>
                          </>
                        )}
                        <span>·</span>
                        <span>{formatShortDate(item.createdAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isLoadingPreview || isDeleting}
                      onClick={() => handleTogglePreview(item)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        isPreviewing
                          ? 'border-[#22D3EE] bg-[#06B6D4]/20 text-[#22D3EE]'
                          : 'border-[rgba(56,189,248,0.18)] bg-[#050811]/70 text-[#F1F5F9] hover:border-[#22D3EE]/60'
                      }`}
                    >
                      {isLoadingPreview ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : isPreviewing ? (
                        <Square className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5 text-[#22D3EE]" />
                      )}
                      <span>{isPreviewing ? 'Stop' : 'Preview'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isDownloading || isDeleting}
                      onClick={() => handleDownload(item)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#3B82F6]/40 bg-[#2563EB]/15 px-3 py-1.5 text-xs font-semibold text-[#F1F5F9] transition hover:border-[#22D3EE] hover:bg-[#2563EB]/25 disabled:opacity-45"
                    >
                      {isDownloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5 text-[#22D3EE]" />
                      )}
                      <span>Download</span>
                    </button>

                    <ConfirmDeleteAction
                      itemName={item.title}
                      isDeleting={isDeleting}
                      onConfirm={() => handleDelete(item)}
                    />
                  </div>
                </div>

                {isPreviewing && preview && (
                  <div className="mt-4 rounded-xl border border-[#22D3EE]/30 bg-[#050811] p-3">
                    {preview.type === 'video' ? (
                      <video
                        controls
                        autoPlay
                        src={preview.url}
                        className="max-h-72 w-full rounded-lg bg-black"
                      />
                    ) : (
                      <audio
                        controls
                        autoPlay
                        src={preview.url}
                        className="w-full"
                      />
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
