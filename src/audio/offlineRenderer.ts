import type { EditorParams } from '../types/studio';
import { applyParamsToChain, createEffectChain } from './audioChain';
import { clampPitch, clampSpeed } from './math';
import { processWithSoundTouchOffline } from './soundtouchOffline';

const MIN_TAIL_DECAY_SECONDS = 0.4;
const MAX_TAIL_DECAY_SECONDS = 5.0;

/**
 * Compute exact total output sample frames for offline rendering, including the
 * reverb decay tail only when `reverbMix > 0`.
 */
export function computeOfflineRenderLength(
  durationSec: number,
  speed: number,
  reverbMix: number,
  reverbDecay: number,
  sampleRate: number
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return 0;
  }
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    return 0;
  }

  const safeSpeed = clampSpeed(speed);
  const baseSamples = Math.ceil((durationSec / safeSpeed) * sampleRate);

  const safeMix = Number.isFinite(reverbMix) ? Math.min(100, Math.max(0, reverbMix)) : 0;
  if (safeMix <= 0) {
    return baseSamples;
  }

  const safeDecay = Number.isFinite(reverbDecay)
    ? Math.min(MAX_TAIL_DECAY_SECONDS, Math.max(MIN_TAIL_DECAY_SECONDS, reverbDecay))
    : 1.5;
  const tailSamples = Math.ceil(safeDecay * sampleRate);
  return baseSamples + tailSamples;
}

/**
 * Render transformed stereo audio offline through the exact same effect signal chain
 * as live playback. When `params.linked === false`, processes speed & pitch independently
 * via `processWithSoundTouchOffline` prior to `OfflineAudioContext`.
 */
export async function renderTransformedAudio(
  buffer: AudioBuffer,
  params: EditorParams,
  sampleRate: number
): Promise<AudioBuffer> {
  const safeSampleRate =
    Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : 44100;
  const sourceSampleRate =
    Number.isFinite(buffer.sampleRate) && buffer.sampleRate > 0 ? buffer.sampleRate : safeSampleRate;
  const sourceDuration =
    Number.isFinite(buffer.duration) && buffer.duration > 0
      ? buffer.duration
      : buffer.length / sourceSampleRate;

  const safeSpeed = clampSpeed(params.speed);
  const safePitch = clampPitch(params.pitchSemitones);

  if (params.linked) {
    const renderLength = Math.max(
      1,
      computeOfflineRenderLength(
        sourceDuration,
        safeSpeed,
        params.reverbMix,
        params.reverbDecay,
        safeSampleRate
      )
    );
    const offlineCtx = new OfflineAudioContext(2, renderLength, safeSampleRate);
    const chain = createEffectChain(offlineCtx, false);
    applyParamsToChain(chain, params, false);

    const source = offlineCtx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = safeSpeed;
    source.connect(chain.input);
    chain.output.connect(offlineCtx.destination);
    source.start(0);

    return offlineCtx.startRendering();
  }

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  const [stLeft, stRight] = processWithSoundTouchOffline(
    channels,
    sourceSampleRate,
    safeSpeed,
    safePitch
  );

  const stLength = Math.max(1, stLeft.length);
  const processedDuration = stLength / sourceSampleRate;
  const renderLength = Math.max(
    1,
    computeOfflineRenderLength(
      sourceDuration,
      safeSpeed,
      params.reverbMix,
      params.reverbDecay,
      safeSampleRate
    ),
    computeOfflineRenderLength(
      processedDuration,
      1.0,
      params.reverbMix,
      params.reverbDecay,
      safeSampleRate
    )
  );

  const offlineCtx = new OfflineAudioContext(2, renderLength, safeSampleRate);
  const processedBuffer = offlineCtx.createBuffer(2, stLength, sourceSampleRate);
  if (stLeft.length > 0) {
    processedBuffer.getChannelData(0).set(stLeft);
    processedBuffer.getChannelData(1).set(stRight);
  }

  const chain = createEffectChain(offlineCtx, false);
  applyParamsToChain(chain, params, false);

  const source = offlineCtx.createBufferSource();
  source.buffer = processedBuffer;
  source.playbackRate.value = 1.0;
  source.connect(chain.input);
  chain.output.connect(offlineCtx.destination);
  source.start(0);

  return offlineCtx.startRendering();
}
