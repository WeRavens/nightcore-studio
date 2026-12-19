import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { computeFrameSpectrumAndWave } from '../audio/fft';
import { clampSpeed } from '../audio/math';
import { renderTransformedAudio } from '../audio/offlineRenderer';
import type {
  EditorParams,
  LyricCue,
  SampleRateOption,
  VideoConfig,
  VisualizerConfig,
} from '../types/studio';
import { getActiveLyric, parseLyrics } from '../video/lyricsParser';
import {
  VisualizerRenderer,
  type ActiveLyricOverlay,
} from '../visualizer/visualizerRenderer';
import {
  computeVideoBitrate,
  getVideoDimensions,
  resolveWebCodecsConfigs,
  selectMediaRecorderMimeType,
  type WebCodecsExportConfigs,
} from './videoCapabilities';

const MAX_VIDEO_QUEUE_SIZE = 8;
const MAX_AUDIO_QUEUE_SIZE = 32;
const AUDIO_CHUNK_FRAMES = 4096;
const YIELD_FRAME_INTERVAL = 8;

export type VideoExportStage =
  | 'rendering-audio'
  | 'encoding-video'
  | 'muxing'
  | 'recording-fallback';

export interface VideoExportOptions {
  buffer: AudioBuffer;
  params: EditorParams;
  visualizerConfig: VisualizerConfig & {
    artworkBlob?: Blob | null;
    artworkUrl?: string | null;
  };
  videoConfig: VideoConfig;
  artwork?: CanvasImageSource | Blob | null;
  watermark?: CanvasImageSource | Blob | null;
  watermarkUrl?: string | null;
  sampleRate?: SampleRateOption;
  signal?: AbortSignal;
  onProgress?: (progress: number, stage?: VideoExportStage) => void;
}

export interface VideoExportResult {
  blob: Blob;
  format: 'mp4' | 'webm';
  width: number;
  height: number;
}

/**
 * Raised when a video export is aborted via `AbortSignal`.
 */
export class VideoExportCancelledError extends Error {
  constructor(message = 'Video export was cancelled.') {
    super(message);
    this.name = 'VideoExportCancelledError';
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new VideoExportCancelledError();
  }
}

function resolveSampleRate(
  buffer: AudioBuffer,
  requested?: SampleRateOption,
): SampleRateOption {
  if (requested === 44100 || requested === 48000) {
    return requested;
  }
  return buffer.sampleRate === 48000 ? 48000 : 44100;
}

interface RenderSurface {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: CanvasRenderingContext2D;
}

function createRenderSurface(width: number, height: number): RenderSurface {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context for video rendering.');
    }
    return { canvas, ctx };
  }

  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D | null;
    if (!ctx) {
      throw new Error('Could not acquire OffscreenCanvas 2D context for video rendering.');
    }
    return { canvas, ctx };
  }

  throw new Error('Canvas 2D rendering surface is unavailable in this environment.');
}

interface ResolvedArtwork {
  image: CanvasImageSource | null;
  cleanup: () => void;
}

function loadImageFromUrl(url: string, signal?: AbortSignal): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }
    const img = new Image();
    const onAbort = () => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    img.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(img);
    };
    img.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      resolve(null);
    };
    img.src = url;
  });
}

function isBlobInstance(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob;
}

async function resolveImageSource(
  explicitImage: CanvasImageSource | Blob | null | undefined,
  fallbackBlob: Blob | null | undefined,
  fallbackUrl: string | null | undefined,
  signal?: AbortSignal,
): Promise<ResolvedArtwork> {
  const noop = () => {};

  if (explicitImage && !isBlobInstance(explicitImage)) {
    return { image: explicitImage, cleanup: noop };
  }

  const blob = isBlobInstance(explicitImage) ? explicitImage : fallbackBlob ?? null;

  if (blob) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(blob);
        if (signal?.aborted) {
          bitmap.close();
          throw new VideoExportCancelledError();
        }
        return {
          image: bitmap,
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // Ignore already-closed bitmap.
            }
          },
        };
      } catch (err) {
        if (err instanceof VideoExportCancelledError) {
          throw err;
        }
        // Fall through to HTMLImageElement loader when createImageBitmap fails.
      }
    }

    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(blob);
      try {
        const img = await loadImageFromUrl(objectUrl, signal);
        throwIfAborted(signal);
        return {
          image: img,
          cleanup: () => URL.revokeObjectURL(objectUrl),
        };
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        throw err;
      }
    }
  }

  if (fallbackUrl) {
    const img = await loadImageFromUrl(fallbackUrl, signal);
    throwIfAborted(signal);
    return { image: img, cleanup: noop };
  }

  return { image: null, cleanup: noop };
}

async function resolveArtworkSource(
  options: VideoExportOptions,
): Promise<ResolvedArtwork> {
  return resolveImageSource(
    options.artwork,
    options.visualizerConfig.artworkBlob,
    options.visualizerConfig.artworkUrl,
    options.signal,
  );
}

async function resolveWatermarkSource(
  options: VideoExportOptions,
): Promise<ResolvedArtwork> {
  return resolveImageSource(
    options.watermark,
    null,
    options.watermarkUrl,
    options.signal,
  );
}

function closeEncoderSafely(
  encoder: { close: () => void; state?: string } | null,
): void {
  if (!encoder) {
    return;
  }
  if (encoder.state === 'closed') {
    return;
  }
  try {
    encoder.close();
  } catch {
    // Ignore errors when encoder is already closed or errored.
  }
}

function yieldToMacrotask(signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, 0);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new VideoExportCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function waitForEncoderDequeue(
  encoder: EventTarget,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      if (typeof encoder.removeEventListener === 'function') {
        encoder.removeEventListener('dequeue', onDequeue);
      }
      signal?.removeEventListener('abort', onAbort);
    };

    const onDequeue = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new VideoExportCancelledError());
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }, 15);

    if (typeof encoder.addEventListener === 'function') {
      encoder.addEventListener('dequeue', onDequeue, { once: true });
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function waitForEncoderQueueSpace(
  encoder: EventTarget & { encodeQueueSize?: number; state?: string },
  maxQueueSize: number,
  signal: AbortSignal | undefined,
  getError: () => Error | null,
): Promise<void> {
  while (
    (encoder.encodeQueueSize ?? 0) >= maxQueueSize &&
    encoder.state === 'configured' &&
    !getError() &&
    !signal?.aborted
  ) {
    await waitForEncoderDequeue(encoder, signal);
  }
  throwIfAborted(signal);
  const err = getError();
  if (err) {
    throw err;
  }
}

async function raceWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  throwIfAborted(signal);
  if (!signal) {
    return promise;
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      // Suppress rejection from the underlying promise if encoder.close() cancels flush().
      promise.catch(() => {});
      reject(new VideoExportCancelledError());
    };

    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function resolveActiveLyricOverlay(
  cues: readonly LyricCue[],
  frameTimeSec: number,
  effectiveSpeed: number,
  videoConfig: VideoConfig,
): ActiveLyricOverlay | null {
  if (cues.length === 0) {
    return null;
  }
  const lyricRes = getActiveLyric(cues, frameTimeSec, {
    speed: effectiveSpeed,
    syncToSpeed: videoConfig.lyricsSyncToSpeed ?? true,
    offsetSec: videoConfig.lyricsOffsetSec ?? 0,
  });
  if (!lyricRes.current) {
    return null;
  }
  return {
    currentText: lyricRes.current.text,
    nextText: lyricRes.next?.text,
    progress: lyricRes.progress,
  };
}

async function exportWithWebCodecs(
  renderedBuffer: AudioBuffer,
  configs: WebCodecsExportConfigs,
  width: number,
  height: number,
  artworkImage: CanvasImageSource | null,
  watermarkImage: CanvasImageSource | null,
  options: VideoExportOptions,
): Promise<VideoExportResult> {
  const { visualizerConfig, videoConfig, signal, onProgress } = options;
  const fps = videoConfig.fps;
  const sampleRate = renderedBuffer.sampleRate;
  const { canvas, ctx } = createRenderSurface(width, height);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: fps,
    },
    audio: {
      codec: 'aac',
      numberOfChannels: 2,
      sampleRate,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;
  let encoderError: Error | null = null;
  let audioTimestampShiftUs: number | null = null;

  try {
    throwIfAborted(signal);

    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        try {
          muxer.addVideoChunk(chunk, meta);
        } catch (err) {
          if (!encoderError) {
            encoderError = err instanceof Error ? err : new Error(String(err));
          }
        }
      },
      error: (err) => {
        if (!encoderError) {
          encoderError = err instanceof Error ? err : new Error(String(err));
        }
      },
    });
    videoEncoder.configure(configs.video);

    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        try {
          if (audioTimestampShiftUs === null) {
            audioTimestampShiftUs = chunk.timestamp < 0 ? -chunk.timestamp : 0;
          }
          const adjustedTimestamp =
            audioTimestampShiftUs > 0
              ? Math.max(0, chunk.timestamp + audioTimestampShiftUs)
              : undefined;
          muxer.addAudioChunk(chunk, meta, adjustedTimestamp);
        } catch (err) {
          if (!encoderError) {
            encoderError = err instanceof Error ? err : new Error(String(err));
          }
        }
      },
      error: (err) => {
        if (!encoderError) {
          encoderError = err instanceof Error ? err : new Error(String(err));
        }
      },
    });
    audioEncoder.configure(configs.audio);

    const left = renderedBuffer.getChannelData(0);
    const right =
      renderedBuffer.numberOfChannels > 1 ? renderedBuffer.getChannelData(1) : left;
    const durationSec = renderedBuffer.length / sampleRate;
    const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
    const renderer = new VisualizerRenderer();
    const parsedLyrics = videoConfig.lyricsText ? parseLyrics(videoConfig.lyricsText) : [];
    const effectiveSpeed = clampSpeed(options.params.speed);

    for (let frameIndex = 0; frameIndex < totalFrames; frameIndex++) {
      throwIfAborted(signal);
      if (encoderError) {
        throw encoderError;
      }

      await waitForEncoderQueueSpace(
        videoEncoder,
        MAX_VIDEO_QUEUE_SIZE,
        signal,
        () => encoderError,
      );

      const timeSeconds = frameIndex / fps;
      const { frequencyData, timeDomainData } = computeFrameSpectrumAndWave(
        left,
        right,
        sampleRate,
        timeSeconds,
      );
      const activeLyric = resolveActiveLyricOverlay(
        parsedLyrics,
        timeSeconds,
        effectiveSpeed,
        videoConfig,
      );

      renderer.renderFrame(ctx, {
        width,
        height,
        frequencyData,
        timeDomainData,
        config: visualizerConfig,
        artwork: artworkImage,
        timeSeconds,
        title: videoConfig.title,
        subtitle: videoConfig.subtitle,
        textPosition: videoConfig.textPosition,
        isPlaying: true,
        particleEffect: videoConfig.particleEffect,
        particleIntensity: videoConfig.particleIntensity,
        activeLyric,
        lyricsPosition: videoConfig.lyricsPosition,
        watermark: watermarkImage,
        watermarkPosition: videoConfig.watermarkPosition,
        watermarkOpacity: videoConfig.watermarkOpacity,
        watermarkSizePercent: videoConfig.watermarkSizePercent,
      });

      const timestampUs = Math.round((frameIndex * 1_000_000) / fps);
      const nextTimestampUs = Math.round(((frameIndex + 1) * 1_000_000) / fps);
      const frameDurationUs = Math.max(1, nextTimestampUs - timestampUs);
      const keyFrame = frameIndex % (fps * 2) === 0;

      let frame: VideoFrame | null = null;
      try {
        frame = new VideoFrame(canvas as CanvasImageSource, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });
        videoEncoder.encode(frame, { keyFrame });
      } finally {
        frame?.close();
      }

      onProgress?.(0.15 + ((frameIndex + 1) / totalFrames) * 0.7, 'encoding-video');
      throwIfAborted(signal);

      if (frameIndex % YIELD_FRAME_INTERVAL === YIELD_FRAME_INTERVAL - 1) {
        await yieldToMacrotask(signal);
      }
    }

    const totalSamples = renderedBuffer.length;
    let offset = 0;
    while (offset < totalSamples) {
      throwIfAborted(signal);
      if (encoderError) {
        throw encoderError;
      }

      await waitForEncoderQueueSpace(
        audioEncoder,
        MAX_AUDIO_QUEUE_SIZE,
        signal,
        () => encoderError,
      );

      const chunkFrames = Math.min(AUDIO_CHUNK_FRAMES, totalSamples - offset);
      const planar = new Float32Array(chunkFrames * 2);
      planar.set(left.subarray(offset, offset + chunkFrames), 0);
      planar.set(right.subarray(offset, offset + chunkFrames), chunkFrames);

      const timestampUs = Math.round((offset / sampleRate) * 1_000_000);
      let audioData: AudioData | null = null;
      try {
        audioData = new AudioData({
          format: 'f32-planar',
          sampleRate,
          numberOfFrames: chunkFrames,
          numberOfChannels: 2,
          timestamp: timestampUs,
          data: planar,
        });
        audioEncoder.encode(audioData);
      } finally {
        audioData?.close();
      }

      offset += chunkFrames;
      onProgress?.(0.85 + (offset / totalSamples) * 0.1, 'muxing');
      throwIfAborted(signal);
    }

    throwIfAborted(signal);
    if (encoderError) {
      throw encoderError;
    }

    await raceWithAbort(
      Promise.all([videoEncoder.flush(), audioEncoder.flush()]),
      signal,
    );

    throwIfAborted(signal);
    if (encoderError) {
      throw encoderError;
    }

    muxer.finalize();
    onProgress?.(1, 'muxing');

    return {
      blob: new Blob([target.buffer], { type: 'video/mp4' }),
      format: 'mp4',
      width,
      height,
    };
  } finally {
    closeEncoderSafely(videoEncoder);
    closeEncoderSafely(audioEncoder);
  }
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof globalThis === 'undefined') {
    return null;
  }
  const ctor =
    globalThis.AudioContext ??
    (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return typeof ctor === 'function' ? ctor : null;
}

function createMediaRecorderInstance(
  stream: MediaStream,
  mimeType: string,
  videoBitsPerSecond: number,
): MediaRecorder {
  try {
    return new MediaRecorder(stream, { mimeType, videoBitsPerSecond });
  } catch {
    try {
      return new MediaRecorder(stream, { mimeType });
    } catch {
      return new MediaRecorder(stream);
    }
  }
}

async function exportWithMediaRecorder(
  renderedBuffer: AudioBuffer,
  width: number,
  height: number,
  artworkImage: CanvasImageSource | null,
  watermarkImage: CanvasImageSource | null,
  options: VideoExportOptions,
): Promise<VideoExportResult> {
  const { visualizerConfig, videoConfig, signal, onProgress } = options;
  const fps = videoConfig.fps;
  const mimeType = selectMediaRecorderMimeType();
  const AudioCtx = getAudioContextConstructor();

  if (
    !mimeType ||
    !AudioCtx ||
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function'
  ) {
    throw new Error(
      'MediaRecorder WebM fallback is unavailable in this environment.',
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for WebM recording.');
  }
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('HTMLCanvasElement.captureStream is unavailable in this browser.');
  }

  let audioCtx: AudioContext;
  try {
    audioCtx = new AudioCtx({ sampleRate: renderedBuffer.sampleRate });
  } catch {
    audioCtx = new AudioCtx();
  }

  const left = renderedBuffer.getChannelData(0);
  const right =
    renderedBuffer.numberOfChannels > 1 ? renderedBuffer.getChannelData(1) : left;
  const sampleRate = renderedBuffer.sampleRate;
  const durationSec = Math.max(0.01, renderedBuffer.length / sampleRate);
  const renderer = new VisualizerRenderer();
  const parsedLyrics = videoConfig.lyricsText ? parseLyrics(videoConfig.lyricsText) : [];
  const effectiveSpeed = clampSpeed(options.params.speed);

  const drawAtTime = (timeSec: number) => {
    const clampedTime = Math.min(durationSec, Math.max(0, timeSec));
    const { frequencyData, timeDomainData } = computeFrameSpectrumAndWave(
      left,
      right,
      sampleRate,
      clampedTime,
    );
    const activeLyric = resolveActiveLyricOverlay(
      parsedLyrics,
      clampedTime,
      effectiveSpeed,
      videoConfig,
    );
    renderer.renderFrame(ctx, {
      width,
      height,
      frequencyData,
      timeDomainData,
      config: visualizerConfig,
      artwork: artworkImage,
      timeSeconds: clampedTime,
      title: videoConfig.title,
      subtitle: videoConfig.subtitle,
      textPosition: videoConfig.textPosition,
      isPlaying: true,
      particleEffect: videoConfig.particleEffect,
      particleIntensity: videoConfig.particleIntensity,
      activeLyric,
      lyricsPosition: videoConfig.lyricsPosition,
      watermark: watermarkImage,
      watermarkPosition: videoConfig.watermarkPosition,
      watermarkOpacity: videoConfig.watermarkOpacity,
      watermarkSizePercent: videoConfig.watermarkSizePercent,
    });
  };

  let videoStream: MediaStream | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  let combinedStream: MediaStream | null = null;
  let sourceNode: AudioBufferSourceNode | null = null;
  let recorder: MediaRecorder | null = null;
  let drawTimer: ReturnType<typeof setInterval> | null = null;
  let safetyTimer: ReturnType<typeof setTimeout> | null = null;
  let abortListener: (() => void) | null = null;

  try {
    throwIfAborted(signal);

    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      await audioCtx.resume().catch(() => {});
    }
    throwIfAborted(signal);

    drawAtTime(0);
    videoStream = canvas.captureStream(fps);
    audioDest = audioCtx.createMediaStreamDestination();
    sourceNode = audioCtx.createBufferSource();
    sourceNode.buffer = renderedBuffer;
    sourceNode.connect(audioDest);

    const tracks = [
      ...videoStream.getVideoTracks(),
      ...audioDest.stream.getAudioTracks(),
    ];
    combinedStream =
      typeof MediaStream === 'function' ? new MediaStream(tracks) : videoStream;

    const bitrate = computeVideoBitrate(width, height, fps);
    recorder = createMediaRecorderInstance(combinedStream, mimeType, bitrate);
    const chunks: BlobPart[] = [];

    const resultBlob = await new Promise<Blob>((resolve, reject) => {
      let finished = false;
      let aborted = false;

      const stopTimers = () => {
        if (drawTimer !== null) {
          clearInterval(drawTimer);
          drawTimer = null;
        }
        if (safetyTimer !== null) {
          clearTimeout(safetyTimer);
          safetyTimer = null;
        }
      };

      const finishStop = () => {
        if (finished) return;
        finished = true;
        stopTimers();
        if (aborted || signal?.aborted) {
          reject(new VideoExportCancelledError());
          return;
        }
        const resolvedMime = recorder?.mimeType || mimeType || 'video/webm';
        resolve(new Blob(chunks, { type: resolvedMime }));
      };

      const triggerStop = () => {
        stopTimers();
        if (recorder && recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            finishStop();
          }
        } else {
          finishStop();
        }
      };

      abortListener = () => {
        if (finished) return;
        aborted = true;
        stopTimers();
        try {
          sourceNode?.stop();
        } catch {
          // Ignore if source already stopped.
        }
        if (recorder && recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // Fall through to reject below.
          }
        }
        if (!finished) {
          finished = true;
          reject(new VideoExportCancelledError());
        }
      };

      if (signal) {
        if (signal.aborted) {
          abortListener();
          return;
        }
        signal.addEventListener('abort', abortListener, { once: true });
      }

      recorder!.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };
      recorder!.onerror = (event: Event) => {
        if (finished) return;
        finished = true;
        stopTimers();
        const err = (event as { error?: unknown }).error;
        reject(
          err instanceof Error
            ? err
            : new Error('MediaRecorder encountered an error while exporting WebM.'),
        );
      };
      recorder!.onstop = finishStop;

      const startAudioTime = audioCtx.currentTime;
      const startWallMs = Date.now();
      const intervalMs = Math.max(10, Math.floor(1000 / fps));

      drawTimer = setInterval(() => {
        if (finished || aborted) return;
        const audioElapsed = audioCtx.currentTime - startAudioTime;
        const wallElapsed = (Date.now() - startWallMs) / 1000;
        const elapsedSec = audioElapsed > 0 ? audioElapsed : wallElapsed;
        drawAtTime(elapsedSec);
        const ratio = Math.min(1, elapsedSec / durationSec);
        onProgress?.(0.15 + ratio * 0.8, 'recording-fallback');
      }, intervalMs);

      sourceNode!.onended = () => {
        if (!aborted) {
          drawAtTime(durationSec);
          onProgress?.(0.95, 'recording-fallback');
        }
        triggerStop();
      };

      recorder!.start(250);
      sourceNode!.start(0);

      // Guard against environments where AudioBufferSourceNode.onended fails to fire.
      safetyTimer = setTimeout(() => {
        if (!finished && !aborted) {
          triggerStop();
        }
      }, Math.ceil(durationSec * 1000) + 1000);
    });

    throwIfAborted(signal);
    onProgress?.(1, 'recording-fallback');

    return {
      blob: resultBlob,
      format: 'webm',
      width,
      height,
    };
  } finally {
    if (drawTimer !== null) {
      clearInterval(drawTimer);
    }
    if (safetyTimer !== null) {
      clearTimeout(safetyTimer);
    }
    if (abortListener && signal) {
      signal.removeEventListener('abort', abortListener);
    }
    if (sourceNode) {
      sourceNode.onended = null;
      try {
        sourceNode.stop();
      } catch {
        // Ignore if source was never started or already stopped.
      }
      try {
        sourceNode.disconnect();
      } catch {
        // Ignore disconnect errors.
      }
    }
    for (const stream of [combinedStream, videoStream, audioDest?.stream ?? null]) {
      if (stream && typeof stream.getTracks === 'function') {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            // Ignore track stop errors.
          }
        }
      }
    }
    if (typeof audioCtx.close === 'function') {
      await audioCtx.close().catch(() => {});
    }
  }
}

/**
 * Render transformed Nightcore audio offline and export a synchronized music video
 * using faster-than-realtime WebCodecs (`video/mp4` via `mp4-muxer`), or falling
 * back to `MediaRecorder` (`video/webm`) when WebCodecs is unavailable.
 */
export async function exportMusicVideo(
  options: VideoExportOptions,
): Promise<VideoExportResult> {
  const { buffer, params, videoConfig, signal, onProgress } = options;

  throwIfAborted(signal);

  const { width, height } = getVideoDimensions(
    videoConfig.aspectRatio,
    videoConfig.resolution,
  );
  const targetSampleRate = resolveSampleRate(buffer, options.sampleRate);

  const initialWebCodecsConfigs = await resolveWebCodecsConfigs(
    width,
    height,
    videoConfig.fps,
    targetSampleRate,
  );
  const fallbackMime = initialWebCodecsConfigs ? null : selectMediaRecorderMimeType();

  if (!initialWebCodecsConfigs && !fallbackMime) {
    throw new Error(
      'Video export is not supported in this browser (WebCodecs and MediaRecorder WebM are unavailable).',
    );
  }

  onProgress?.(0.05, 'rendering-audio');
  const renderedBuffer = await renderTransformedAudio(buffer, params, targetSampleRate);
  throwIfAborted(signal);

  const { image: artworkImage, cleanup: cleanupArtwork } = await resolveArtworkSource(options);
  let cleanupWatermark: () => void = () => {};

  try {
    const resolvedWatermark = await resolveWatermarkSource(options);
    const watermarkImage = resolvedWatermark.image;
    cleanupWatermark = resolvedWatermark.cleanup;

    throwIfAborted(signal);
    onProgress?.(0.15, initialWebCodecsConfigs ? 'encoding-video' : 'recording-fallback');
    throwIfAborted(signal);

    const actualSampleRate = renderedBuffer.sampleRate || targetSampleRate;
    const webCodecsConfigs =
      initialWebCodecsConfigs && actualSampleRate === targetSampleRate
        ? initialWebCodecsConfigs
        : await resolveWebCodecsConfigs(
            width,
            height,
            videoConfig.fps,
            actualSampleRate,
          );

    if (webCodecsConfigs) {
      return await exportWithWebCodecs(
        renderedBuffer,
        webCodecsConfigs,
        width,
        height,
        artworkImage,
        watermarkImage,
        options,
      );
    }

    return await exportWithMediaRecorder(
      renderedBuffer,
      width,
      height,
      artworkImage,
      watermarkImage,
      options,
    );
  } finally {
    cleanupWatermark();
    cleanupArtwork();
  }
}
