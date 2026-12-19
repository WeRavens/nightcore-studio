import { create } from 'zustand';
import {
  deleteCustomPreset as deleteCustomPresetFromDb,
  deleteLibraryItem as deleteLibraryItemFromDb,
  deleteProject as deleteProjectFromDb,
  getStorageUsage,
  listCustomPresets,
  listLibraryItems,
  listProjects,
  loadProjectWithBlobs,
  saveCustomPreset as saveCustomPresetToDb,
  saveLibraryItem as saveLibraryItemToDb,
  saveProject as saveProjectToDb,
  type ProjectWithBlobs,
  type SaveLibraryItemInput,
} from '../storage/studioStorage';
import type {
  CustomPresetRecord,
  EditorParams,
  LibraryItemRecord,
  ProjectRecord,
  VisualizerConfig,
} from '../types/studio';
import { useAudioStore } from './audioStore';
import { cloneEditorParams, useEditorStore } from './editorStore';
import { useUiStore } from './uiStore';
import { useVideoMakerStore } from './videoMakerStore';
import { useVisualizerStore } from './visualizerStore';

export interface SaveCustomPresetStoreInput {
  id?: string;
  name: string;
  description?: string;
  params?: EditorParams;
}

export interface LibraryState {
  projects: ProjectRecord[];
  libraryItems: LibraryItemRecord[];
  customPresets: CustomPresetRecord[];
  storageUsage: { usedBytes: number; quotaBytes: number };
  isLoading: boolean;
  refreshAll: () => Promise<void>;
  saveCurrentProject: (name?: string) => Promise<ProjectRecord>;
  openProject: (id: string) => Promise<ProjectWithBlobs | null>;
  deleteProject: (id: string) => Promise<void>;
  saveLibraryItem: (input: SaveLibraryItemInput) => Promise<LibraryItemRecord>;
  deleteLibraryItem: (id: string) => Promise<void>;
  saveCustomPreset: (input: SaveCustomPresetStoreInput) => Promise<CustomPresetRecord>;
  deleteCustomPreset: (id: string) => Promise<void>;
}

/** Encode a decoded `AudioBuffer` as a 16-bit PCM WAV Blob when no original file Blob exists (e.g. demo track). */
function encodeAudioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.max(1, Math.min(2, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate || 44100;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(arrayBuffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/** IndexedDB-backed store for saved projects, exported library media, custom presets, and quota metrics. */
export const useLibraryStore = create<LibraryState>()((set, get) => ({
  projects: [],
  libraryItems: [],
  customPresets: [],
  storageUsage: { usedBytes: 0, quotaBytes: 0 },
  isLoading: false,

  refreshAll: async () => {
    set({ isLoading: true });
    try {
      const [projects, libraryItems, customPresets, storageUsage] = await Promise.all([
        listProjects(),
        listLibraryItems(),
        listCustomPresets(),
        getStorageUsage(),
      ]);
      set({
        projects,
        libraryItems,
        customPresets,
        storageUsage: {
          usedBytes: Number.isFinite(storageUsage.usedBytes) ? storageUsage.usedBytes : 0,
          quotaBytes: Number.isFinite(storageUsage.quotaBytes) ? storageUsage.quotaBytes : 0,
        },
        isLoading: false,
      });
    } catch (error) {
      set({ isLoading: false });
      throw error;
    }
  },

  saveCurrentProject: async (explicitName) => {
    const audio = useAudioStore.getState();
    const editor = useEditorStore.getState();
    const visualizer = useVisualizerStore.getState();
    const videoMaker = useVideoMakerStore.getState();
    const ui = useUiStore.getState();

    const audioBlob =
      audio.audioBlob ?? (audio.buffer ? encodeAudioBufferToWavBlob(audio.buffer) : undefined);

    const existingProject = ui.projectId
      ? get().projects.find((project) => project.id === ui.projectId)
      : undefined;

    if (!audioBlob && !existingProject?.audioBlobId) {
      throw new Error('Cannot save project without loaded audio.');
    }

    const visualizerConfig: VisualizerConfig = {
      mode: visualizer.config.mode,
      colorScheme: visualizer.config.colorScheme,
      dimPercent: visualizer.config.dimPercent,
      blurPx: visualizer.config.blurPx,
      beatZoom: visualizer.config.beatZoom,
    };

    const resolvedName =
      explicitName?.trim() || ui.projectName.trim() || audio.fileName || 'Untitled Project';

    const saved = await saveProjectToDb({
      id: ui.projectId ?? undefined,
      name: resolvedName,
      sourceFileName: audio.fileName ?? existingProject?.sourceFileName ?? 'untitled.wav',
      audioBlob,
      audioBlobId: existingProject?.audioBlobId,
      artworkBlob: visualizer.config.artworkBlob,
      duration: audio.duration,
      originalBpm: audio.originalBpm,
      params: cloneEditorParams(editor.params),
      visualizerConfig,
      videoConfig: { ...videoMaker.config },
    });

    ui.setProjectId(saved.id);
    ui.setProjectName(saved.name);
    await get().refreshAll();
    return saved;
  },

  openProject: async (id) => {
    const loaded = await loadProjectWithBlobs(id);
    if (!loaded) {
      return null;
    }

    const { project, audioBlob, artworkBlob } = loaded;
    useEditorStore.getState().setParams(project.params);
    useEditorStore.getState().clearHistory();
    useVisualizerStore.getState().setConfig({
      ...project.visualizerConfig,
      artworkBlob,
    });
    useVideoMakerStore.getState().replaceConfig(project.videoConfig);
    useUiStore.getState().setProjectId(project.id);
    useUiStore.getState().setProjectName(project.name);

    await useAudioStore
      .getState()
      .loadProjectAudio(audioBlob, project.sourceFileName, project.duration, project.originalBpm);

    return loaded;
  },

  deleteProject: async (id) => {
    await deleteProjectFromDb(id);
    const ui = useUiStore.getState();
    if (ui.projectId === id) {
      ui.setProjectId(null);
    }
    await get().refreshAll();
  },

  saveLibraryItem: async (input) => {
    const saved = await saveLibraryItemToDb(input);
    await get().refreshAll();
    return saved;
  },

  deleteLibraryItem: async (id) => {
    await deleteLibraryItemFromDb(id);
    await get().refreshAll();
  },

  saveCustomPreset: async (input) => {
    const sourceParams = input.params ?? useEditorStore.getState().params;
    const saved = await saveCustomPresetToDb({
      id: input.id,
      name: input.name,
      description: input.description ?? '',
      params: cloneEditorParams(sourceParams),
    });
    await get().refreshAll();
    return saved;
  },

  deleteCustomPreset: async (id) => {
    await deleteCustomPresetFromDb(id);
    await get().refreshAll();
  },
}));
