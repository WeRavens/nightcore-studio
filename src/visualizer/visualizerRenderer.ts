import type {
  ParticleEffect,
  VideoConfig,
  VisualizerColorScheme,
  VisualizerConfig,
  VisualizerMode,
  WatermarkPosition,
} from '../types/studio';
import { drawParticleLayer } from './particleLayer';

export type VideoTextPosition = VideoConfig['textPosition'];
export type LyricsPosition = NonNullable<VideoConfig['lyricsPosition']>;

export interface ActiveLyricOverlay {
  currentText: string;
  nextText?: string;
  progress?: number;
}

export interface VisualizerFrameInput {
  width: number;
  height: number;
  frequencyData: Uint8Array;
  timeDomainData: Uint8Array;
  config: VisualizerConfig;
  artwork?: CanvasImageSource | null;
  artworkWidth?: number;
  artworkHeight?: number;
  timeSeconds?: number;
  title?: string;
  subtitle?: string;
  textPosition?: VideoTextPosition;
  isPlaying?: boolean;
  particleEffect?: ParticleEffect;
  particleIntensity?: number;
  activeLyric?: ActiveLyricOverlay | null;
  lyricsPosition?: LyricsPosition;
  watermark?: CanvasImageSource | null;
  watermarkWidth?: number;
  watermarkHeight?: number;
  watermarkPosition?: WatermarkPosition;
  watermarkOpacity?: number;
  watermarkSizePercent?: number;
}

interface ColorPalette {
  primary: string;
  bright: string;
  highlight: string;
  peak: string;
  glowRgba: string;
  softRgba: string;
}

interface AudioEnergies {
  bass: number;
  mid: number;
  high: number;
  overall: number;
}

const PALETTES: Record<VisualizerColorScheme, ColorPalette> = {
  'electric-blue': {
    primary: '#2563EB',
    bright: '#3B82F6',
    highlight: '#60A5FA',
    peak: '#38BDF8',
    glowRgba: 'rgba(59, 130, 246, 0.58)',
    softRgba: 'rgba(37, 99, 235, 0.20)',
  },
  'cyan-ice': {
    primary: '#06B6D4',
    bright: '#22D3EE',
    highlight: '#67E8F9',
    peak: '#E0F2FE',
    glowRgba: 'rgba(34, 211, 238, 0.58)',
    softRgba: 'rgba(6, 182, 212, 0.20)',
  },
  'dual-glow': {
    primary: '#2563EB',
    bright: '#3B82F6',
    highlight: '#22D3EE',
    peak: '#67E8F9',
    glowRgba: 'rgba(34, 211, 238, 0.54)',
    softRgba: 'rgba(37, 99, 235, 0.24)',
  },
};

const BG_DEEP = '#050811';
const BG_NAVY = '#0B1222';
const TEXT_PRIMARY = '#F1F5F9';
const TEXT_SECONDARY = '#94A3B8';
const GRID_LINE = 'rgba(56, 189, 248, 0.16)';

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

function getNumericDimension(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (
    raw &&
    typeof raw === 'object' &&
    'baseVal' in raw &&
    typeof (raw as { baseVal?: { value?: unknown } }).baseVal?.value === 'number'
  ) {
    return (raw as { baseVal: { value: number } }).baseVal.value;
  }
  return 0;
}

function resolveArtworkDimensions(
  artwork: CanvasImageSource | null | undefined,
  explicitWidth?: number,
  explicitHeight?: number,
): { width: number; height: number; ready: boolean } {
  if (!artwork) {
    return { width: 0, height: 0, ready: false };
  }

  const record = artwork as unknown as Record<string, unknown>;
  if ('complete' in record && record.complete === false) {
    return { width: 0, height: 0, ready: false };
  }

  const w =
    (typeof explicitWidth === 'number' && explicitWidth > 0 ? explicitWidth : 0) ||
    getNumericDimension(record.naturalWidth) ||
    getNumericDimension(record.videoWidth) ||
    getNumericDimension(record.width);

  const h =
    (typeof explicitHeight === 'number' && explicitHeight > 0 ? explicitHeight : 0) ||
    getNumericDimension(record.naturalHeight) ||
    getNumericDimension(record.videoHeight) ||
    getNumericDimension(record.height);

  if (w <= 0 || h <= 0) {
    return { width: 0, height: 0, ready: false };
  }

  return { width: w, height: h, ready: true };
}

function computeAudioEnergies(frequencyData: Uint8Array, timeDomainData: Uint8Array): AudioEnergies {
  const len = frequencyData ? frequencyData.length : 0;
  if (len === 0) {
    let waveEnergy = 0;
    if (timeDomainData && timeDomainData.length > 0) {
      let sumSq = 0;
      for (let i = 0; i < timeDomainData.length; i++) {
        const norm = (timeDomainData[i] - 128) / 128;
        sumSq += norm * norm;
      }
      waveEnergy = clamp(Math.sqrt(sumSq / timeDomainData.length) * 1.5, 0, 1);
    }
    return {
      bass: waveEnergy,
      mid: waveEnergy * 0.7,
      high: waveEnergy * 0.5,
      overall: waveEnergy,
    };
  }

  const bassEnd = Math.max(2, Math.min(len, Math.floor(len * 0.025) + 2));
  const midEnd = Math.max(bassEnd + 1, Math.min(len, Math.floor(len * 0.22)));
  const highEnd = Math.max(midEnd + 1, Math.min(len, Math.floor(len * 0.68)));

  let bassSum = 0;
  let bassPeak = 0;
  for (let i = 0; i < bassEnd; i++) {
    const v = frequencyData[i] / 255;
    bassSum += v;
    if (v > bassPeak) bassPeak = v;
  }
  const bassAvg = bassSum / bassEnd;
  const bass = clamp(bassAvg * 0.65 + bassPeak * 0.35, 0, 1);

  let midSum = 0;
  for (let i = bassEnd; i < midEnd; i++) {
    midSum += frequencyData[i] / 255;
  }
  const mid = midEnd > bassEnd ? clamp(midSum / (midEnd - bassEnd), 0, 1) : bass;

  let highSum = 0;
  for (let i = midEnd; i < highEnd; i++) {
    highSum += frequencyData[i] / 255;
  }
  const high = highEnd > midEnd ? clamp(highSum / (highEnd - midEnd), 0, 1) : mid * 0.5;

  const overall = clamp(bass * 0.45 + mid * 0.35 + high * 0.2, 0, 1);
  return { bass, mid, high, overall };
}

function sampleLogBands(frequencyData: Uint8Array, bandCount: number): Float32Array {
  const result = new Float32Array(bandCount);
  if (!frequencyData || frequencyData.length === 0 || bandCount <= 0) {
    return result;
  }

  const maxBin = Math.max(1, Math.floor(frequencyData.length * 0.72));
  const minBin = 1;

  for (let i = 0; i < bandCount; i++) {
    const t0 = i / bandCount;
    const t1 = (i + 1) / bandCount;
    // Perceptual logarithmic mapping weighted slightly toward low-mids and highs.
    const binStart = Math.floor(minBin * Math.pow(maxBin / minBin, t0));
    const rawEnd = Math.floor(minBin * Math.pow(maxBin / minBin, t1));
    const binEnd = Math.min(frequencyData.length, Math.max(binStart + 1, rawEnd));

    let sum = 0;
    let peak = 0;
    let count = 0;
    for (let b = Math.min(frequencyData.length - 1, binStart); b < binEnd; b++) {
      const val = frequencyData[b] / 255;
      sum += val;
      if (val > peak) peak = val;
      count++;
    }
    const avg = count > 0 ? sum / count : 0;
    result[i] = clamp(avg * 0.65 + peak * 0.35, 0, 1);
  }

  return result;
}

function smoothAdjacent(bands: Float32Array): Float32Array {
  const out = new Float32Array(bands.length);
  for (let i = 0; i < bands.length; i++) {
    const prev = i > 0 ? bands[i - 1] : bands[i];
    const next = i < bands.length - 1 ? bands[i + 1] : bands[i];
    out[i] = prev * 0.2 + bands[i] * 0.6 + next * 0.2;
  }
  return out;
}

function drawRoundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const safeW = Math.max(0.5, w);
  const safeH = Math.max(0.5, h);
  const r = Math.min(radius, safeW / 2, safeH / 2);

  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, safeW, safeH, [r, r, 0, 0]);
    ctx.fill();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(x, y + safeH);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.lineTo(x + safeW - r, y);
  ctx.quadraticCurveTo(x + safeW, y, x + safeW, y + r);
  ctx.lineTo(x + safeW, y + safeH);
  ctx.closePath();
  ctx.fill();
}

function safeSetLineDash(ctx: CanvasRenderingContext2D, segments: number[]): void {
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(segments);
  }
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const safeW = Math.max(1, w);
  const safeH = Math.max(1, h);
  const r = Math.min(radius, safeW / 2, safeH / 2);

  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, safeW, safeH, r);
    return;
  }

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + safeW - r, y);
  ctx.quadraticCurveTo(x + safeW, y, x + safeW, y + r);
  ctx.lineTo(x + safeW, y + safeH - r);
  ctx.quadraticCurveTo(x + safeW, y + safeH, x + safeW - r, y + safeH);
  ctx.lineTo(x + r, y + safeH);
  ctx.quadraticCurveTo(x, y + safeH, x, y + safeH - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function measureTextWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSize: number,
): number {
  if (typeof ctx.measureText === 'function') {
    const measured = ctx.measureText(text);
    if (measured && Number.isFinite(measured.width)) {
      return measured.width;
    }
  }
  return text.length * fontSize * 0.56;
}

function pushBrokenLongWord(
  lines: string[],
  word: string,
  maxWidth: number,
  fontSize: number,
  ctx: CanvasRenderingContext2D,
): string {
  let chunk = '';
  for (const ch of word) {
    const nextChunk = chunk + ch;
    if (chunk && measureTextWidth(ctx, nextChunk, fontSize) > maxWidth) {
      lines.push(chunk);
      chunk = ch;
    } else {
      chunk = nextChunk;
    }
  }
  return chunk;
}

function wrapLyricLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontSize: number,
): string[] {
  const safeMaxWidth = Math.max(fontSize, maxWidth);
  const result: string[] = [];
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n');

  for (const rawParagraph of paragraphs) {
    const paragraph = rawParagraph.trim();
    if (!paragraph) {
      continue;
    }

    const words = paragraph.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (measureTextWidth(ctx, candidate, fontSize) <= safeMaxWidth) {
        currentLine = candidate;
      } else if (measureTextWidth(ctx, word, fontSize) > safeMaxWidth) {
        if (currentLine) {
          result.push(currentLine);
        }
        currentLine = pushBrokenLongWord(result, word, safeMaxWidth, fontSize, ctx);
      } else {
        if (currentLine) {
          result.push(currentLine);
        }
        currentLine = word;
      }
    }

    if (currentLine) {
      result.push(currentLine);
    }
  }

  return result;
}

/**
 * Shared 5-mode Canvas 2D audio visualizer renderer used by both the live Editor
 * (`VisualizerCanvas`) and the offline Music Video Maker (`videoExporter`).
 */
export class VisualizerRenderer {
  private smoothedBass = 0;
  private smoothedOverall = 0;
  private peakHoldCaps: Float32Array = new Float32Array(0);

  /** Clear temporal smoothing state (e.g., when switching tracks or restarting offline export). */
  reset(): void {
    this.smoothedBass = 0;
    this.smoothedOverall = 0;
    this.peakHoldCaps = new Float32Array(0);
  }

  /** Render one complete visualizer frame onto `ctx`. */
  renderFrame(ctx: CanvasRenderingContext2D, input: VisualizerFrameInput): void {
    if (
      !ctx ||
      !Number.isFinite(input.width) ||
      !Number.isFinite(input.height) ||
      input.width <= 0 ||
      input.height <= 0
    ) {
      return;
    }

    const width = input.width;
    const height = input.height;
    const timeSeconds = Number.isFinite(input.timeSeconds) ? (input.timeSeconds ?? 0) : 0;
    const config = input.config;
    const palette = PALETTES[config.colorScheme] ?? PALETTES['electric-blue'];

    const energies = computeAudioEnergies(input.frequencyData, input.timeDomainData);
    // Fast attack so single-frame renders immediately reflect energy; smooth release for 60fps flow.
    this.smoothedBass =
      energies.bass >= this.smoothedBass
        ? energies.bass
        : this.smoothedBass * 0.78 + energies.bass * 0.22;
    this.smoothedOverall =
      energies.overall >= this.smoothedOverall
        ? energies.overall
        : this.smoothedOverall * 0.8 + energies.overall * 0.2;

    const artworkInfo = resolveArtworkDimensions(
      input.artwork,
      input.artworkWidth,
      input.artworkHeight,
    );

    const hasTitle = Boolean(input.title && input.title.trim().length > 0);
    const hasSubtitle = Boolean(input.subtitle && input.subtitle.trim().length > 0);
    const hasText = hasTitle || hasSubtitle;
    const textPosition: VideoTextPosition = input.textPosition ?? 'bottom';

    ctx.save();
    try {
      this.drawBackdropAndArtwork(
        ctx,
        width,
        height,
        config,
        palette,
        input.artwork ?? null,
        artworkInfo,
      );

      this.drawVisualizerMode(
        ctx,
        config.mode,
        width,
        height,
        input.frequencyData,
        input.timeDomainData,
        palette,
        energies,
        timeSeconds,
        hasText,
        textPosition,
        input.artwork ?? null,
        artworkInfo,
      );

      if (input.particleEffect && input.particleEffect !== 'none') {
        drawParticleLayer(ctx, {
          width,
          height,
          timeSeconds,
          bassEnergy: this.smoothedBass,
          effect: input.particleEffect,
          intensity: input.particleIntensity ?? 50,
          colorScheme: config.colorScheme,
        });
      }

      if (hasText) {
        this.drawTextOverlay(
          ctx,
          width,
          height,
          input.title?.trim() ?? '',
          input.subtitle?.trim() ?? '',
          textPosition,
          palette,
        );
      }

      if (input.activeLyric && input.activeLyric.currentText.trim().length > 0) {
        this.drawLyricsOverlay(
          ctx,
          width,
          height,
          input.activeLyric,
          input.lyricsPosition ?? 'bottom',
          palette,
          hasTitle,
          hasSubtitle,
          textPosition,
        );
      }

      if (input.watermark) {
        this.drawWatermarkOverlay(
          ctx,
          width,
          height,
          input.watermark,
          input.watermarkWidth,
          input.watermarkHeight,
          input.watermarkPosition ?? 'top-right',
          input.watermarkOpacity ?? 75,
          input.watermarkSizePercent ?? 12,
        );
      }
    } finally {
      ctx.filter = 'none';
      ctx.restore();
    }
  }

  private drawBackdropAndArtwork(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    config: VisualizerConfig,
    palette: ColorPalette,
    artwork: CanvasImageSource | null,
    artworkInfo: { width: number; height: number; ready: boolean },
  ): void {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, BG_NAVY);
    bgGrad.addColorStop(0.55, '#070C18');
    bgGrad.addColorStop(1, BG_DEEP);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    if (artwork && artworkInfo.ready) {
      const blurPx = clamp(config.blurPx, 0, 40);
      const baseScale = Math.max(width / artworkInfo.width, height / artworkInfo.height);
      const beatScale = config.beatZoom ? 1 + this.smoothedBass * 0.075 : 1;
      const blurBleed = blurPx > 0 ? 1 + (blurPx * 2.5) / Math.max(1, Math.min(width, height)) : 1;
      const finalScale = baseScale * beatScale * blurBleed;
      const drawW = artworkInfo.width * finalScale;
      const drawH = artworkInfo.height * finalScale;

      ctx.save();
      ctx.filter = blurPx > 0 ? `blur(${blurPx}px)` : 'none';
      ctx.translate(width / 2, height / 2);
      ctx.drawImage(artwork, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.filter = 'none';
      ctx.restore();

      const dimAlpha = clamp(config.dimPercent, 0, 100) / 100;
      if (dimAlpha > 0) {
        ctx.save();
        ctx.globalAlpha = dimAlpha;
        ctx.fillStyle = BG_DEEP;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    } else {
      // Subtle ambient studio radial glow when no cover artwork is loaded.
      const cx = width / 2;
      const cy = height * 0.48;
      const radius = Math.max(1, Math.max(width, height) * 0.65);
      const ambient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      ambient.addColorStop(0, palette.softRgba);
      ambient.addColorStop(0.55, 'rgba(11, 18, 34, 0.35)');
      ambient.addColorStop(1, 'rgba(5, 8, 17, 0)');
      ctx.fillStyle = ambient;
      ctx.fillRect(0, 0, width, height);
    }
  }

  private drawVisualizerMode(
    ctx: CanvasRenderingContext2D,
    mode: VisualizerMode,
    width: number,
    height: number,
    frequencyData: Uint8Array,
    timeDomainData: Uint8Array,
    palette: ColorPalette,
    energies: AudioEnergies,
    timeSeconds: number,
    hasText: boolean,
    textPosition: VideoTextPosition,
    artwork: CanvasImageSource | null,
    artworkInfo: { width: number; height: number; ready: boolean },
  ): void {
    switch (mode) {
      case 'spectrum':
        this.drawSpectrumMode(
          ctx,
          width,
          height,
          frequencyData,
          palette,
          hasText,
          textPosition,
        );
        break;
      case 'bars':
        this.drawBarsMode(
          ctx,
          width,
          height,
          frequencyData,
          palette,
          hasText,
          textPosition,
        );
        break;
      case 'circular':
        this.drawCircularMode(
          ctx,
          width,
          height,
          frequencyData,
          palette,
          hasText,
          textPosition,
          artwork,
          artworkInfo,
        );
        break;
      case 'beat':
        this.drawBeatMode(
          ctx,
          width,
          height,
          frequencyData,
          palette,
          energies,
          timeSeconds,
          hasText,
          textPosition,
        );
        break;
      case 'waveform':
        this.drawWaveformMode(
          ctx,
          width,
          height,
          timeDomainData,
          palette,
          hasText,
          textPosition,
        );
        break;
    }
  }

  private drawSpectrumMode(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    frequencyData: Uint8Array,
    palette: ColorPalette,
    hasText: boolean,
    textPosition: VideoTextPosition,
  ): void {
    const minDim = Math.min(width, height);
    const padX = width * 0.04;
    const usableW = Math.max(1, width - padX * 2);
    const baseY =
      hasText && textPosition === 'bottom' ? height * 0.71 : height * 0.76;
    const maxAmp = height * (hasText ? 0.43 : 0.48);

    const pointCount = 72;
    const rawBands = sampleLogBands(frequencyData, pointCount);
    const bands = smoothAdjacent(rawBands);

    const points: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < pointCount; i++) {
      const t = pointCount > 1 ? i / (pointCount - 1) : 0;
      const x = padX + t * usableW;
      const amp = Math.max(0.015, bands[i]) * maxAmp;
      points.push({ x, y: baseY - amp });
    }

    ctx.save();
    // Horizon axis line.
    ctx.strokeStyle = GRID_LINE;
    ctx.lineWidth = Math.max(1, minDim * 0.002);
    ctx.beginPath();
    ctx.moveTo(padX, baseY);
    ctx.lineTo(padX + usableW, baseY);
    ctx.stroke();

    // Primary filled spectrum curve.
    const areaGrad = ctx.createLinearGradient(0, baseY - maxAmp, 0, baseY);
    areaGrad.addColorStop(0, palette.highlight);
    areaGrad.addColorStop(0.55, palette.bright);
    areaGrad.addColorStop(1, palette.softRgba);

    ctx.beginPath();
    ctx.moveTo(points[0].x, baseY);
    ctx.lineTo(points[0].x, points[0].y);
    for (let i = 0; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) * 0.5;
      const midY = (points[i].y + points[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.lineTo(last.x, baseY);
    ctx.closePath();
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = areaGrad;
    ctx.fill();

    // Glowing crest line.
    ctx.globalAlpha = 1;
    const strokeGrad = ctx.createLinearGradient(padX, 0, padX + usableW, 0);
    strokeGrad.addColorStop(0, palette.primary);
    strokeGrad.addColorStop(0.5, palette.highlight);
    strokeGrad.addColorStop(1, palette.peak);

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 0; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) * 0.5;
      const midY = (points[i].y + points[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    ctx.lineTo(last.x, last.y);
    ctx.strokeStyle = strokeGrad;
    ctx.lineWidth = Math.max(2, minDim * 0.0045);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowBlur = Math.max(8, minDim * 0.024);
    ctx.shadowColor = palette.glowRgba;
    ctx.stroke();

    // Mirrored reflection underneath horizon.
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.24;
    const reflGrad = ctx.createLinearGradient(0, baseY, 0, baseY + maxAmp * 0.3);
    reflGrad.addColorStop(0, palette.bright);
    reflGrad.addColorStop(1, 'rgba(5, 8, 17, 0)');
    ctx.fillStyle = reflGrad;

    ctx.beginPath();
    ctx.moveTo(points[0].x, baseY);
    for (let i = 0; i < points.length; i++) {
      const amp = baseY - points[i].y;
      ctx.lineTo(points[i].x, baseY + amp * 0.26);
    }
    ctx.lineTo(last.x, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawBarsMode(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    frequencyData: Uint8Array,
    palette: ColorPalette,
    hasText: boolean,
    textPosition: VideoTextPosition,
  ): void {
    const minDim = Math.min(width, height);
    const barCount = Math.max(28, Math.min(64, Math.floor(width / 18)));
    const bands = sampleLogBands(frequencyData, barCount);

    if (this.peakHoldCaps.length !== barCount) {
      this.peakHoldCaps = new Float32Array(barCount);
    }
    for (let i = 0; i < barCount; i++) {
      const val = bands[i];
      this.peakHoldCaps[i] =
        val >= this.peakHoldCaps[i]
          ? val
          : Math.max(val, this.peakHoldCaps[i] - 0.015);
    }

    const padX = width * 0.055;
    const usableW = Math.max(1, width - padX * 2);
    const slotW = usableW / barCount;
    const barW = Math.max(2, slotW * 0.66);
    const xOffset = (slotW - barW) * 0.5;
    const baseY =
      hasText && textPosition === 'bottom' ? height * 0.72 : height * 0.78;
    const maxH = height * (hasText ? 0.45 : 0.50);
    const minBarH = Math.max(3, minDim * 0.005);
    const cornerR = Math.min(barW / 2, Math.max(2, minDim * 0.007));

    ctx.save();
    const barGrad = ctx.createLinearGradient(0, baseY - maxH, 0, baseY);
    barGrad.addColorStop(0, palette.peak);
    barGrad.addColorStop(0.45, palette.highlight);
    barGrad.addColorStop(1, palette.primary);

    ctx.fillStyle = GRID_LINE;
    ctx.fillRect(padX, baseY, usableW, Math.max(1, minDim * 0.002));

    // Primary bars + glowing peak-hold caps.
    for (let i = 0; i < barCount; i++) {
      const x = padX + i * slotW + xOffset;
      const barH = Math.max(minBarH, bands[i] * maxH);
      const y = baseY - barH;

      ctx.globalAlpha = 0.92;
      ctx.fillStyle = barGrad;
      ctx.shadowBlur = Math.max(6, minDim * 0.016);
      ctx.shadowColor = palette.glowRgba;
      drawRoundedBar(ctx, x, y, barW, barH, cornerR);

      // Peak-hold cap.
      const capVal = this.peakHoldCaps[i];
      if (capVal > 0.03) {
        const capH = Math.max(2, minDim * 0.004);
        const capY = baseY - Math.max(minBarH, capVal * maxH) - capH * 1.8;
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = palette.peak;
        ctx.fillRect(x, capY, barW, capH);
      }

      // Subtle downward reflection.
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = palette.bright;
      ctx.fillRect(x, baseY + 2, barW, barH * 0.22);
    }
    ctx.restore();
  }

  private drawCircularMode(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    frequencyData: Uint8Array,
    palette: ColorPalette,
    hasText: boolean,
    textPosition: VideoTextPosition,
    artwork: CanvasImageSource | null,
    artworkInfo: { width: number; height: number; ready: boolean },
  ): void {
    const minDim = Math.min(width, height);
    const cx = width / 2;
    const cy = hasText
      ? textPosition === 'top'
        ? height * 0.54
        : height * 0.45
      : height / 2;

    const baseRadius = Math.max(
      16,
      minDim * (hasText ? 0.175 : 0.195) * (1 + this.smoothedBass * 0.09),
    );
    const maxBarLen = Math.max(16, minDim * (hasText ? 0.18 : 0.22));
    const barCount = 72;
    const halfCount = barCount / 2;
    const halfBands = sampleLogBands(frequencyData, halfCount);

    ctx.save();

    // Soft outer halo behind the ring.
    const haloRadius = Math.max(1, baseRadius + maxBarLen * 1.15);
    const halo = ctx.createRadialGradient(
      cx,
      cy,
      Math.max(0.1, baseRadius * 0.6),
      cx,
      cy,
      haloRadius,
    );
    halo.addColorStop(0, palette.softRgba);
    halo.addColorStop(0.65, 'rgba(37, 99, 235, 0.10)');
    halo.addColorStop(1, 'rgba(5, 8, 17, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    // Symmetrical radial frequency bars around the perimeter.
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, (2 * Math.PI * baseRadius) / (barCount * 2.1));
    ctx.shadowBlur = Math.max(6, minDim * 0.018);
    ctx.shadowColor = palette.glowRgba;

    for (let i = 0; i < barCount; i++) {
      const bandIdx = i < halfCount ? i : barCount - 1 - i;
      const value = halfBands[bandIdx];
      const len = Math.max(minDim * 0.01, value * maxBarLen);
      const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      const x1 = cx + cos * (baseRadius + 3);
      const y1 = cy + sin * (baseRadius + 3);
      const x2 = cx + cos * (baseRadius + 3 + len);
      const y2 = cy + sin * (baseRadius + 3 + len);

      ctx.strokeStyle = value > 0.65 ? palette.peak : value > 0.3 ? palette.highlight : palette.bright;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Inner medallion (crisp cover art if present, else glowing concentric rings).
    ctx.shadowBlur = 0;
    const innerR = Math.max(8, baseRadius * 0.88);
    if (artwork && artworkInfo.ready && typeof ctx.clip === 'function') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.clip();

      const scale = Math.max((innerR * 2) / artworkInfo.width, (innerR * 2) / artworkInfo.height);
      const drawW = artworkInfo.width * scale;
      const drawH = artworkInfo.height * scale;
      ctx.drawImage(artwork, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
      ctx.restore();
    } else {
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, innerR);
      coreGrad.addColorStop(0, palette.softRgba);
      coreGrad.addColorStop(0.75, 'rgba(11, 18, 34, 0.88)');
      coreGrad.addColorStop(1, BG_NAVY);
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = GRID_LINE;
      ctx.lineWidth = Math.max(1, minDim * 0.0025);
      ctx.beginPath();
      ctx.arc(cx, cy, innerR * 0.62, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crisp outer rim ring.
    ctx.strokeStyle = palette.highlight;
    ctx.lineWidth = Math.max(2, minDim * 0.004);
    ctx.shadowBlur = Math.max(8, minDim * 0.02);
    ctx.shadowColor = palette.glowRgba;
    ctx.beginPath();
    ctx.arc(cx, cy, baseRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  private drawBeatMode(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    frequencyData: Uint8Array,
    palette: ColorPalette,
    energies: AudioEnergies,
    timeSeconds: number,
    hasText: boolean,
    textPosition: VideoTextPosition,
  ): void {
    const minDim = Math.min(width, height);
    const cx = width / 2;
    const cy = hasText
      ? textPosition === 'top'
        ? height * 0.53
        : height * 0.45
      : height / 2;

    const bass = this.smoothedBass;
    const coreRadius = Math.max(12, minDim * (0.11 + bass * 0.085));

    ctx.save();

    // Expanding concentric shockwave rings driven by time and bass energy.
    const ringCount = 3;
    for (let r = 0; r < ringCount; r++) {
      const phase = ((timeSeconds * 0.85 + r / ringCount) % 1 + 1) % 1;
      const radius = Math.max(4, coreRadius * 1.15 + phase * minDim * 0.34);
      const alpha = (1 - phase) * (0.28 + bass * 0.55);

      ctx.strokeStyle = r % 2 === 0 ? palette.highlight : palette.bright;
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.lineWidth = Math.max(1.5, (1 - phase) * minDim * (0.006 + bass * 0.008));
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Mid/High reactive outer orbit ring + deterministic spark nodes.
    const orbitCount = 24;
    const orbitBands = sampleLogBands(frequencyData, orbitCount);
    const orbitBaseR = minDim * (0.24 + bass * 0.05);

    ctx.globalAlpha = 0.9;
    ctx.shadowBlur = Math.max(6, minDim * 0.015);
    ctx.shadowColor = palette.glowRgba;

    for (let i = 0; i < orbitCount; i++) {
      const angle = (i / orbitCount) * Math.PI * 2 + timeSeconds * 0.55;
      const energy = orbitBands[i];
      const rDist = orbitBaseR + energy * minDim * 0.07;
      const px = cx + Math.cos(angle) * rDist;
      const py = cy + Math.sin(angle) * rDist;
      const dotR = Math.max(2, minDim * (0.004 + energy * 0.008));

      ctx.fillStyle = energy > 0.55 ? palette.peak : palette.highlight;
      ctx.beginPath();
      ctx.arc(px, py, dotR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Central high-impact bass energy orb.
    ctx.globalAlpha = 1;
    const orbGlowRadius = Math.max(1, coreRadius * 2.2);
    const orbGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, orbGlowRadius);
    orbGrad.addColorStop(0, palette.peak);
    orbGrad.addColorStop(0.32, palette.highlight);
    orbGrad.addColorStop(0.62, palette.primary);
    orbGrad.addColorStop(1, 'rgba(5, 8, 17, 0)');
    ctx.fillStyle = orbGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, orbGlowRadius, 0, Math.PI * 2);
    ctx.fill();

    // Sharp inner pulse ring.
    ctx.strokeStyle = palette.peak;
    ctx.lineWidth = Math.max(2, minDim * 0.0045);
    ctx.beginPath();
    ctx.arc(cx, cy, coreRadius * (0.78 + energies.mid * 0.14), 0, Math.PI * 2);
    ctx.stroke();

    // Side transient arcs on heavy drops.
    if (bass > 0.35) {
      const arcAlpha = clamp((bass - 0.35) * 1.35, 0, 0.85);
      const arcR = minDim * (0.33 + bass * 0.06);
      ctx.globalAlpha = arcAlpha;
      ctx.strokeStyle = palette.peak;
      ctx.lineWidth = Math.max(2, minDim * 0.005);

      ctx.beginPath();
      ctx.arc(cx, cy, arcR, -Math.PI * 0.25, Math.PI * 0.25);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, arcR, Math.PI * 0.75, Math.PI * 1.25);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawWaveformMode(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    timeDomainData: Uint8Array,
    palette: ColorPalette,
    hasText: boolean,
    textPosition: VideoTextPosition,
  ): void {
    const minDim = Math.min(width, height);
    const padX = width * 0.045;
    const usableW = Math.max(1, width - padX * 2);
    const cy = hasText
      ? textPosition === 'top'
        ? height * 0.54
        : height * 0.45
      : height / 2;
    const maxAmp = height * (hasText ? 0.30 : 0.34);

    const sampleCount = 160;
    const points: Array<{ x: number; y: number }> = [];
    const dataLen = timeDomainData ? timeDomainData.length : 0;

    for (let i = 0; i < sampleCount; i++) {
      const t = sampleCount > 1 ? i / (sampleCount - 1) : 0;
      const x = padX + t * usableW;
      let norm = 0;
      if (dataLen > 0) {
        const idx = Math.min(dataLen - 1, Math.floor(t * (dataLen - 1)));
        norm = clamp((timeDomainData[idx] - 128) / 128, -1, 1);
      }
      points.push({ x, y: cy + norm * maxAmp });
    }

    ctx.save();

    // Subtle zero-crossing horizon line.
    safeSetLineDash(ctx, [6, 6]);
    ctx.strokeStyle = GRID_LINE;
    ctx.lineWidth = Math.max(1, minDim * 0.002);
    ctx.beginPath();
    ctx.moveTo(padX, cy);
    ctx.lineTo(padX + usableW, cy);
    ctx.stroke();
    safeSetLineDash(ctx, []);

    // Translucent ribbon fill between waveform and centerline.
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = palette.bright;
    ctx.beginPath();
    ctx.moveTo(points[0].x, cy);
    for (let i = 0; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.lineTo(points[points.length - 1].x, cy);
    ctx.closePath();
    ctx.fill();

    // Secondary soft echo trace.
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = palette.primary;
    ctx.lineWidth = Math.max(3, minDim * 0.008);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(points[0].x, cy + (points[0].y - cy) * 0.65);
    for (let i = 0; i < points.length - 1; i++) {
      const y1 = cy + (points[i].y - cy) * 0.65;
      const y2 = cy + (points[i + 1].y - cy) * 0.65;
      const midX = (points[i].x + points[i + 1].x) * 0.5;
      const midY = (y1 + y2) * 0.5;
      ctx.quadraticCurveTo(points[i].x, y1, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, cy + (last.y - cy) * 0.65);
    ctx.stroke();

    // Primary sharp glowing spline trace.
    const lineGrad = ctx.createLinearGradient(padX, 0, padX + usableW, 0);
    lineGrad.addColorStop(0, palette.primary);
    lineGrad.addColorStop(0.5, palette.highlight);
    lineGrad.addColorStop(1, palette.peak);

    ctx.globalAlpha = 1;
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = Math.max(2, minDim * 0.005);
    ctx.shadowBlur = Math.max(8, minDim * 0.022);
    ctx.shadowColor = palette.glowRgba;

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 0; i < points.length - 1; i++) {
      const midX = (points[i].x + points[i + 1].x) * 0.5;
      const midY = (points[i].y + points[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    ctx.lineTo(last.x, last.y);
    ctx.stroke();

    ctx.restore();
  }

  private drawTextOverlay(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    title: string,
    subtitle: string,
    textPosition: VideoTextPosition,
    palette: ColorPalette,
  ): void {
    const minDim = Math.min(width, height);
    const padX = Math.max(20, width * 0.06);
    const padY = Math.max(20, height * 0.055);
    const maxTextWidth = Math.max(40, width - padX * 2);

    const titleSize = Math.round(clamp(minDim * 0.048, 16, 54));
    const subtitleSize = Math.round(clamp(minDim * 0.026, 12, 28));

    ctx.save();

    // Subtle legibility scrim behind text area.
    const bandH = Math.min(height * 0.28, padY * 2 + titleSize + subtitleSize * 2);
    if (textPosition === 'top') {
      const scrim = ctx.createLinearGradient(0, 0, 0, bandH);
      scrim.addColorStop(0, 'rgba(5, 8, 17, 0.78)');
      scrim.addColorStop(1, 'rgba(5, 8, 17, 0)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, width, bandH);
    } else {
      const scrim = ctx.createLinearGradient(0, height - bandH, 0, height);
      scrim.addColorStop(0, 'rgba(5, 8, 17, 0)');
      scrim.addColorStop(1, 'rgba(5, 8, 17, 0.82)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, height - bandH, width, bandH);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(5, 8, 17, 0.92)';
    ctx.shadowBlur = Math.max(6, minDim * 0.016);

    const centerX = width / 2;
    let titleY = 0;
    let subtitleY = 0;

    if (textPosition === 'top') {
      titleY = padY + titleSize;
      subtitleY = title ? titleY + Math.round(subtitleSize * 1.45) : padY + subtitleSize;
    } else {
      subtitleY = height - padY;
      titleY = subtitle
        ? subtitleY - Math.round(subtitleSize * 1.55)
        : height - padY;
    }

    if (title) {
      ctx.font = `700 ${titleSize}px "Space Grotesk", system-ui, sans-serif`;
      ctx.fillStyle = TEXT_PRIMARY;
      ctx.fillText(title, centerX, titleY, maxTextWidth);
    }

    if (subtitle) {
      ctx.font = `500 ${subtitleSize}px "Inter", system-ui, sans-serif`;
      ctx.fillStyle = TEXT_SECONDARY;
      ctx.fillText(subtitle, centerX, subtitleY, maxTextWidth);
    }

    // Accent bar under/above title block.
    const barW = Math.min(120, maxTextWidth * 0.35);
    const barH = Math.max(2, minDim * 0.004);
    const rawBarY =
      textPosition === 'top'
        ? (subtitle ? subtitleY : titleY) + Math.round(minDim * 0.016)
        : (title ? titleY - titleSize : subtitleY - subtitleSize) - Math.round(minDim * 0.02);
    const barY = clamp(rawBarY, 4, Math.max(4, height - barH - 4));

    ctx.shadowBlur = 0;
    const accentGrad = ctx.createLinearGradient(centerX - barW / 2, 0, centerX + barW / 2, 0);
    accentGrad.addColorStop(0, palette.primary);
    accentGrad.addColorStop(0.5, palette.highlight);
    accentGrad.addColorStop(1, palette.peak);
    ctx.fillStyle = accentGrad;
    ctx.fillRect(centerX - barW / 2, barY, barW, barH);

    ctx.restore();
  }

  private drawLyricsOverlay(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    activeLyric: ActiveLyricOverlay,
    lyricsPosition: LyricsPosition,
    palette: ColorPalette,
    hasTitle: boolean,
    hasSubtitle: boolean,
    textPosition: VideoTextPosition,
  ): void {
    const currentText = activeLyric.currentText.trim();
    if (!currentText) {
      return;
    }

    const minDim = Math.min(width, height);
    const isPortrait = height > width;
    const maxPillWidth = Math.max(40, width * 0.84);
    const pillPadX = Math.round(clamp(minDim * 0.032, 14, 30));
    const pillPadY = Math.round(clamp(minDim * 0.02, 10, 20));
    const maxTextWidth = Math.max(24, maxPillWidth - pillPadX * 2);

    const currentFontSize = Math.round(clamp(minDim * (isPortrait ? 0.044 : 0.038), 16, 36));
    const nextFontSize = Math.round(clamp(currentFontSize * 0.62, 11, 22));
    const currentLineHeight = Math.round(currentFontSize * 1.28);
    const nextLineHeight = Math.round(nextFontSize * 1.3);

    const currentFont = `700 ${currentFontSize}px "Space Grotesk", system-ui, sans-serif`;
    const nextFont = `500 ${nextFontSize}px "Inter", system-ui, sans-serif`;

    ctx.save();
    try {
      ctx.font = currentFont;
      const currentLines = wrapLyricLines(ctx, currentText, maxTextWidth, currentFontSize);
      if (currentLines.length === 0) {
        return;
      }

      let maxMeasuredWidth = 0;
      for (const line of currentLines) {
        maxMeasuredWidth = Math.max(
          maxMeasuredWidth,
          measureTextWidth(ctx, line, currentFontSize),
        );
      }

      const rawNextText = activeLyric.nextText?.trim() ?? '';
      let nextLines: string[] = [];
      if (rawNextText) {
        ctx.font = nextFont;
        const wrappedNext = wrapLyricLines(ctx, rawNextText, maxTextWidth, nextFontSize);
        if (wrappedNext.length > 2) {
          nextLines = [wrappedNext[0], `${wrappedNext[1]}…`];
        } else {
          nextLines = wrappedNext;
        }
        for (const line of nextLines) {
          maxMeasuredWidth = Math.max(
            maxMeasuredWidth,
            measureTextWidth(ctx, line, nextFontSize),
          );
        }
      }

      const sectionGap = nextLines.length > 0 ? Math.round(currentFontSize * 0.28) : 0;
      const pillW = Math.min(maxPillWidth, Math.max(80, maxMeasuredWidth + pillPadX * 2));
      const pillH =
        currentLines.length * currentLineHeight +
        sectionGap +
        nextLines.length * nextLineHeight +
        pillPadY * 2;
      const pillX = (width - pillW) / 2;

      const hasText = hasTitle || hasSubtitle;
      const titleSize = Math.round(clamp(minDim * 0.048, 16, 54));
      const subtitleSize = Math.round(clamp(minDim * 0.026, 12, 28));
      const textPadY = Math.max(20, height * 0.055);
      const titleBlockReserve =
        textPadY +
        (hasTitle ? titleSize : 0) +
        (hasSubtitle ? Math.round(subtitleSize * 1.55) : 0) +
        Math.round(minDim * 0.048);
      const edgeMargin = Math.max(18, height * 0.055);

      let pillY: number;
      if (lyricsPosition === 'top') {
        pillY = hasText && textPosition === 'top' ? titleBlockReserve : edgeMargin;
      } else if (lyricsPosition === 'center') {
        pillY = (height - pillH) / 2;
      } else {
        pillY =
          height -
          pillH -
          (hasText && textPosition === 'bottom' ? titleBlockReserve : edgeMargin);
      }
      pillY = clamp(pillY, 8, Math.max(8, height - pillH - 8));

      const cornerRadius = Math.min(pillH / 2, Math.round(clamp(minDim * 0.026, 12, 24)));
      traceRoundedRect(ctx, pillX, pillY, pillW, pillH, cornerRadius);
      ctx.fillStyle = 'rgba(5, 8, 17, 0.62)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = Math.max(1, minDim * 0.002);
      ctx.stroke();

      const centerX = width / 2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      let cursorY = pillY + pillPadY + currentLineHeight / 2;
      ctx.font = currentFont;
      ctx.fillStyle = TEXT_PRIMARY;
      ctx.shadowColor = palette.glowRgba;
      ctx.shadowBlur = Math.max(6, minDim * 0.016);
      for (const line of currentLines) {
        ctx.fillText(line, centerX, cursorY, maxTextWidth);
        cursorY += currentLineHeight;
      }

      if (nextLines.length > 0) {
        cursorY =
          pillY +
          pillPadY +
          currentLines.length * currentLineHeight +
          sectionGap +
          nextLineHeight / 2;
        ctx.shadowBlur = 0;
        ctx.font = nextFont;
        ctx.fillStyle = TEXT_SECONDARY;
        for (const line of nextLines) {
          ctx.fillText(line, centerX, cursorY, maxTextWidth);
          cursorY += nextLineHeight;
        }
      }
    } finally {
      ctx.restore();
    }
  }

  private drawWatermarkOverlay(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    watermark: CanvasImageSource,
    explicitWidth: number | undefined,
    explicitHeight: number | undefined,
    position: WatermarkPosition,
    opacity: number,
    sizePercent: number,
  ): void {
    const info = resolveArtworkDimensions(watermark, explicitWidth, explicitHeight);
    if (!info.ready || info.width <= 0 || info.height <= 0) {
      return;
    }

    const maxW = width * (clamp(sizePercent, 5, 25) / 100);
    const maxH = height * 0.25;
    const scale = Math.min(maxW / info.width, maxH / info.height);
    const drawW = Math.max(1, info.width * scale);
    const drawH = Math.max(1, info.height * scale);
    const margin = Math.max(16, Math.min(width, height) * 0.035);

    const x =
      position === 'top-left' || position === 'bottom-left'
        ? margin
        : Math.max(margin, width - drawW - margin);
    const y =
      position === 'top-left' || position === 'top-right'
        ? margin
        : Math.max(margin, height - drawH - margin);

    ctx.save();
    try {
      ctx.globalAlpha = clamp(opacity, 10, 100) / 100;
      ctx.drawImage(watermark, x, y, drawW, drawH);
    } finally {
      ctx.restore();
    }
  }
}
