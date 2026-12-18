import { SimpleFilter, SoundTouch, type AudioSource } from 'soundtouchjs';

const PADDING_FRAMES = 32768;
const EXTRACT_CHUNK_FRAMES = 4096;

function sanitizeSample(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

class PaddedStereoSource implements AudioSource {
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  private readonly sourceLength: number;
  private readonly totalLength: number;

  constructor(left: Float32Array, right: Float32Array, sourceLength: number) {
    this.left = left;
    this.right = right;
    this.sourceLength = sourceLength;
    this.totalLength = sourceLength + PADDING_FRAMES;
  }

  extract(target: Float32Array, numFrames = 0, position = 0): number {
    if (position >= this.totalLength || numFrames <= 0) {
      return 0;
    }
    const available = Math.min(numFrames, this.totalLength - position);
    for (let i = 0; i < available; i++) {
      const idx = position + i;
      if (idx < this.sourceLength) {
        const l = idx < this.left.length ? sanitizeSample(this.left[idx]) : 0;
        const r = idx < this.right.length ? sanitizeSample(this.right[idx]) : l;
        target[i * 2] = l;
        target[i * 2 + 1] = r;
      } else {
        target[i * 2] = 0;
        target[i * 2 + 1] = 0;
      }
    }
    return available;
  }
}

/**
 * Process mono or stereo PCM channels offline using SoundTouch time-stretching
 * and pitch-shifting. Mono inputs duplicate channel 0 to both L and R stereo channels.
 */
export function processWithSoundTouchOffline(
  channels: Float32Array[],
  sampleRate: number,
  tempo: number,
  pitchSemitones: number
): [Float32Array, Float32Array] {
  if (!channels || channels.length === 0 || !channels[0] || channels[0].length === 0) {
    return [new Float32Array(0), new Float32Array(0)];
  }

  // Keep parameter validation explicit even though SoundTouch operates on ratios.
  void sampleRate;

  const leftIn = channels[0];
  const rightIn = channels.length > 1 && channels[1] && channels[1].length > 0 ? channels[1] : leftIn;
  const sourceLength = Math.max(leftIn.length, rightIn.length);

  const safeTempo =
    Number.isFinite(tempo) && tempo > 0 ? Math.min(4.0, Math.max(0.25, tempo)) : 1.0;
  const safePitch = Number.isFinite(pitchSemitones)
    ? Math.min(24, Math.max(-24, pitchSemitones))
    : 0;

  if (safeTempo === 1.0 && safePitch === 0) {
    const outL = new Float32Array(sourceLength);
    const outR = new Float32Array(sourceLength);
    for (let i = 0; i < sourceLength; i++) {
      const l = i < leftIn.length ? sanitizeSample(leftIn[i]) : 0;
      const r = i < rightIn.length ? sanitizeSample(rightIn[i]) : l;
      outL[i] = l;
      outR[i] = r;
    }
    return [outL, outR];
  }

  const st = new SoundTouch();
  st.tempo = safeTempo;
  st.pitchSemitones = safePitch;

  const source = new PaddedStereoSource(leftIn, rightIn, sourceLength);
  const filter = new SimpleFilter(source, st);

  const targetFrames = Math.max(1, Math.round(sourceLength / safeTempo));
  const outL = new Float32Array(targetFrames);
  const outR = new Float32Array(targetFrames);
  const interleavedChunk = new Float32Array(EXTRACT_CHUNK_FRAMES * 2);

  let framesWritten = 0;
  while (framesWritten < targetFrames) {
    const framesExtracted = filter.extract(interleavedChunk, EXTRACT_CHUNK_FRAMES);
    if (framesExtracted <= 0) {
      break;
    }
    const framesToCopy = Math.min(framesExtracted, targetFrames - framesWritten);
    for (let i = 0; i < framesToCopy; i++) {
      outL[framesWritten + i] = sanitizeSample(interleavedChunk[i * 2]);
      outR[framesWritten + i] = sanitizeSample(interleavedChunk[i * 2 + 1]);
    }
    framesWritten += framesToCopy;
  }

  if (framesWritten < targetFrames) {
    return [outL.slice(0, framesWritten), outR.slice(0, framesWritten)];
  }

  return [outL, outR];
}
