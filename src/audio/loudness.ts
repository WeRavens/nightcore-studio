export interface LoudnessMeasurement {
  integratedLufs: number | null;
  samplePeakDbfs: number;
  rmsDbfs: number;
}

export interface LoudnessNormalizeOptions {
  targetLufs: number;
  ceilingDbfs?: number;
}

export interface LoudnessNormalizeResult {
  channels: [Float32Array, Float32Array];
  appliedGainDb: number;
  beforeLufs: number | null;
  afterPeakDbfs: number;
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

const DEFAULT_CEILING_DBFS = -1.0;
const MAX_GAIN_DB = 24;
const MIN_GAIN_DB = -24;
const ABSOLUTE_GATE_LKFS = -70;
const RELATIVE_GATE_OFFSET_LU = -10;
const LKFS_OFFSET = -0.691;
const BLOCK_DURATION_SEC = 0.4;
const STEP_DURATION_SEC = 0.1;
const LIMITER_KNEE_RATIO = 0.75;

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeSample(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return value === 0 ? 0 : value;
}

function validateSampleRate(sampleRate: number): void {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error(`Invalid sampleRate: ${sampleRate}. Must be a positive finite number.`);
  }
}

function resolveStereoCopy(channels: Float32Array[]): [Float32Array, Float32Array] {
  if (!channels || channels.length === 0 || !channels[0]) {
    return [new Float32Array(0), new Float32Array(0)];
  }
  const srcL = channels[0];
  const srcR = channels.length === 1 ? channels[0] : channels[1] ?? channels[0];
  const length = channels.length === 1 ? srcL.length : Math.max(srcL.length, srcR.length);

  const outL = new Float32Array(length);
  const outR = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    outL[i] = sanitizeSample(i < srcL.length ? srcL[i] : 0);
    outR[i] = sanitizeSample(i < srcR.length ? srcR[i] : 0);
  }
  return [outL, outR];
}

/**
 * Compute ITU-R BS.1770-4 K-weighting cascaded biquad coefficients.
 * Uses exact standard table values at 48000 Hz and the corresponding bilinear
 * design equations for 44100 Hz and arbitrary sample rates.
 */
function getKWeightingCoeffs(sampleRate: number): [BiquadCoeffs, BiquadCoeffs] {
  if (sampleRate === 48000) {
    return [
      {
        b0: 1.53512485958697,
        b1: -2.69169618940638,
        b2: 1.19839281085285,
        a1: -1.69065929318241,
        a2: 0.73248077421585,
      },
      {
        b0: 1.0,
        b1: -2.0,
        b2: 1.0,
        a1: -1.99004745483398,
        a2: 0.99007225036621,
      },
    ];
  }

  // Stage 1: pre-filter high-shelf modeling acoustic head effect
  const f0Shelf = Math.min(1681.974450955533, sampleRate * 0.45);
  const gDb = 3.999843853973347;
  const qShelf = 0.7071752369554196;
  const kShelf = Math.tan((Math.PI * f0Shelf) / sampleRate);
  const vh = Math.pow(10, gDb / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0Shelf = 1 + kShelf / qShelf + kShelf * kShelf;

  const stage1: BiquadCoeffs = {
    b0: (vh + (vb * kShelf) / qShelf + kShelf * kShelf) / a0Shelf,
    b1: (2 * (kShelf * kShelf - vh)) / a0Shelf,
    b2: (vh - (vb * kShelf) / qShelf + kShelf * kShelf) / a0Shelf,
    a1: (2 * (kShelf * kShelf - 1)) / a0Shelf,
    a2: (1 - kShelf / qShelf + kShelf * kShelf) / a0Shelf,
  };

  // Stage 2: RLB high-pass weighting curve
  const f0Rlb = Math.min(38.13547087602444, sampleRate * 0.45);
  const qRlb = 0.5003270373238773;
  const kRlb = Math.tan((Math.PI * f0Rlb) / sampleRate);
  const a0Rlb = 1 + kRlb / qRlb + kRlb * kRlb;

  const stage2: BiquadCoeffs = {
    b0: 1.0,
    b1: -2.0,
    b2: 1.0,
    a1: (2 * (kRlb * kRlb - 1)) / a0Rlb,
    a2: (1 - kRlb / qRlb + kRlb * kRlb) / a0Rlb,
  };

  return [stage1, stage2];
}

function applyKWeightingAndComputeSubBlockEnergies(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  subBlockSize: number,
  blockSize: number,
  stepSize: number,
): number[] {
  const length = left.length;
  const [s1, s2] = getKWeightingCoeffs(sampleRate);

  let l1z1 = 0;
  let l1z2 = 0;
  let l2z1 = 0;
  let l2z2 = 0;
  let r1z1 = 0;
  let r1z2 = 0;
  let r2z1 = 0;
  let r2z2 = 0;

  // Fast path: 400 ms block equals exactly 4 * 100 ms sub-blocks (true for 44100, 48000, etc.)
  if (length >= blockSize && blockSize === 4 * stepSize && stepSize === subBlockSize) {
    const numSubBlocks = Math.floor(length / subBlockSize);
    const subEnergies = new Float64Array(numSubBlocks);

    for (let sb = 0; sb < numSubBlocks; sb++) {
      const start = sb * subBlockSize;
      const end = start + subBlockSize;
      let sumSq = 0;

      for (let i = start; i < end; i++) {
        const xL = left[i];
        const y1L = s1.b0 * xL + l1z1;
        l1z1 = s1.b1 * xL - s1.a1 * y1L + l1z2;
        l1z2 = s1.b2 * xL - s1.a2 * y1L;

        const y2L = s2.b0 * y1L + l2z1;
        l2z1 = s2.b1 * y1L - s2.a1 * y2L + l2z2;
        l2z2 = s2.b2 * y1L - s2.a2 * y2L;

        const xR = right[i];
        const y1R = s1.b0 * xR + r1z1;
        r1z1 = s1.b1 * xR - s1.a1 * y1R + r1z2;
        r1z2 = s1.b2 * xR - s1.a2 * y1R;

        const y2R = s2.b0 * y1R + r2z1;
        r2z1 = s2.b1 * y1R - s2.a1 * y2R + r2z2;
        r2z2 = s2.b2 * y1R - s2.a2 * y2R;

        sumSq += y2L * y2L + y2R * y2R;
      }

      subEnergies[sb] = sumSq;
    }

    const blockEnergies: number[] = [];
    for (let j = 0; j + 3 < numSubBlocks; j++) {
      const total = subEnergies[j] + subEnergies[j + 1] + subEnergies[j + 2] + subEnergies[j + 3];
      blockEnergies.push(total / blockSize);
    }
    return blockEnergies;
  }

  // General path: filter into buffers and compute overlapping blocks or single short block
  const weightedL = new Float64Array(length);
  const weightedR = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    const xL = left[i];
    const y1L = s1.b0 * xL + l1z1;
    l1z1 = s1.b1 * xL - s1.a1 * y1L + l1z2;
    l1z2 = s1.b2 * xL - s1.a2 * y1L;

    const y2L = s2.b0 * y1L + l2z1;
    l2z1 = s2.b1 * y1L - s2.a1 * y2L + l2z2;
    l2z2 = s2.b2 * y1L - s2.a2 * y2L;
    weightedL[i] = y2L;

    const xR = right[i];
    const y1R = s1.b0 * xR + r1z1;
    r1z1 = s1.b1 * xR - s1.a1 * y1R + r1z2;
    r1z2 = s1.b2 * xR - s1.a2 * y1R;

    const y2R = s2.b0 * y1R + r2z1;
    r2z1 = s2.b1 * y1R - s2.a1 * y2R + r2z2;
    r2z2 = s2.b2 * y1R - s2.a2 * y2R;
    weightedR[i] = y2R;
  }

  if (length < blockSize) {
    let sumSq = 0;
    for (let i = 0; i < length; i++) {
      sumSq += weightedL[i] * weightedL[i] + weightedR[i] * weightedR[i];
    }
    return [sumSq / length];
  }

  const blockEnergies: number[] = [];
  for (let start = 0; start + blockSize <= length; start += stepSize) {
    let sumSq = 0;
    const end = start + blockSize;
    for (let i = start; i < end; i++) {
      sumSq += weightedL[i] * weightedL[i] + weightedR[i] * weightedR[i];
    }
    blockEnergies.push(sumSq / blockSize);
  }
  return blockEnergies;
}

/**
 * Compute integrated loudness (ITU-R BS.1770-4 K-weighted with -70 LKFS absolute
 * and -10 LU relative gating), sample peak dBFS, and RMS dBFS.
 */
export function measureLoudness(
  channels: Float32Array[],
  sampleRate: number,
): LoudnessMeasurement {
  validateSampleRate(sampleRate);

  const [left, right] = resolveStereoCopy(channels);
  const length = left.length;
  if (length === 0) {
    return {
      integratedLufs: null,
      samplePeakDbfs: -Infinity,
      rmsDbfs: -Infinity,
    };
  }

  let maxAbs = 0;
  let totalSumSq = 0;
  for (let i = 0; i < length; i++) {
    const sL = left[i];
    const sR = right[i];
    const aL = sL < 0 ? -sL : sL;
    const aR = sR < 0 ? -sR : sR;
    if (aL > maxAbs) maxAbs = aL;
    if (aR > maxAbs) maxAbs = aR;
    totalSumSq += sL * sL + sR * sR;
  }

  const samplePeakDbfs = maxAbs === 0 ? -Infinity : 20 * Math.log10(maxAbs);
  const meanSquare = totalSumSq / (2 * length);
  const rmsDbfs = meanSquare === 0 ? -Infinity : 10 * Math.log10(meanSquare);

  const stepSize = Math.max(1, Math.round(STEP_DURATION_SEC * sampleRate));
  const blockSize = Math.max(1, Math.round(BLOCK_DURATION_SEC * sampleRate));

  const blockEnergies = applyKWeightingAndComputeSubBlockEnergies(
    left,
    right,
    sampleRate,
    stepSize,
    blockSize,
    stepSize,
  );

  // Stage 1: absolute gate at -70 LKFS
  let absSum = 0;
  let absCount = 0;
  for (let i = 0; i < blockEnergies.length; i++) {
    const energy = blockEnergies[i];
    if (energy <= 0) {
      continue;
    }
    const blockLufs = LKFS_OFFSET + 10 * Math.log10(energy);
    if (blockLufs > ABSOLUTE_GATE_LKFS) {
      absSum += energy;
      absCount++;
    }
  }

  if (absCount === 0) {
    return {
      integratedLufs: null,
      samplePeakDbfs,
      rmsDbfs,
    };
  }

  const meanAbsEnergy = absSum / absCount;
  const relativeThreshold = LKFS_OFFSET + 10 * Math.log10(meanAbsEnergy) + RELATIVE_GATE_OFFSET_LU;

  // Stage 2: relative gate at meanAbsoluteEnergyDb - 10 LU (and still above absolute gate)
  let relSum = 0;
  let relCount = 0;
  for (let i = 0; i < blockEnergies.length; i++) {
    const energy = blockEnergies[i];
    if (energy <= 0) {
      continue;
    }
    const blockLufs = LKFS_OFFSET + 10 * Math.log10(energy);
    if (blockLufs > ABSOLUTE_GATE_LKFS && blockLufs > relativeThreshold) {
      relSum += energy;
      relCount++;
    }
  }

  if (relCount === 0) {
    return {
      integratedLufs: null,
      samplePeakDbfs,
      rmsDbfs,
    };
  }

  const integratedLufs = LKFS_OFFSET + 10 * Math.log10(relSum / relCount);
  return {
    integratedLufs,
    samplePeakDbfs,
    rmsDbfs,
  };
}

/**
 * Compute a float32-safe ceiling amplitude whose stored Float32Array magnitude
 * never rounds above `ceilingDbfs` when converted back to dBFS.
 */
function computeSafeFloat32Ceiling(ceilingDbfs: number): number {
  const linear = Math.pow(10, ceilingDbfs / 20);
  if (linear <= 0) {
    return 0;
  }
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  f32[0] = linear;
  while (u32[0] > 0 && (f32[0] > linear || 20 * Math.log10(f32[0]) > ceilingDbfs)) {
    u32[0] -= 1;
  }
  return f32[0];
}

/**
 * Normalize audio loudness toward `targetLufs` (gain clamped to `[-24, +24] dB`)
 * with a stereo-linked sample-domain soft-knee peak limiter at `ceilingDbfs` (default `-1.0`).
 */
export function normalizeAudioLoudness(
  channels: Float32Array[],
  sampleRate: number,
  options: LoudnessNormalizeOptions,
): LoudnessNormalizeResult {
  validateSampleRate(sampleRate);
  if (!Number.isFinite(options.targetLufs)) {
    throw new Error(`Invalid targetLufs: ${options.targetLufs}. Must be a finite number.`);
  }
  const ceilingDbfs = options.ceilingDbfs ?? DEFAULT_CEILING_DBFS;
  if (!Number.isFinite(ceilingDbfs)) {
    throw new Error(`Invalid ceilingDbfs: ${ceilingDbfs}. Must be a finite number.`);
  }

  const [left, right] = resolveStereoCopy(channels);
  const measurement = measureLoudness([left, right], sampleRate);

  if (measurement.integratedLufs === null) {
    return {
      channels: [left, right],
      appliedGainDb: 0,
      beforeLufs: null,
      afterPeakDbfs: measurement.samplePeakDbfs,
    };
  }

  const appliedGainDb = clampRange(
    options.targetLufs - measurement.integratedLufs,
    MIN_GAIN_DB,
    MAX_GAIN_DB,
  );
  const linearGain = Math.pow(10, appliedGainDb / 20);
  const ceilingLin = computeSafeFloat32Ceiling(ceilingDbfs);
  const kneeStart = ceilingLin * LIMITER_KNEE_RATIO;
  const headroom = ceilingLin - kneeStart;

  const length = left.length;
  const outL = new Float32Array(length);
  const outR = new Float32Array(length);
  let maxAbs = 0;

  for (let i = 0; i < length; i++) {
    let sL = left[i] * linearGain;
    let sR = right[i] * linearGain;

    if (ceilingLin === 0) {
      sL = 0;
      sR = 0;
    } else {
      const aL = sL < 0 ? -sL : sL;
      const aR = sR < 0 ? -sR : sR;
      const peak = aL > aR ? aL : aR;

      if (peak > kneeStart) {
        const limitedPeak =
          headroom > 0
            ? kneeStart + headroom * Math.tanh((peak - kneeStart) / headroom)
            : ceilingLin;
        const scale = limitedPeak / peak;
        sL *= scale;
        sR *= scale;
      }

      if (sL > ceilingLin) sL = ceilingLin;
      else if (sL < -ceilingLin) sL = -ceilingLin;
      if (sR > ceilingLin) sR = ceilingLin;
      else if (sR < -ceilingLin) sR = -ceilingLin;
    }

    outL[i] = sL === 0 ? 0 : sL;
    outR[i] = sR === 0 ? 0 : sR;

    const outAbsL = outL[i] < 0 ? -outL[i] : outL[i];
    const outAbsR = outR[i] < 0 ? -outR[i] : outR[i];
    if (outAbsL > maxAbs) maxAbs = outAbsL;
    if (outAbsR > maxAbs) maxAbs = outAbsR;
  }

  return {
    channels: [outL, outR],
    appliedGainDb,
    beforeLufs: measurement.integratedLufs,
    afterPeakDbfs: maxAbs === 0 ? -Infinity : 20 * Math.log10(maxAbs),
  };
}
