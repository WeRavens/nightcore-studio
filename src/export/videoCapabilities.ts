import type {
  VideoAspectRatio,
  VideoFps,
  VideoResolution,
} from '../types/studio';

export type VideoExportStrategy =
  | 'webcodecs-mp4'
  | 'mediarecorder-webm'
  | 'unsupported';

export interface VideoDimensions {
  width: number;
  height: number;
}

export interface WebCodecsExportConfigs {
  video: VideoEncoderConfig;
  audio: AudioEncoderConfig;
}

const WEBM_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

const HIGH_DEMAND_VIDEO_CODECS = [
  'avc1.42002a',
  'avc1.4d002a',
  'avc1.64002a',
  'avc1.42001f',
] as const;

const STANDARD_VIDEO_CODECS = [
  'avc1.42001f',
  'avc1.42002a',
  'avc1.4d002a',
  'avc1.4d001f',
  'avc1.64001f',
] as const;

const AAC_BITRATE_CANDIDATES = [192_000, 128_000] as const;

/**
 * Resolve exact even output pixel dimensions for the chosen aspect ratio and resolution preset.
 */
export function getVideoDimensions(
  aspect: VideoAspectRatio,
  resolution: VideoResolution,
): VideoDimensions {
  if (aspect === '9:16') {
    return resolution === '1080p'
      ? { width: 1080, height: 1920 }
      : { width: 720, height: 1280 };
  }
  return resolution === '1080p'
    ? { width: 1920, height: 1080 }
    : { width: 1280, height: 720 };
}

/**
 * Compute target H.264 video bitrate (bps) scaled by resolution and frame rate.
 */
export function computeVideoBitrate(
  width: number,
  height: number,
  fps: VideoFps,
): number {
  const is1080p = width * height >= 1920 * 1080;
  if (is1080p) {
    return fps >= 60 ? 10_000_000 : 7_500_000;
  }
  return fps >= 60 ? 6_000_000 : 4_500_000;
}

function hasWebCodecsRuntime(): boolean {
  return (
    typeof VideoEncoder === 'function' &&
    typeof AudioEncoder === 'function' &&
    typeof VideoFrame === 'function' &&
    typeof AudioData === 'function' &&
    typeof VideoEncoder.isConfigSupported === 'function' &&
    typeof AudioEncoder.isConfigSupported === 'function'
  );
}

async function findSupportedVideoConfig(
  width: number,
  height: number,
  fps: VideoFps,
): Promise<VideoEncoderConfig | null> {
  const bitrate = computeVideoBitrate(width, height, fps);
  const highDemand = Math.max(width, height) > 1280 || fps > 30;
  const codecs = highDemand ? HIGH_DEMAND_VIDEO_CODECS : STANDARD_VIDEO_CODECS;

  const optionSets: Array<Pick<VideoEncoderConfig, 'latencyMode' | 'avc'>> = [
    { latencyMode: 'realtime', avc: { format: 'avc' } },
    { latencyMode: 'realtime' },
    { avc: { format: 'avc' } },
    {},
  ];

  for (const extra of optionSets) {
    for (const codec of codecs) {
      const candidate: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        ...extra,
      };
      try {
        const support = await VideoEncoder.isConfigSupported(candidate);
        if (support?.supported) {
          return support.config ? { ...support.config } : candidate;
        }
      } catch {
        // Probe next candidate when browser rejects a codec string or option.
      }
    }
  }

  return null;
}

async function findSupportedAudioConfig(
  sampleRate: number,
): Promise<AudioEncoderConfig | null> {
  const normalizedRate = Math.round(sampleRate);
  for (const bitrate of AAC_BITRATE_CANDIDATES) {
    const candidate: AudioEncoderConfig = {
      codec: 'mp4a.40.2',
      sampleRate: normalizedRate,
      numberOfChannels: 2,
      bitrate,
    };
    try {
      const support = await AudioEncoder.isConfigSupported(candidate);
      if (support?.supported) {
        return support.config ? { ...support.config } : candidate;
      }
    } catch {
      // Probe next bitrate candidate.
    }
  }

  return null;
}

/**
 * Probe WebCodecs H.264 + AAC support and return matched encoder configurations if available.
 */
export async function resolveWebCodecsConfigs(
  width: number,
  height: number,
  fps: VideoFps,
  sampleRate: number,
): Promise<WebCodecsExportConfigs | null> {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(fps) ||
    !Number.isFinite(sampleRate) ||
    width <= 0 ||
    height <= 0 ||
    fps <= 0 ||
    sampleRate <= 0
  ) {
    return null;
  }

  if (!hasWebCodecsRuntime()) {
    return null;
  }

  const [video, audio] = await Promise.all([
    findSupportedVideoConfig(width, height, fps),
    findSupportedAudioConfig(sampleRate),
  ]);

  if (!video || !audio) {
    return null;
  }

  return { video, audio };
}

/**
 * Select the highest-quality supported WebM MIME type for `MediaRecorder`, or `null` if unavailable.
 */
export function selectMediaRecorderMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') {
    return null;
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  for (const mime of WEBM_MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Continue checking fallback MIME strings.
    }
  }
  return null;
}

/**
 * Detect the best supported client-side video export pipeline for the given target parameters.
 */
export async function detectVideoExportStrategy(
  width: number,
  height: number,
  fps: VideoFps,
  sampleRate: number,
): Promise<VideoExportStrategy> {
  const webCodecs = await resolveWebCodecsConfigs(width, height, fps, sampleRate);
  if (webCodecs) {
    return 'webcodecs-mp4';
  }

  if (selectMediaRecorderMimeType() !== null) {
    return 'mediarecorder-webm';
  }

  return 'unsupported';
}
