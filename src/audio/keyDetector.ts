import type { DetectedMusicalKey, MusicalKeyMode } from '../types/studio';
import { fftInPlace, getHannWindow } from './fft';

const PITCH_NAMES = [
  'C',
  'C#',
  'D',
  'Eb',
  'E',
  'F',
  'F#',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
] as const;

// Exact Camelot Wheel mappings indexed by pitch class (0 = C .. 11 = B)
const CAMELOT_MAJOR = [
  '8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B',
] as const;
const CAMELOT_MINOR = [
  '5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A',
] as const;

// Krumhansl-Schmuckler tonal hierarchy profiles (C through B)
const MAJOR_PROFILE = [
  6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
] as const;
const MINOR_PROFILE = [
  6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
] as const;

const KEY_FFT_SIZE = 4096;
const MAX_ANALYSIS_SECONDS = 60;
const MAX_ANALYSIS_FRAMES = 200;
const MIN_FREQ_HZ = 65;
const MAX_FREQ_HZ = 2093;
const MIN_RMS_THRESHOLD = 1e-4;
const MIN_CORRELATION = 0.15;

function normalizePitchClass(index: number): number {
  return ((Math.round(index) % 12) + 12) % 12;
}

/**
 * Constructs a `DetectedMusicalKey` descriptor with standard note name, short label,
 * and Camelot Wheel code for harmonic mixing.
 */
export function buildMusicalKey(
  rootIndex: number,
  mode: MusicalKeyMode,
  confidence = 1,
): DetectedMusicalKey {
  const root = normalizePitchClass(rootIndex);
  const name = PITCH_NAMES[root];
  const safeConfidence = Number.isFinite(confidence)
    ? Math.min(1, Math.max(0, confidence))
    : 0;
  return {
    rootIndex: root,
    mode,
    label: mode === 'major' ? `${name} Major` : `${name} Minor`,
    shortLabel: mode === 'major' ? name : `${name}m`,
    camelot: mode === 'major' ? CAMELOT_MAJOR[root] : CAMELOT_MINOR[root],
    confidence: safeConfidence,
  };
}

function pearsonCorrelation(x: readonly number[], y: readonly number[], shift: number): number {
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < 12; i++) {
    sumX += x[i];
    sumY += y[(i - shift + 12) % 12];
  }
  const meanX = sumX / 12;
  const meanY = sumY / 12;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < 12; i++) {
    const dx = x[i] - meanX;
    const dy = y[(i - shift + 12) % 12] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  return denom > 0 ? num / denom : 0;
}

/**
 * Detects the dominant musical key and Camelot Wheel code from mono PCM audio
 * using a Hann-windowed 4096-point FFT chromagram correlated against the
 * Krumhansl-Schmuckler major and minor key profiles.
 */
export function detectMusicalKeyFromPcm(
  monoSamples: Float32Array,
  sampleRate: number,
): DetectedMusicalKey | null {
  if (
    !monoSamples ||
    monoSamples.length < 2048 ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0
  ) {
    return null;
  }

  const maxSamples = Math.min(
    monoSamples.length,
    Math.floor(MAX_ANALYSIS_SECONDS * sampleRate),
  );

  // Quick RMS energy guard to avoid classifying silence or DC noise.
  let sumSq = 0;
  const rmsStep = Math.max(1, Math.floor(maxSamples / 8192));
  let rmsCount = 0;
  for (let i = 0; i < maxSamples; i += rmsStep) {
    const s = monoSamples[i];
    sumSq += s * s;
    rmsCount++;
  }
  if (rmsCount === 0 || Math.sqrt(sumSq / rmsCount) < MIN_RMS_THRESHOLD) {
    return null;
  }

  const fftSize = KEY_FFT_SIZE;
  const halfSize = fftSize >> 1;
  const window = getHannWindow(fftSize);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const chroma = new Float64Array(12);

  const minBin = Math.max(1, Math.floor((MIN_FREQ_HZ * fftSize) / sampleRate));
  const maxBin = Math.min(halfSize - 1, Math.ceil((MAX_FREQ_HZ * fftSize) / sampleRate));

  // Precompute bin-to-pitch-class lookup for speed.
  const binPc = new Int8Array(maxBin + 1);
  for (let b = minBin; b <= maxBin; b++) {
    const freq = (b * sampleRate) / fftSize;
    const midi = 69 + 12 * Math.log2(freq / 440);
    binPc[b] = normalizePitchClass(Math.round(midi));
  }

  const available = Math.max(0, maxSamples - fftSize);
  const hop =
    available > 0
      ? Math.max(fftSize >> 1, Math.floor(available / Math.max(1, MAX_ANALYSIS_FRAMES - 1)))
      : fftSize;

  let frameCount = 0;
  for (let offset = 0; offset < maxSamples && frameCount < MAX_ANALYSIS_FRAMES; offset += hop) {
    for (let i = 0; i < fftSize; i++) {
      const sample = offset + i < maxSamples ? monoSamples[offset + i] : 0;
      re[i] = sample * window[i];
      im[i] = 0;
    }

    fftInPlace(re, im);

    for (let b = minBin; b <= maxBin; b++) {
      const magSq = re[b] * re[b] + im[b] * im[b];
      chroma[binPc[b]] += magSq;
    }
    frameCount++;
    if (available === 0) {
      break;
    }
  }

  let totalChroma = 0;
  for (let i = 0; i < 12; i++) {
    totalChroma += chroma[i];
  }
  if (totalChroma <= 0) {
    return null;
  }

  const normalizedChroma: number[] = Array.from({ length: 12 }, (_, i) => chroma[i] / totalChroma);

  let bestRoot = 0;
  let bestMode: MusicalKeyMode = 'major';
  let bestCorr = -Infinity;
  let secondCorr = -Infinity;

  for (let root = 0; root < 12; root++) {
    const majorCorr = pearsonCorrelation(normalizedChroma, MAJOR_PROFILE, root);
    if (majorCorr > bestCorr) {
      secondCorr = bestCorr;
      bestCorr = majorCorr;
      bestRoot = root;
      bestMode = 'major';
    } else if (majorCorr > secondCorr) {
      secondCorr = majorCorr;
    }

    const minorCorr = pearsonCorrelation(normalizedChroma, MINOR_PROFILE, root);
    if (minorCorr > bestCorr) {
      secondCorr = bestCorr;
      bestCorr = minorCorr;
      bestRoot = root;
      bestMode = 'minor';
    } else if (minorCorr > secondCorr) {
      secondCorr = minorCorr;
    }
  }

  if (!Number.isFinite(bestCorr) || bestCorr <= MIN_CORRELATION) {
    return null;
  }

  const confidence = Math.min(1, Math.max(0, (bestCorr + Math.max(0, bestCorr - secondCorr)) / 1.1));
  return buildMusicalKey(bestRoot, bestMode, confidence);
}

/**
 * Transposes a detected musical key by `pitchSemitones`, returning the nearest
 * musical key, rounded semitone shift, and remaining cents offset (`-50..+50`).
 */
export function transposeMusicalKey(
  key: DetectedMusicalKey | null,
  pitchSemitones: number,
): { key: DetectedMusicalKey; semitoneShift: number; centsRemainder: number } | null {
  if (!key || !Number.isFinite(pitchSemitones)) {
    return null;
  }
  const semitoneShift = Math.round(pitchSemitones);
  const centsRemainder = Math.round((pitchSemitones - semitoneShift) * 100);
  const nextRoot = normalizePitchClass(key.rootIndex + semitoneShift);
  return {
    key: buildMusicalKey(nextRoot, key.mode, key.confidence),
    semitoneShift: semitoneShift === 0 ? 0 : semitoneShift,
    centsRemainder: centsRemainder === 0 ? 0 : centsRemainder,
  };
}
