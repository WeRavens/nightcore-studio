const DEFAULT_FFT_SIZE = 2048;
const MIN_DECIBELS = -96;
const MAX_DECIBELS = -6;
const hannWindowCache = new Map<number, Float32Array>();

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

export function getHannWindow(fftSize: number): Float32Array {
  const cached = hannWindowCache.get(fftSize);
  if (cached) {
    return cached;
  }
  const window = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / fftSize));
  }
  hannWindowCache.set(fftSize, window);
  return window;
}

export function fftInPlace(re: Float32Array, im: Float32Array): void {
  const n = re.length;

  // Bit-reversal permutation.
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while ((j & bit) !== 0) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tmpRe = re[i];
      re[i] = re[j];
      re[j] = tmpRe;

      const tmpIm = im[i];
      im[i] = im[j];
      im[j] = tmpIm;
    }
  }

  // Iterative Cooley-Tukey radix-2 butterfly stages.
  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const angleStep = (-2 * Math.PI) / size;
    const wStepRe = Math.cos(angleStep);
    const wStepIm = Math.sin(angleStep);

    for (let start = 0; start < n; start += size) {
      let wRe = 1;
      let wIm = 0;

      for (let k = 0; k < halfSize; k++) {
        const evenIdx = start + k;
        const oddIdx = evenIdx + halfSize;

        const oddRe = re[oddIdx];
        const oddIm = im[oddIdx];

        const tRe = wRe * oddRe - wIm * oddIm;
        const tIm = wRe * oddIm + wIm * oddRe;

        re[oddIdx] = re[evenIdx] - tRe;
        im[oddIdx] = im[evenIdx] - tIm;
        re[evenIdx] += tRe;
        im[evenIdx] += tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
}

/**
 * Deterministically compute Web Audio-compatible byte spectrum (`Uint8Array(fftSize / 2)`)
 * and byte time-domain waveform (`Uint8Array(fftSize)`) at `frameTimeSec` using a
 * Hann-windowed iterative Cooley-Tukey radix-2 FFT.
 */
export function computeFrameSpectrumAndWave(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  frameTimeSec: number,
  fftSize: number = DEFAULT_FFT_SIZE
): { frequencyData: Uint8Array; timeDomainData: Uint8Array } {
  if (!isPowerOfTwo(fftSize)) {
    throw new RangeError(`fftSize must be a power of 2 >= 2, received ${fftSize}`);
  }

  const halfBins = fftSize >> 1;
  const frequencyData = new Uint8Array(halfBins);
  const timeDomainData = new Uint8Array(fftSize);
  timeDomainData.fill(128);

  if (!left || left.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return { frequencyData, timeDomainData };
  }

  const isMonoFallback = !right || right.length === 0 || right === left;
  const rightChannel = isMonoFallback ? left : right;
  const safeTime = Number.isFinite(frameTimeSec) && frameTimeSec > 0 ? frameTimeSec : 0;
  const startSample = Math.floor(safeTime * sampleRate);

  const hann = getHannWindow(fftSize);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);

  for (let i = 0; i < fftSize; i++) {
    const idx = startSample + i;
    const rawL = idx >= 0 && idx < left.length ? left[idx] : 0;
    const rawR = isMonoFallback
      ? rawL
      : idx >= 0 && idx < rightChannel.length
        ? rightChannel[idx]
        : 0;
    const sampleL = Number.isFinite(rawL) ? rawL : 0;
    const sampleR = Number.isFinite(rawR) ? rawR : 0;
    const mono = (sampleL + sampleR) * 0.5;

    const byteWave = Math.round((mono * 0.5 + 0.5) * 255);
    timeDomainData[i] = byteWave < 0 ? 0 : byteWave > 255 ? 255 : byteWave;
    re[i] = mono * hann[i];
  }

  fftInPlace(re, im);

  const dbSpan = MAX_DECIBELS - MIN_DECIBELS;
  for (let bin = 0; bin < halfBins; bin++) {
    const mag = (2 * Math.hypot(re[bin], im[bin])) / fftSize;
    if (mag <= 0) {
      frequencyData[bin] = 0;
      continue;
    }
    const db = 20 * Math.log10(mag);
    const scaled = Math.round(((db - MIN_DECIBELS) / dbSpan) * 255);
    frequencyData[bin] = scaled < 0 ? 0 : scaled > 255 ? 255 : scaled;
  }

  return { frequencyData, timeDomainData };
}
