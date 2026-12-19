declare module 'demucs-web' {
  export interface DemucsProgressEvent {
    progress: number;
    currentSegment: number;
    totalSegments: number;
  }

  export interface DemucsStemChannels {
    left: Float32Array;
    right: Float32Array;
  }

  export interface DemucsSeparationResult {
    drums: DemucsStemChannels;
    bass: DemucsStemChannels;
    other: DemucsStemChannels;
    vocals: DemucsStemChannels;
  }

  export interface DemucsProcessorOptions {
    ort: unknown;
    modelPath?: string;
    sessionOptions?: Record<string, unknown>;
    onProgress?: (event: DemucsProgressEvent) => void;
    onLog?: (stage: string, message: string) => void;
    onDownloadProgress?: (loadedBytes: number, totalBytes: number) => void;
  }

  export interface DemucsSession {
    release?: () => Promise<void> | void;
  }

  export const CONSTANTS: {
    SAMPLE_RATE: number;
    FFT_SIZE: number;
    HOP_SIZE: number;
    TRAINING_SAMPLES: number;
    MODEL_SPEC_BINS: number;
    MODEL_SPEC_FRAMES: number;
    SEGMENT_OVERLAP: number;
    TRACKS: readonly ['drums', 'bass', 'other', 'vocals'];
    DEFAULT_MODEL_URL: string;
  };

  export class DemucsProcessor {
    session: DemucsSession | null;
    constructor(options?: DemucsProcessorOptions);
    loadModel(modelPathOrBuffer?: string | ArrayBuffer): Promise<DemucsSession>;
    separate(leftChannel: Float32Array, rightChannel: Float32Array): Promise<DemucsSeparationResult>;
  }
}
