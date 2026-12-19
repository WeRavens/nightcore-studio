import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Music2, Sliders } from 'lucide-react';
import { computeTransformedDuration } from '../audio/math';
import { VideoSettingsPanel } from '../components/video/VideoSettingsPanel';
import { VisualizerCanvas } from '../components/visualizer/VisualizerCanvas';
import { WaveformTimeline } from '../components/visualizer/WaveformTimeline';
import { formatBytes } from '../components/layout/studioFormatters';
import { sanitizeBaseTrackName } from '../export/audioExporter';
import {
  detectVideoExportStrategy,
  getVideoDimensions,
  type VideoExportStrategy,
} from '../export/videoCapabilities';
import {
  exportMusicVideo,
  VideoExportCancelledError,
  type VideoExportStage,
} from '../export/videoExporter';
import { saveExportedBlob } from '../storage/fileSaveAdapter';
import { StorageQuotaError } from '../storage/studioStorage';
import { useAudioStore } from '../stores/audioStore';
import { useEditorStore } from '../stores/editorStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useUiStore } from '../stores/uiStore';
import { useVideoMakerStore } from '../stores/videoMakerStore';
import { useVisualizerStore } from '../stores/visualizerStore';
import { parseLyrics } from '../video/lyricsParser';

/**
 * Music Video Maker view displaying a live aspect-ratio (`16:9` / `9:16`) VisualizerCanvas stage
 * alongside export settings and cancelable WebCodecs MP4 / MediaRecorder WebM rendering.
 */
export function VideoMakerView() {
  const buffer = useAudioStore((state) => state.buffer);
  const fileName = useAudioStore((state) => state.fileName);
  const duration = useAudioStore((state) => state.duration);
  const loadDemoTrack = useAudioStore((state) => state.loadDemoTrack);

  const params = useEditorStore((state) => state.params);
  const visualizerConfig = useVisualizerStore((state) => state.config);

  const videoConfig = useVideoMakerStore((state) => state.config);
  const watermarkBlob = useVideoMakerStore((state) => state.watermarkBlob);
  const watermarkUrl = useVideoMakerStore((state) => state.watermarkUrl);
  const isRendering = useVideoMakerStore((state) => state.isRendering);
  const setRendering = useVideoMakerStore((state) => state.setRendering);
  const setRenderProgress = useVideoMakerStore((state) => state.setRenderProgress);

  const saveLibraryItem = useLibraryStore((state) => state.saveLibraryItem);

  const projectId = useUiStore((state) => state.projectId);
  const projectName = useUiStore((state) => state.projectName);
  const setProjectId = useUiStore((state) => state.setProjectId);
  const setProjectName = useUiStore((state) => state.setProjectName);
  const setRoute = useUiStore((state) => state.setRoute);
  const addToast = useUiStore((state) => state.addToast);

  const [strategy, setStrategy] = useState<VideoExportStrategy | null>(null);
  const [saveToLibrary, setSaveToLibrary] = useState(true);
  const [renderStage, setRenderStage] = useState<VideoExportStage | null>(null);
  const [estimatedRemainingSeconds, setEstimatedRemainingSeconds] = useState<
    number | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const renderStartedAtRef = useRef<number>(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      if (useVideoMakerStore.getState().isRendering) {
        useVideoMakerStore.getState().setRendering(false, 0);
      }
    };
  }, []);

  const dims = getVideoDimensions(videoConfig.aspectRatio, videoConfig.resolution);
  const targetSampleRate = buffer?.sampleRate === 48000 ? 48000 : 44100;
  const lyricsCues = useMemo(
    () => (videoConfig.lyricsText ? parseLyrics(videoConfig.lyricsText) : []),
    [videoConfig.lyricsText],
  );

  useEffect(() => {
    let cancelled = false;
    void detectVideoExportStrategy(
      dims.width,
      dims.height,
      videoConfig.fps,
      targetSampleRate,
    )
      .then((detected) => {
        if (!cancelled) {
          setStrategy(detected);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStrategy('unsupported');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dims.width, dims.height, videoConfig.fps, targetSampleRate]);

  const handleLoadDemo = async () => {
    if (isLoadingDemo) {
      return;
    }
    setIsLoadingDemo(true);
    setErrorMessage(null);
    try {
      await loadDemoTrack();
      if (!isMountedRef.current) {
        return;
      }
      setProjectId(null);
      setProjectName('Nightcore Demo');
      addToast('Loaded 128 BPM Nightcore Demo Track.', 'success');
    } catch (err) {
      if (isMountedRef.current) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to load demo track.',
        );
      }
    } finally {
      if (isMountedRef.current) {
        setIsLoadingDemo(false);
      }
    }
  };

  const handleCancelRender = () => {
    abortControllerRef.current?.abort();
  };

  const handleRenderVideo = async () => {
    if (!buffer || isRendering || abortControllerRef.current !== null) {
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    renderStartedAtRef.current = Date.now();

    setErrorMessage(null);
    setRenderStage('rendering-audio');
    setEstimatedRemainingSeconds(null);
    setRendering(true, 0);

    try {
      const result = await exportMusicVideo({
        buffer,
        params,
        visualizerConfig,
        videoConfig,
        watermark: watermarkBlob,
        watermarkUrl,
        signal: controller.signal,
        onProgress: (ratio, stage) => {
          if (!isMountedRef.current) {
            return;
          }
          const clampedRatio = Math.min(1, Math.max(0, ratio));
          setRenderProgress(Math.round(clampedRatio * 100));
          if (stage) {
            setRenderStage(stage);
          }
          if (clampedRatio > 0.05 && clampedRatio < 1) {
            const elapsedSec = (Date.now() - renderStartedAtRef.current) / 1000;
            setEstimatedRemainingSeconds(
              Math.max(0, (elapsedSec * (1 - clampedRatio)) / clampedRatio),
            );
          } else if (clampedRatio >= 1) {
            setEstimatedRemainingSeconds(0);
          }
        },
      });

      if (controller.signal.aborted || !isMountedRef.current) {
        throw new VideoExportCancelledError();
      }

      const rawBaseName =
        videoConfig.title.trim() ||
        (projectName && projectName !== 'Untitled Project'
          ? projectName
          : fileName) ||
        'Nightcore Video';
      const baseName = sanitizeBaseTrackName(rawBaseName);
      const suggestedName = `${baseName} [Nightcore Video].${result.format}`;
      const mimeType =
        result.format === 'mp4' ? 'video/mp4' : 'video/webm';

      let savedToLibrary = false;
      let quotaWarning: string | null = null;

      if (saveToLibrary) {
        const tailSec = params.reverbMix > 0 ? params.reverbDecay : 0;
        const videoDuration =
          computeTransformedDuration(duration, params.speed) + tailSec;
        try {
          await saveLibraryItem({
            projectId,
            title: baseName,
            type: 'video',
            format: result.format,
            blob: result.blob,
            sizeBytes: result.blob.size,
            duration: videoDuration,
            resolution: `${result.width}x${result.height}`,
          });
          savedToLibrary = true;
        } catch (err) {
          if (
            err instanceof StorageQuotaError ||
            (err instanceof Error && err.name === 'StorageQuotaError')
          ) {
            quotaWarning = err.message;
          } else {
            throw err;
          }
        }
      }

      const saveOutcome = await saveExportedBlob(
        result.blob,
        suggestedName,
        mimeType,
      );

      if (saveOutcome === 'cancelled') {
        if (quotaWarning) {
          addToast(
            'Export save cancelled. My Library storage is full.',
            'warning',
          );
        } else if (savedToLibrary) {
          addToast(
            'Save cancelled. Video was still saved to My Library.',
            'info',
          );
        } else {
          addToast('Video save cancelled.', 'info');
        }
      } else if (quotaWarning) {
        addToast(
          `Downloaded ${result.format.toUpperCase()} (${formatBytes(result.blob.size)}), but My Library storage is full.`,
          'warning',
        );
      } else if (savedToLibrary) {
        addToast(
          `Rendered ${result.format.toUpperCase()} (${result.width}×${result.height}) and saved to My Library.`,
          'success',
        );
      } else {
        addToast(
          `Rendered ${result.format.toUpperCase()} (${result.width}×${result.height}).`,
          'success',
        );
      }
    } catch (err) {
      if (
        err instanceof VideoExportCancelledError ||
        (err instanceof Error && err.name === 'VideoExportCancelledError')
      ) {
        addToast('Video rendering cancelled.', 'info');
        if (isMountedRef.current) {
          setErrorMessage(null);
        }
      } else {
        const message =
          err instanceof Error ? err.message : 'Failed to render music video.';
        if (isMountedRef.current) {
          setErrorMessage(message);
        }
        addToast(message, 'error');
      }
    } finally {
      abortControllerRef.current = null;
      setRendering(false, 0);
      if (isMountedRef.current) {
        setRenderStage(null);
        setEstimatedRemainingSeconds(null);
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Music Video Maker
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Render synchronized 16:9 YouTube or 9:16 TikTok/Reels music videos directly in your browser.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRoute('editor')}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-4 py-2 text-xs font-semibold text-[#F1F5F9] transition hover:border-[#22D3EE]/50 hover:text-[#22D3EE]"
        >
          <Sliders className="h-3.5 w-3.5 text-[#3B82F6]" />
          <span>Back to Editor</span>
        </button>
      </div>

      {/* Empty Audio Prompt */}
      {!buffer && (
        <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-dashed border-[rgba(56,189,248,0.24)] bg-[#0B1222] p-5 sm:flex-row">
          <div className="space-y-1 text-center sm:text-left">
            <div className="font-display text-sm font-semibold text-[#F1F5F9]">
              Load an audio track to render a music video
            </div>
            <p className="text-xs text-[#94A3B8]">
              Open a file from Dashboard or launch our 128 BPM Demo Track to preview and export right away.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isLoadingDemo}
              onClick={handleLoadDemo}
              className="inline-flex items-center gap-2 rounded-xl border border-[#22D3EE]/45 bg-[#111B30] px-4 py-2 text-xs font-semibold text-[#22D3EE] transition hover:border-[#22D3EE] hover:bg-[#06B6D4]/15 disabled:opacity-50"
            >
              {isLoadingDemo ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Music2 className="h-3.5 w-3.5" />
              )}
              <span>Try Demo Track</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Split Stage + Settings */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Live Aspect-Ratio Stage + Timeline */}
        <div className="space-y-4 xl:col-span-7">
          <div className="rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#94A3B8]">
                Live Video Stage Preview
              </span>
              <span className="font-mono-tech rounded-md border border-[rgba(56,189,248,0.18)] bg-[#111B30] px-2.5 py-0.5 text-[11px] font-semibold text-[#22D3EE]">
                {videoConfig.aspectRatio} · {dims.width}×{dims.height}
              </span>
            </div>

            <div
              data-testid="video-preview-stage"
              data-aspect-ratio={videoConfig.aspectRatio}
              className="flex min-h-[260px] items-center justify-center rounded-xl border border-[rgba(56,189,248,0.1)] bg-[#050811] p-4"
            >
              <div
                className={
                  videoConfig.aspectRatio === '9:16'
                    ? 'mx-auto w-full max-w-[300px] sm:max-w-[340px]'
                    : 'mx-auto w-full max-w-3xl'
                }
              >
                <VisualizerCanvas
                  aspectRatio={videoConfig.aspectRatio}
                  title={videoConfig.title || undefined}
                  subtitle={videoConfig.subtitle || undefined}
                  textPosition={videoConfig.textPosition}
                  particleEffect={videoConfig.particleEffect}
                  particleIntensity={videoConfig.particleIntensity}
                  lyricsCues={lyricsCues}
                  lyricsSyncToSpeed={videoConfig.lyricsSyncToSpeed}
                  lyricsOffsetSec={videoConfig.lyricsOffsetSec}
                  lyricsPosition={videoConfig.lyricsPosition}
                  watermarkUrl={watermarkUrl}
                  watermarkPosition={videoConfig.watermarkPosition}
                  watermarkOpacity={videoConfig.watermarkOpacity}
                  watermarkSizePercent={videoConfig.watermarkSizePercent}
                  className="w-full"
                />
              </div>
            </div>
          </div>

          <WaveformTimeline />
        </div>

        {/* Right: Video Settings & Render Deck */}
        <div className="xl:col-span-5">
          <VideoSettingsPanel
            strategy={strategy}
            saveToLibrary={saveToLibrary}
            onToggleSaveToLibrary={setSaveToLibrary}
            onRenderVideo={handleRenderVideo}
            onCancelRender={handleCancelRender}
            renderStage={renderStage}
            estimatedRemainingSeconds={estimatedRemainingSeconds}
            errorMessage={errorMessage}
          />
        </div>
      </div>
    </div>
  );
}
