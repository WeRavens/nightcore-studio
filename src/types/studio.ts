export const DEFAULT_EQ_FREQUENCIES = [60, 250, 1000, 4000, 12000] as const;

export type NavRoute =
  | 'dashboard'
  | 'device-music'
  | 'editor'
  | 'video-maker'
  | 'projects'
  | 'library'
  | 'presets'
  | 'audio-tools';

export type VisualizerMode =
  | 'spectrum'
  | 'bars'
  | 'circular'
  | 'beat'
  | 'waveform';

export type VisualizerColorScheme = 'electric-blue' | 'cyan-ice' | 'dual-glow';

export type VideoAspectRatio = '16:9' | '9:16';

export type VideoResolution = '720p' | '1080p';

export type VideoFps = 30 | 60;

export type ParticleEffect = 'none' | 'rain' | 'snow' | 'sparks';

export type WatermarkPosition =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export interface LyricCue {
  startSec: number;
  endSec?: number;
  text: string;
}

export interface LoopRegion {
  startSec: number;
  endSec: number;
}

export type MusicalKeyMode = 'major' | 'minor';

export interface DetectedMusicalKey {
  rootIndex: number; // 0 = C .. 11 = B
  mode: MusicalKeyMode;
  label: string; // e.g. 'A Minor', 'C Major'
  shortLabel: string; // e.g. 'Am', 'C'
  camelot: string; // e.g. '8A', '8B'
  confidence: number; // 0..1
}

export type AudioExportFormat = 'mp3' | 'wav' | 'flac';

export type SampleRateOption = 44100 | 48000;

export type Mp3BitrateOption = 128 | 192 | 256 | 320;

export interface EditorParams {
  linked: boolean;
  speed: number;
  pitchSemitones: number;
  volume: number;
  bassDb: number;
  trebleDb: number;
  reverbMix: number;
  reverbDecay: number;
  eqEnabled: boolean;
  eqBands: [number, number, number, number, number];
  stereoWidth?: number;
  formantShift?: number;
  activePresetId: string | null;
}

export interface VisualizerConfig {
  mode: VisualizerMode;
  colorScheme: VisualizerColorScheme;
  dimPercent: number;
  blurPx: number;
  beatZoom: boolean;
}

export interface VideoConfig {
  aspectRatio: VideoAspectRatio;
  resolution: VideoResolution;
  fps: VideoFps;
  title: string;
  subtitle: string;
  textPosition: 'top' | 'bottom';
  particleEffect?: ParticleEffect;
  particleIntensity?: number;
  lyricsText?: string;
  lyricsSyncToSpeed?: boolean;
  lyricsOffsetSec?: number;
  lyricsPosition?: 'top' | 'center' | 'bottom';
  watermarkPosition?: WatermarkPosition;
  watermarkOpacity?: number;
  watermarkSizePercent?: number;
}

export interface PresetDefinition {
  id: string;
  name: string;
  description: string;
  params: Omit<EditorParams, 'activePresetId'>;
}

export interface ProjectRecord {
  id: string;
  name: string;
  sourceFileName: string;
  audioBlobId: string;
  artworkBlobId?: string | null;
  duration: number;
  originalBpm: number | null;
  params: EditorParams;
  visualizerConfig: VisualizerConfig;
  videoConfig: VideoConfig;
  createdAt: number;
  updatedAt: number;
}

export interface LibraryItemRecord {
  id: string;
  projectId?: string | null;
  title: string;
  type: 'audio' | 'video';
  format: 'mp3' | 'wav' | 'flac' | 'mp4' | 'webm';
  blobId: string;
  sizeBytes: number;
  duration: number;
  sampleRate?: SampleRateOption;
  bitrate?: Mp3BitrateOption;
  resolution?: string;
  createdAt: number;
}

export interface CustomPresetRecord {
  id: string;
  name: string;
  description: string;
  params: EditorParams;
  createdAt: number;
}

export interface MediaBlobRecord {
  id: string;
  mimeType: string;
  blob: Blob;
  createdAt: number;
}
