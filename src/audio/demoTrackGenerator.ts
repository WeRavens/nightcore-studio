const DEMO_BPM = 128;
const DEMO_DURATION_SECONDS = 24;
const DEFAULT_SAMPLE_RATE = 44100;

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createWhiteNoiseBuffer(ctx: BaseAudioContext, durationSec: number): AudioBuffer {
  const length = Math.max(1, Math.round(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function scheduleKick(ctx: BaseAudioContext, dest: AudioNode, time: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(145, time);
  osc.frequency.exponentialRampToValueAtTime(48, time + 0.085);

  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(0.85, time + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.22);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(time);
  osc.stop(time + 0.24);
}

function scheduleSnare(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  time: number
): void {
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuffer;
  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.setValueAtTime(1400, time);
  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.32, time);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.16);

  noiseSrc.connect(hpf);
  hpf.connect(noiseGain);
  noiseGain.connect(dest);
  noiseSrc.start(time);
  noiseSrc.stop(time + 0.17);

  const bodyOsc = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  bodyOsc.type = 'triangle';
  bodyOsc.frequency.setValueAtTime(210, time);
  bodyOsc.frequency.exponentialRampToValueAtTime(115, time + 0.07);
  bodyGain.gain.setValueAtTime(0.26, time);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);

  bodyOsc.connect(bodyGain);
  bodyGain.connect(dest);
  bodyOsc.start(time);
  bodyOsc.stop(time + 0.11);
}

function scheduleHiHat(
  ctx: BaseAudioContext,
  dest: AudioNode,
  noiseBuffer: AudioBuffer,
  time: number,
  accent: boolean
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.setValueAtTime(7500, time);
  const gain = ctx.createGain();
  const peak = accent ? 0.14 : 0.08;
  gain.gain.setValueAtTime(peak, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.055);

  src.connect(hpf);
  hpf.connect(gain);
  gain.connect(dest);
  src.start(time);
  src.stop(time + 0.06);
}

function schedulePadChord(
  ctx: BaseAudioContext,
  dest: AudioNode,
  notes: readonly number[],
  time: number,
  duration: number
): void {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2400, time);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.001, time);
  env.gain.linearRampToValueAtTime(0.11, time + 0.08);
  env.gain.setValueAtTime(0.1, time + Math.max(0.1, duration - 0.15));
  env.gain.exponentialRampToValueAtTime(0.001, time + duration);

  filter.connect(env);
  env.connect(dest);

  for (const midi of notes) {
    const freq = midiToFreq(midi);
    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(detune, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + duration + 0.02);
    }
  }
}

function scheduleBassNote(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  time: number,
  duration: number
): void {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(midiToFreq(midi), time);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(750, time);
  lpf.frequency.exponentialRampToValueAtTime(260, time + duration);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(0.28, time + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

  osc.connect(lpf);
  lpf.connect(gain);
  gain.connect(dest);
  osc.start(time);
  osc.stop(time + duration + 0.01);
}

function scheduleLeadNote(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midi: number,
  time: number,
  duration: number
): void {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(4200, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, time);
  gain.gain.linearRampToValueAtTime(0.14, time + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.001, time + duration);

  filter.connect(gain);
  gain.connect(dest);

  const freq = midiToFreq(midi);
  const oscA = ctx.createOscillator();
  oscA.type = 'square';
  oscA.frequency.setValueAtTime(freq, time);
  oscA.detune.setValueAtTime(-5, time);

  const oscB = ctx.createOscillator();
  oscB.type = 'sawtooth';
  oscB.frequency.setValueAtTime(freq, time);
  oscB.detune.setValueAtTime(5, time);

  oscA.connect(filter);
  oscB.connect(filter);
  oscA.start(time);
  oscB.start(time);
  oscA.stop(time + duration + 0.02);
  oscB.stop(time + duration + 0.02);
}

/**
 * Synthesize a 24-second, 128 BPM stereo anime/EDM Nightcore-ready demo track
 * entirely client-side via `OfflineAudioContext`.
 */
export async function generateDemoTrackBuffer(
  sampleRate: number = DEFAULT_SAMPLE_RATE
): Promise<AudioBuffer> {
  const safeRate =
    Number.isFinite(sampleRate) && sampleRate >= 8000 ? Math.round(sampleRate) : DEFAULT_SAMPLE_RATE;
  const totalFrames = Math.round(DEMO_DURATION_SECONDS * safeRate);
  const ctx = new OfflineAudioContext(2, totalFrames, safeRate);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.001, 0);
  masterGain.gain.linearRampToValueAtTime(0.78, 0.02);
  masterGain.gain.setValueAtTime(0.78, DEMO_DURATION_SECONDS - 0.6);
  masterGain.gain.linearRampToValueAtTime(0.0, DEMO_DURATION_SECONDS - 0.02);

  const glueCompressor = ctx.createDynamicsCompressor();
  glueCompressor.threshold.setValueAtTime(-4, 0);
  glueCompressor.knee.setValueAtTime(6, 0);
  glueCompressor.ratio.setValueAtTime(4, 0);
  glueCompressor.attack.setValueAtTime(0.005, 0);
  glueCompressor.release.setValueAtTime(0.12, 0);

  masterGain.connect(glueCompressor);
  glueCompressor.connect(ctx.destination);

  const noiseBuffer = createWhiteNoiseBuffer(ctx, 0.25);
  const beatSec = 60 / DEMO_BPM;
  const eighthSec = beatSec / 2;

  // Classic uplifting anime/trance progression: Am - F - C - G (4 beats per chord).
  const progression: ReadonlyArray<{ bass: number; chord: readonly number[] }> = [
    { bass: 45, chord: [57, 60, 64] }, // Am
    { bass: 41, chord: [53, 57, 60] }, // F
    { bass: 36, chord: [60, 64, 67] }, // C
    { bass: 43, chord: [55, 59, 62] }, // G
  ];

  // Energetic 16-step (8th-note over 2 bars) lead motif in A minor.
  const leadPattern = [
    69, 72, 76, 72, 79, 76, 74, 72,
    69, 72, 76, 79, 81, 79, 76, 74,
  ];

  const totalBeats = Math.floor((DEMO_DURATION_SECONDS - 0.35) / beatSec);

  for (let beat = 0; beat < totalBeats; beat++) {
    const t = beat * beatSec;

    // 4-on-the-floor kick + backbeat snare on 2 and 4.
    scheduleKick(ctx, masterGain, t);
    if (beat % 2 === 1) {
      scheduleSnare(ctx, masterGain, noiseBuffer, t);
    }

    // Offbeat 8th-note hi-hats.
    scheduleHiHat(ctx, masterGain, noiseBuffer, t, false);
    if (t + eighthSec < DEMO_DURATION_SECONDS - 0.2) {
      scheduleHiHat(ctx, masterGain, noiseBuffer, t + eighthSec, true);
    }

    const chordIndex = Math.floor(beat / 4) % progression.length;
    const step = progression[chordIndex];

    // Pad chord on the downbeat of each 4-beat bar.
    if (beat % 4 === 0) {
      const chordDur = Math.min(beatSec * 4 - 0.05, DEMO_DURATION_SECONDS - t - 0.05);
      if (chordDur > 0.1) {
        schedulePadChord(ctx, masterGain, step.chord, t, chordDur);
      }
    }

    // Pumping offbeat EDM bassline (root + octave).
    scheduleBassNote(ctx, masterGain, step.bass, t + eighthSec * 0.98, eighthSec * 0.85);
    scheduleBassNote(ctx, masterGain, step.bass + 12, t + eighthSec * 0.02, eighthSec * 0.55);

    // Melodic synth lead on 8th-note grid.
    const leadMidiA = leadPattern[(beat * 2) % leadPattern.length];
    const leadMidiB = leadPattern[(beat * 2 + 1) % leadPattern.length];
    scheduleLeadNote(ctx, masterGain, leadMidiA, t, eighthSec * 0.82);
    if (t + eighthSec < DEMO_DURATION_SECONDS - 0.25) {
      scheduleLeadNote(ctx, masterGain, leadMidiB, t + eighthSec, eighthSec * 0.82);
    }
  }

  return ctx.startRendering();
}
