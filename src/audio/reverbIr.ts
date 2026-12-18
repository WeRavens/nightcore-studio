const MIN_DECAY_SECONDS = 0.4;
const MAX_DECAY_SECONDS = 5.0;
const DEFAULT_DECAY_SECONDS = 1.5;
const DAMPING_CUTOFF_HZ = 5200;

/**
 * Generate a stereo exponentially decaying, low-pass damped noise Impulse Response
 * for `ConvolverNode`, clamping `decaySeconds` to `[0.4, 5.0]`.
 */
export function generateStereoReverbIR(ctx: BaseAudioContext, decaySeconds: number): AudioBuffer {
  const safeDecay = Number.isFinite(decaySeconds)
    ? Math.min(MAX_DECAY_SECONDS, Math.max(MIN_DECAY_SECONDS, decaySeconds))
    : DEFAULT_DECAY_SECONDS;

  const sampleRate = ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const length = Math.max(1, Math.round(sampleRate * safeDecay));
  const buffer = ctx.createBuffer(2, length, sampleRate);

  const dt = 1 / sampleRate;
  const rc = 1 / (2 * Math.PI * DAMPING_CUTOFF_HZ);
  const lpAlpha = dt / (rc + dt);
  const attackSamples = Math.max(1, Math.round(sampleRate * 0.004));
  const fadeOutSamples = Math.max(1, Math.round(sampleRate * 0.02));
  // RT60 decay constant: exp(-6.907755) ~= 0.001 (-60 dB) at end of buffer.
  const decayConstant = 6.907755278982137;

  for (let ch = 0; ch < 2; ch++) {
    const channelData = buffer.getChannelData(ch);
    let lpState = 0;

    for (let i = 0; i < length; i++) {
      const noise = Math.random() * 2 - 1;
      lpState += lpAlpha * (noise - lpState);

      const tNorm = i / length;
      const decayEnv = Math.exp(-decayConstant * tNorm);
      const attackEnv = i < attackSamples ? i / attackSamples : 1;
      const remaining = length - 1 - i;
      const tailEnv = remaining < fadeOutSamples ? remaining / fadeOutSamples : 1;

      channelData[i] = lpState * decayEnv * attackEnv * tailEnv * 0.65;
    }
  }

  return buffer;
}
