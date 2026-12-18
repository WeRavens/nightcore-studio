const MIN_DURATION_SECONDS = 2;
const MIN_BPM = 60;
const MAX_BPM = 200;
const HOP_SECONDS = 0.005;
const LOWPASS_CUTOFF_HZ = 250;
const ENVELOPE_LPF_HZ = 15;
const MIN_AC_RMS = 1e-4;
const MIN_RMS_CV = 0.04;
const MIN_RELATIVE_FLUX_STD = 0.015;
const MIN_NORMALIZED_PEAK = 0.12;
const TEMPO_PRIOR_CENTER = 126;
const TEMPO_PRIOR_SIGMA = 0.85;

function tempoPrior(bpm: number): number {
  const octaves = Math.log2(bpm / TEMPO_PRIOR_CENTER) / TEMPO_PRIOR_SIGMA;
  return Math.exp(-0.5 * octaves * octaves);
}

/**
 * Detect tempo in BPM (range 60–200) from mono PCM samples using low-pass onset
 * energy flux and autocorrelation. Returns `null` when audio is shorter than 2s,
 * silent, constant DC, or non-rhythmic.
 */
export function detectBpmFromPcm(monoSamples: Float32Array, sampleRate: number): number | null {
  if (!monoSamples || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return null;
  }

  const totalSamples = monoSamples.length;
  if (totalSamples < sampleRate * MIN_DURATION_SECONDS) {
    return null;
  }

  // Pass 1: compute DC mean so constant-offset signals are zeroed before framing.
  let sum = 0;
  for (let i = 0; i < totalSamples; i++) {
    const sample = monoSamples[i];
    if (Number.isFinite(sample)) {
      sum += sample;
    }
  }
  const mean = sum / totalSamples;

  const hopSamples = Math.max(1, Math.round(sampleRate * HOP_SECONDS));
  const frameRate = sampleRate / hopSamples;
  const numFrames = Math.floor(totalSamples / hopSamples);
  if (numFrames < Math.ceil(frameRate * MIN_DURATION_SECONDS)) {
    return null;
  }

  const dt = 1 / sampleRate;
  const rc = 1 / (2 * Math.PI * LOWPASS_CUTOFF_HZ);
  const lpAlpha = dt / (rc + dt);

  const rawEnergy = new Float32Array(numFrames);
  let acSumSq = 0;
  let lpState = 0;

  // Pass 2: compute AC RMS and ~5ms blended low-pass frame mean-square energy.
  for (let frame = 0; frame < numFrames; frame++) {
    const base = frame * hopSamples;
    let frameSumSq = 0;
    for (let j = 0; j < hopSamples; j++) {
      const raw = monoSamples[base + j];
      const ac = Number.isFinite(raw) ? raw - mean : 0;
      acSumSq += ac * ac;
      lpState += lpAlpha * (ac - lpState);
      const blended = 0.75 * lpState + 0.25 * ac;
      frameSumSq += blended * blended;
    }
    rawEnergy[frame] = frameSumSq / hopSamples;
  }

  const acRms = Math.sqrt(acSumSq / (numFrames * hopSamples));
  if (!Number.isFinite(acRms) || acRms < MIN_AC_RMS) {
    return null;
  }

  // Smooth the energy envelope with a 2-pole ~15 Hz LPF to suppress sub-beat carrier ripple.
  const envDt = 1 / frameRate;
  const envRc = 1 / (2 * Math.PI * ENVELOPE_LPF_HZ);
  const envAlpha = envDt / (envRc + envDt);
  const frameRms = new Float32Array(numFrames);
  let env1 = rawEnergy[0];
  let env2 = rawEnergy[0];
  for (let frame = 0; frame < numFrames; frame++) {
    env1 += envAlpha * (rawEnergy[frame] - env1);
    env2 += envAlpha * (env1 - env2);
    frameRms[frame] = Math.sqrt(env2 > 0 ? env2 : 0);
  }

  // Skip initial settling frames when checking envelope modulation depth.
  const settleFrames = Math.min(numFrames - 1, Math.round(frameRate * 0.1));
  const activeCount = numFrames - settleFrames;
  if (activeCount < Math.ceil(frameRate * 1.5)) {
    return null;
  }

  let rmsSum = 0;
  for (let frame = settleFrames; frame < numFrames; frame++) {
    rmsSum += frameRms[frame];
  }
  const rmsMean = rmsSum / activeCount;
  if (!Number.isFinite(rmsMean) || rmsMean <= 1e-6) {
    return null;
  }

  let rmsVarSum = 0;
  for (let frame = settleFrames; frame < numFrames; frame++) {
    const d = frameRms[frame] - rmsMean;
    rmsVarSum += d * d;
  }
  const rmsCv = Math.sqrt(rmsVarSum / activeCount) / rmsMean;
  if (!Number.isFinite(rmsCv) || rmsCv < MIN_RMS_CV) {
    return null;
  }

  // Half-wave rectified onset flux after settling window.
  const flux = new Float32Array(numFrames);
  let fluxSum = 0;
  for (let frame = settleFrames + 1; frame < numFrames; frame++) {
    const diff = frameRms[frame] - frameRms[frame - 1];
    if (diff > 0) {
      flux[frame] = diff;
      fluxSum += diff;
    }
  }

  const fluxMean = fluxSum / numFrames;
  if (!Number.isFinite(fluxMean) || fluxMean <= 0) {
    return null;
  }

  const centered = new Float32Array(numFrames);
  let zeroLag = 0;
  for (let frame = 0; frame < numFrames; frame++) {
    const c = flux[frame] - fluxMean;
    centered[frame] = c;
    zeroLag += c * c;
  }

  const fluxStd = Math.sqrt(zeroLag / numFrames);
  if (!Number.isFinite(fluxStd) || fluxStd / rmsMean < MIN_RELATIVE_FLUX_STD || zeroLag <= 1e-12) {
    return null;
  }

  const minLag = Math.max(2, Math.floor((60 * frameRate) / MAX_BPM));
  const maxLag = Math.min(numFrames - 2, Math.ceil((60 * frameRate) / MIN_BPM));
  if (minLag >= maxLag) {
    return null;
  }

  const searchStart = Math.max(1, minLag - 1);
  const searchEnd = Math.min(numFrames - 2, maxLag + 1);
  const corr = new Float32Array(searchEnd + 1);
  let maxRawCorr = 0;

  for (let lag = searchStart; lag <= searchEnd; lag++) {
    let dot = 0;
    const limit = numFrames - lag;
    for (let i = 0; i < limit; i++) {
      dot += centered[i] * centered[i + lag];
    }
    const normalized = dot / zeroLag;
    corr[lag] = normalized;
    if (lag >= minLag && lag <= maxLag && normalized > maxRawCorr) {
      maxRawCorr = normalized;
    }
  }

  if (!Number.isFinite(maxRawCorr) || maxRawCorr < MIN_NORMALIZED_PEAK) {
    return null;
  }

  let bestLag = -1;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (corr[lag] < corr[lag - 1] || corr[lag] < corr[lag + 1]) {
      continue;
    }
    const bpm = (60 * frameRate) / lag;
    const score = corr[lag] * tempoPrior(bpm);
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  if (bestLag < 0 || corr[bestLag] < MIN_NORMALIZED_PEAK) {
    return null;
  }

  // Disambiguate half-tempo octave errors when half-period also exhibits a strong pulse.
  const halfLag = Math.round(bestLag / 2);
  if (halfLag >= minLag && halfLag <= maxLag && corr[halfLag] >= 0.7 * corr[bestLag]) {
    let localPeak = halfLag;
    for (let offset = -2; offset <= 2; offset++) {
      const candidate = halfLag + offset;
      if (candidate >= minLag && candidate <= maxLag && corr[candidate] > corr[localPeak]) {
        localPeak = candidate;
      }
    }
    bestLag = localPeak;
  }

  // Parabolic interpolation around bestLag for sub-frame BPM accuracy.
  let refinedLag = bestLag;
  if (bestLag > searchStart && bestLag < searchEnd) {
    const yPrev = corr[bestLag - 1];
    const yCurr = corr[bestLag];
    const yNext = corr[bestLag + 1];
    const denom = yPrev - 2 * yCurr + yNext;
    if (denom < -1e-12) {
      const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (yPrev - yNext)) / denom));
      refinedLag = bestLag + delta;
    }
  }

  const estimatedBpm = (60 * frameRate) / refinedLag;
  if (!Number.isFinite(estimatedBpm)) {
    return null;
  }

  return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(estimatedBpm)));
}
