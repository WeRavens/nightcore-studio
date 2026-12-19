import { create } from 'zustand';
import { DEFAULT_EDITOR_PARAMS, getPresetById } from '../audio/presets';
import { sanitizeBaseTrackName } from '../export/audioExporter';
import {
  buildBatchZipBlob,
  processBatchQueue,
  type BatchItemResult,
  type BatchQueueItemInput,
} from '../export/batchProcessor';
import { saveExportedBlob } from '../storage/fileSaveAdapter';
import type {
  AudioExportFormat,
  EditorParams,
  Mp3BitrateOption,
  SampleRateOption,
} from '../types/studio';
import { cloneEditorParams, useEditorStore } from './editorStore';
import { useLibraryStore } from './libraryStore';

export type BatchConfig = Pick<
  BatchState,
  'presetId' | 'autoBpm' | 'format' | 'bitrateKbps' | 'sampleRate'
>;

export interface BatchState {
  items: BatchItemResult[];
  presetId: string;
  autoBpm: boolean;
  format: AudioExportFormat;
  bitrateKbps: Mp3BitrateOption;
  sampleRate: SampleRateOption;
  isRunning: boolean;
  overallProgress: number;
  addFiles: (files: File[]) => void;
  removeItem: (id: string) => void;
  clearItems: () => void;
  setConfig: (partial: Partial<BatchConfig>) => void;
  startBatch: () => Promise<void>;
  cancelBatch: () => void;
  downloadAllZip: () => Promise<'picker' | 'download' | 'cancelled' | null>;
  downloadSingleItem: (id: string) => Promise<'picker' | 'download' | 'cancelled' | null>;
}

const fileMap = new Map<string, File | Blob>();
let activeAbortController: AbortController | null = null;

function createBatchItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getAudioMimeType(format: AudioExportFormat): string {
  if (format === 'wav') {
    return 'audio/wav';
  }
  if (format === 'flac') {
    return 'audio/flac';
  }
  return 'audio/mpeg';
}

function resolveBatchParams(presetId: string): EditorParams {
  if (presetId === 'current-editor') {
    return cloneEditorParams(useEditorStore.getState().params);
  }

  const builtin = getPresetById(presetId);
  if (builtin) {
    return cloneEditorParams({
      ...builtin.params,
      activePresetId: builtin.id,
    });
  }

  const custom = useLibraryStore
    .getState()
    .customPresets.find((preset) => preset.id === presetId);
  if (custom) {
    return cloneEditorParams({
      ...custom.params,
      activePresetId: custom.id,
    });
  }

  const fallback = getPresetById('classic-nightcore');
  if (fallback) {
    return cloneEditorParams({
      ...fallback.params,
      activePresetId: fallback.id,
    });
  }

  return cloneEditorParams(DEFAULT_EDITOR_PARAMS);
}

/** Persistent Zustand store for Batch Nightcore queue processing across route navigation. */
export const useBatchStore = create<BatchState>()((set, get) => ({
  items: [],
  presetId: 'classic-nightcore',
  autoBpm: true,
  format: 'mp3',
  bitrateKbps: 192,
  sampleRate: 44100,
  isRunning: false,
  overallProgress: 0,

  addFiles: (files) => {
    if (files.length === 0) {
      return;
    }

    const { format, presetId } = get();
    const previewSpeed = resolveBatchParams(presetId).speed;
    const additions: BatchItemResult[] = files.map((file) => {
      const id = createBatchItemId();
      const sourceName = file.name || 'Untitled Track';
      fileMap.set(id, file);
      return {
        id,
        sourceName,
        outputFileName: `${sanitizeBaseTrackName(sourceName)} [Nightcore].${format}`,
        status: 'pending',
        detectedBpm: null,
        appliedSpeed: previewSpeed,
        blob: null,
        format,
        sizeBytes: 0,
      };
    });

    set((state) => ({
      items: [...state.items, ...additions],
    }));
  },

  removeItem: (id) => {
    fileMap.delete(id);
    set((state) => ({
      items: state.items.filter((item) => item.id !== id),
    }));
  },

  clearItems: () => {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    fileMap.clear();
    set({
      items: [],
      isRunning: false,
      overallProgress: 0,
    });
  },

  setConfig: (partial) => {
    set((state) => {
      const nextFormat = partial.format ?? state.format;
      const nextPresetId = partial.presetId ?? state.presetId;
      const nextPreviewSpeed =
        partial.presetId !== undefined ? resolveBatchParams(nextPresetId).speed : null;

      const shouldRefreshPending = partial.format !== undefined || nextPreviewSpeed !== null;
      const items = shouldRefreshPending
        ? state.items.map((item) => {
            if (item.status !== 'pending') {
              return item;
            }
            return {
              ...item,
              format: nextFormat,
              outputFileName: `${sanitizeBaseTrackName(item.sourceName)} [Nightcore].${nextFormat}`,
              appliedSpeed: nextPreviewSpeed ?? item.appliedSpeed,
            };
          })
        : state.items;

      return {
        ...partial,
        items,
      };
    });
  },

  startBatch: async () => {
    const state = get();
    if (state.isRunning) {
      return;
    }

    const queueInputs: BatchQueueItemInput[] = [];
    for (const item of state.items) {
      const file = fileMap.get(item.id);
      if (file) {
        queueInputs.push({
          id: item.id,
          file,
          name: item.sourceName,
        });
      }
    }

    if (queueInputs.length === 0) {
      return;
    }

    const params = resolveBatchParams(state.presetId);
    const { autoBpm, format, sampleRate, bitrateKbps } = state;
    const queuedIds = new Set(queueInputs.map((entry) => entry.id));

    const controller = new AbortController();
    activeAbortController = controller;

    set((current) => ({
      isRunning: true,
      overallProgress: 0,
      items: current.items.map((item) =>
        queuedIds.has(item.id)
          ? {
              ...item,
              status: 'pending',
              detectedBpm: null,
              appliedSpeed: params.speed,
              blob: null,
              format,
              outputFileName: `${sanitizeBaseTrackName(item.sourceName)} [Nightcore].${format}`,
              sizeBytes: 0,
              errorMessage: undefined,
            }
          : item,
      ),
    }));

    try {
      await processBatchQueue({
        items: queueInputs,
        params,
        autoBpm,
        format,
        sampleRate,
        bitrateKbps,
        signal: controller.signal,
        onItemUpdate: (updated) => {
          if (activeAbortController !== controller) {
            return;
          }
          set((current) => ({
            items: current.items.map((item) => (item.id === updated.id ? updated : item)),
          }));
        },
        onOverallProgress: (progress) => {
          if (activeAbortController !== controller) {
            return;
          }
          set({ overallProgress: progress });
        },
      });
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
        set({ isRunning: false });
      }
    }
  },

  cancelBatch: () => {
    activeAbortController?.abort();
  },

  downloadAllZip: async () => {
    const completed = get().items.filter((item) => item.status === 'done' && item.blob !== null);
    if (completed.length === 0) {
      return null;
    }
    const zipBlob = await buildBatchZipBlob(completed);
    return saveExportedBlob(zipBlob, 'Nightcore Batch.zip', 'application/zip');
  },

  downloadSingleItem: async (id) => {
    const item = get().items.find((entry) => entry.id === id);
    if (!item || item.status !== 'done' || item.blob === null) {
      return null;
    }
    return saveExportedBlob(item.blob, item.outputFileName, getAudioMimeType(item.format));
  },
}));
