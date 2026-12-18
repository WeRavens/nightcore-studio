import { DEFAULT_EQ_FREQUENCIES, type EditorParams } from '../types/studio';
import { generateStereoReverbIR } from './reverbIr';

const BASS_FREQUENCY_HZ = 100;
const TREBLE_FREQUENCY_HZ = 6000;
const EQ_PEAKING_Q = 1.0;
const MIN_GAIN_DB = -12;
const MAX_GAIN_DB = 12;
const MIN_VOLUME_PERCENT = 0;
const MAX_VOLUME_PERCENT = 150;
const MIN_REVERB_MIX = 0;
const MAX_REVERB_MIX = 100;
const MIN_REVERB_DECAY = 1.5;
const MAX_REVERB_DECAY = 3.8;
const LIMITER_THRESHOLD_DB = -1.5;
const LIMITER_KNEE = 6;
const LIMITER_RATIO = 12;
const LIMITER_ATTACK_SECONDS = 0.003;
const LIMITER_RELEASE_SECONDS = 0.15;
const ANALYSER_FFT_SIZE = 2048;
const ANALYSER_SMOOTHING = 0.8;
const PARAM_RAMP_SECONDS = 0.015;

export interface AudioEffectChain {
  context: BaseAudioContext;
  input: GainNode;
  bassFilter: BiquadFilterNode;
  trebleFilter: BiquadFilterNode;
  eqFilters: [
    BiquadFilterNode,
    BiquadFilterNode,
    BiquadFilterNode,
    BiquadFilterNode,
    BiquadFilterNode,
  ];
  dryGain: GainNode;
  wetGain: GainNode;
  convolver: ConvolverNode;
  masterGain: GainNode;
  limiter: DynamicsCompressorNode;
  analyser: AnalyserNode | null;
  output: AudioNode;
  lastReverbDecay: number | null;
}

function clampRange(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

/**
 * Ramp an `AudioParam` smoothly from its live value at `currentTime` to `targetValue` over `rampSeconds`.
 * Prefers `cancelAndHoldAtTime` when supported; otherwise captures `param.value` before `cancelScheduledValues`.
 */
export function rampAudioParam(
  param: AudioParam,
  targetValue: number,
  currentTime: number,
  rampSeconds = PARAM_RAMP_SECONDS
): void {
  const safeValue = Number.isFinite(targetValue) ? targetValue : 0;
  const safeTime = Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0;
  const safeRamp =
    Number.isFinite(rampSeconds) && rampSeconds > 0 ? rampSeconds : PARAM_RAMP_SECONDS;

  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(safeTime);
    const heldValue = Number.isFinite(param.value) ? param.value : safeValue;
    if (
      typeof param.setValueAtTime === 'function' &&
      typeof param.linearRampToValueAtTime === 'function'
    ) {
      param.setValueAtTime(heldValue, safeTime);
      param.linearRampToValueAtTime(safeValue, safeTime + safeRamp);
      return;
    }
  } else {
    const currentValue = Number.isFinite(param.value) ? param.value : safeValue;
    if (typeof param.cancelScheduledValues === 'function') {
      param.cancelScheduledValues(safeTime);
    }
    if (
      typeof param.setValueAtTime === 'function' &&
      typeof param.linearRampToValueAtTime === 'function'
    ) {
      param.setValueAtTime(currentValue, safeTime);
      param.linearRampToValueAtTime(safeValue, safeTime + safeRamp);
      return;
    }
  }

  param.value = safeValue;
}

function setAudioParam(param: AudioParam, targetValue: number, currentTime?: number): void {
  const safeValue = Number.isFinite(targetValue) ? targetValue : 0;
  if (currentTime !== undefined && Number.isFinite(currentTime) && currentTime >= 0) {
    rampAudioParam(param, safeValue, currentTime, PARAM_RAMP_SECONDS);
    return;
  }
  param.value = safeValue;
}

/**
 * Create the shared Nightcore Studio Web Audio effect chain:
 * Input -> Bass -> Treble -> 5-Band EQ -> Dry/Wet Reverb -> Master Volume -> Soft Limiter -> [Analyser].
 */
export function createEffectChain(
  ctx: BaseAudioContext,
  includeAnalyser = true
): AudioEffectChain {
  const input = ctx.createGain();
  input.gain.value = 1;

  const bassFilter = ctx.createBiquadFilter();
  bassFilter.type = 'lowshelf';
  bassFilter.frequency.value = BASS_FREQUENCY_HZ;
  bassFilter.gain.value = 0;

  const trebleFilter = ctx.createBiquadFilter();
  trebleFilter.type = 'highshelf';
  trebleFilter.frequency.value = TREBLE_FREQUENCY_HZ;
  trebleFilter.gain.value = 0;

  const eqFilters = DEFAULT_EQ_FREQUENCIES.map((freq) => {
    const filter = ctx.createBiquadFilter();
    filter.type = 'peaking';
    filter.frequency.value = freq;
    filter.Q.value = EQ_PEAKING_Q;
    filter.gain.value = 0;
    return filter;
  }) as [
    BiquadFilterNode,
    BiquadFilterNode,
    BiquadFilterNode,
    BiquadFilterNode,
    BiquadFilterNode,
  ];

  const dryGain = ctx.createGain();
  dryGain.gain.value = 1;

  const convolver = ctx.createConvolver();

  const wetGain = ctx.createGain();
  wetGain.gain.value = 0;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 1;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = LIMITER_THRESHOLD_DB;
  limiter.knee.value = LIMITER_KNEE;
  limiter.ratio.value = LIMITER_RATIO;
  limiter.attack.value = LIMITER_ATTACK_SECONDS;
  limiter.release.value = LIMITER_RELEASE_SECONDS;

  const analyser = includeAnalyser ? ctx.createAnalyser() : null;
  if (analyser) {
    analyser.fftSize = ANALYSER_FFT_SIZE;
    analyser.smoothingTimeConstant = ANALYSER_SMOOTHING;
  }

  // Wire signal graph: Input -> Bass -> Treble -> 5-band EQ -> Dry/Wet -> Master -> Limiter -> Analyser
  input.connect(bassFilter);
  bassFilter.connect(trebleFilter);
  trebleFilter.connect(eqFilters[0]);
  eqFilters[0].connect(eqFilters[1]);
  eqFilters[1].connect(eqFilters[2]);
  eqFilters[2].connect(eqFilters[3]);
  eqFilters[3].connect(eqFilters[4]);

  const postEq = eqFilters[4];
  postEq.connect(dryGain);
  postEq.connect(convolver);
  convolver.connect(wetGain);

  dryGain.connect(masterGain);
  wetGain.connect(masterGain);
  masterGain.connect(limiter);

  let output: AudioNode = limiter;
  if (analyser) {
    limiter.connect(analyser);
    output = analyser;
  }

  return {
    context: ctx,
    input,
    bassFilter,
    trebleFilter,
    eqFilters,
    dryGain,
    wetGain,
    convolver,
    masterGain,
    limiter,
    analyser,
    output,
    lastReverbDecay: null,
  };
}

/**
 * Apply editor effect parameters (or bypass for A/B Original comparison) to the shared chain.
 * When `currentTime` is supplied, schedules a smooth 15ms linear ramp to avoid zipper noise/clicks.
 */
export function applyParamsToChain(
  chain: AudioEffectChain,
  params: EditorParams,
  isOriginalBypass: boolean,
  currentTime?: number
): void {
  const bassDb = isOriginalBypass ? 0 : clampRange(params.bassDb, MIN_GAIN_DB, MAX_GAIN_DB, 0);
  const trebleDb = isOriginalBypass ? 0 : clampRange(params.trebleDb, MIN_GAIN_DB, MAX_GAIN_DB, 0);

  setAudioParam(chain.bassFilter.gain, bassDb, currentTime);
  setAudioParam(chain.trebleFilter.gain, trebleDb, currentTime);

  for (let i = 0; i < chain.eqFilters.length; i++) {
    const bandDb =
      isOriginalBypass || !params.eqEnabled
        ? 0
        : clampRange(params.eqBands[i] ?? 0, MIN_GAIN_DB, MAX_GAIN_DB, 0);
    setAudioParam(chain.eqFilters[i].gain, bandDb, currentTime);
  }

  const mixNorm = isOriginalBypass
    ? 0
    : clampRange(params.reverbMix, MIN_REVERB_MIX, MAX_REVERB_MIX, 0) / 100;

  const dryLevel = mixNorm <= 0 ? 1 : mixNorm >= 1 ? 0 : Math.cos(mixNorm * Math.PI * 0.5);
  const wetLevel = mixNorm <= 0 ? 0 : mixNorm >= 1 ? 1 : Math.sin(mixNorm * Math.PI * 0.5);

  const safeDecay = clampRange(params.reverbDecay, MIN_REVERB_DECAY, MAX_REVERB_DECAY, 1.5);
  if (
    !isOriginalBypass &&
    mixNorm > 0 &&
    (chain.convolver.buffer === null || chain.lastReverbDecay !== safeDecay)
  ) {
    chain.convolver.buffer = generateStereoReverbIR(chain.context, safeDecay);
    chain.lastReverbDecay = safeDecay;
  }

  setAudioParam(chain.dryGain.gain, dryLevel, currentTime);
  setAudioParam(chain.wetGain.gain, wetLevel, currentTime);

  const volumeGain = clampRange(params.volume, MIN_VOLUME_PERCENT, MAX_VOLUME_PERCENT, 100) / 100;
  setAudioParam(chain.masterGain.gain, volumeGain, currentTime);
}
