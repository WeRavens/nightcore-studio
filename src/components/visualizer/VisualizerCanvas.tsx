import { useEffect, useRef } from 'react';
import { getAudioEngine } from '../../audio/hybridAudioEngine';
import { useAudioStore } from '../../stores/audioStore';
import { useVisualizerStore } from '../../stores/visualizerStore';
import type { VideoAspectRatio } from '../../types/studio';
import {
  VisualizerRenderer,
  type VideoTextPosition,
} from '../../visualizer/visualizerRenderer';

export interface VisualizerCanvasProps {
  className?: string;
  title?: string;
  subtitle?: string;
  textPosition?: VideoTextPosition;
  aspectRatio?: VideoAspectRatio;
}

/**
 * Live 60fps Canvas 2D audio visualizer reading live FFT/waveform data from
 * `HybridAudioEngine` and configuration from `useVisualizerStore`.
 */
export function VisualizerCanvas({
  className = '',
  title,
  subtitle,
  textPosition,
  aspectRatio,
}: VisualizerCanvasProps) {
  const config = useVisualizerStore((state) => state.config);
  const isPlaying = useAudioStore((state) => state.isPlaying);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<VisualizerRenderer | null>(null);
  const artworkRef = useRef<HTMLImageElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 640,
    height: 360,
    dpr: 1,
  });

  const latestRef = useRef({
    config,
    isPlaying,
    title,
    subtitle,
    textPosition,
  });
  latestRef.current = {
    config,
    isPlaying,
    title,
    subtitle,
    textPosition,
  };

  // Load cover artwork whenever artworkUrl changes without reallocating per frame.
  useEffect(() => {
    const url = config.artworkUrl;
    if (!url || typeof Image === 'undefined') {
      artworkRef.current = null;
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) {
        artworkRef.current = img;
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        artworkRef.current = null;
      }
    };
    img.src = url;

    return () => {
      cancelled = true;
    };
  }, [config.artworkUrl]);

  // Synchronize canvas backing store resolution with container layout size and DPR.
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) {
      return;
    }

    const syncCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      const cssW = rect.width > 0 ? rect.width : container.clientWidth || 640;
      const cssH = rect.height > 0 ? rect.height : container.clientHeight || 360;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const pixelW = Math.max(1, Math.round(cssW * dpr));
      const pixelH = Math.max(1, Math.round(cssH * dpr));

      sizeRef.current = { width: cssW, height: cssH, dpr };
      if (canvas.width !== pixelW) {
        canvas.width = pixelW;
      }
      if (canvas.height !== pixelH) {
        canvas.height = pixelH;
      }
    };

    syncCanvasSize();

    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(() => {
        syncCanvasSize();
      });
      observer.observe(container);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', syncCanvasSize);
    return () => window.removeEventListener('resize', syncCanvasSize);
  }, [aspectRatio]);

  // Drive the 60fps requestAnimationFrame loop through the shared VisualizerRenderer.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    if (!rendererRef.current) {
      rendererRef.current = new VisualizerRenderer();
    }
    const renderer = rendererRef.current;
    let rafId: number | null = null;
    let disposed = false;

    const drawFrame = (timestampMs: number) => {
      if (disposed) {
        return;
      }

      const { width, height, dpr } = sizeRef.current;
      const {
        config: currentConfig,
        isPlaying: playing,
        title: currentTitle,
        subtitle: currentSubtitle,
        textPosition: currentTextPosition,
      } = latestRef.current;

      const engine = getAudioEngine();
      const frequencyData = engine.getFrequencyData();
      const timeDomainData = engine.getTimeDomainData();

      if (typeof ctx.setTransform === 'function') {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      renderer.renderFrame(ctx, {
        width,
        height,
        frequencyData,
        timeDomainData,
        config: currentConfig,
        artwork: artworkRef.current,
        timeSeconds: timestampMs / 1000,
        title: currentTitle,
        subtitle: currentSubtitle,
        textPosition: currentTextPosition,
        isPlaying: playing,
      });

      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(drawFrame);
    } else {
      drawFrame(0);
    }

    return () => {
      disposed = true;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
    };
  }, []);

  const aspectClass =
    aspectRatio === '9:16'
      ? 'aspect-[9/16]'
      : aspectRatio === '16:9'
        ? 'aspect-video'
        : '';

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#050811] shadow-[0_0_40px_rgba(37,99,235,0.08)] ${aspectClass} ${className}`.trim()}
    >
      <canvas
        ref={canvasRef}
        aria-label="Audio visualizer"
        className="block h-full w-full"
      />
    </div>
  );
}
