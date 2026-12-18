import { describe, it, expect } from 'vitest';
import { detectBpmFromPcm } from './bpmDetector';

function createImpulseTrain(bpm: number, durationSec: number, sampleRate: number): Float32Array {
  const length = Math.round(durationSec * sampleRate);
  const samples = new Float32Array(length);
  const intervalSamples = (60 / bpm) * sampleRate;
  for (let beat = 0; ; beat++) {
    const idx = Math.round(beat * intervalSamples);
    if (idx >= length) {
      break;
    }
    samples[idx] = 1.0;
  }
  return samples;
}

describe('detectBpmFromPcm', () => {
  it('detects 128 BPM from a synthetic 10s impulse train within [126, 130]', () => {
    const sampleRate = 44100;
    const samples = createImpulseTrain(128, 10, sampleRate);
    const bpm = detectBpmFromPcm(samples, sampleRate);
    expect(bpm).not.toBeNull();
    expect(bpm!).toBeGreaterThanOrEqual(126);
    expect(bpm!).toBeLessThanOrEqual(130);
  });

  it('detects 92 BPM and 160 BPM across the 60-200 BPM range', () => {
    const sampleRate = 44100;
    const bpm92 = detectBpmFromPcm(createImpulseTrain(92, 10, sampleRate), sampleRate);
    expect(bpm92).not.toBeNull();
    expect(bpm92!).toBeGreaterThanOrEqual(90);
    expect(bpm92!).toBeLessThanOrEqual(94);

    const bpm160 = detectBpmFromPcm(createImpulseTrain(160, 10, sampleRate), sampleRate);
    expect(bpm160).not.toBeNull();
    expect(bpm160!).toBeGreaterThanOrEqual(158);
    expect(bpm160!).toBeLessThanOrEqual(162);
  });

  it('returns null for silent audio', () => {
    const silent = new Float32Array(44100 * 5);
    expect(detectBpmFromPcm(silent, 44100)).toBeNull();
  });

  it('returns null for audio shorter than 2 seconds', () => {
    const shortSignal = createImpulseTrain(128, 1, 44100);
    expect(detectBpmFromPcm(shortSignal, 44100)).toBeNull();
  });

  it('returns null for constant DC signal', () => {
    const dc = new Float32Array(44100 * 4).fill(0.5);
    expect(detectBpmFromPcm(dc, 44100)).toBeNull();
  });

  it('returns null for a continuous steady tone with no rhythm', () => {
    const sampleRate = 44100;
    for (const freq of [65, 440]) {
      const tone = new Float32Array(sampleRate * 4);
      for (let i = 0; i < tone.length; i++) {
        tone[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate);
      }
      expect(detectBpmFromPcm(tone, sampleRate)).toBeNull();
    }
  });

  it('returns null for a slow ambient swell without rhythmic beats', () => {
    const sampleRate = 44100;
    const ambient = new Float32Array(sampleRate * 8);
    for (let i = 0; i < ambient.length; i++) {
      const t = i / sampleRate;
      const swell = 0.5 * (1 - Math.cos(2 * Math.PI * 0.15 * t));
      ambient[i] = swell * Math.sin(2 * Math.PI * 220 * t);
    }
    expect(detectBpmFromPcm(ambient, sampleRate)).toBeNull();
  });

  it('detects 128 BPM when rhythmic kicks sit on top of a continuous synth pad', () => {
    const sampleRate = 44100;
    const length = sampleRate * 10;
    const mix = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      mix[i] = 0.25 * Math.sin((2 * Math.PI * 220 * i) / sampleRate);
    }
    const intervalSamples = (60 / 128) * sampleRate;
    const kickSamples = Math.round(sampleRate * 0.08);
    for (let beat = 0; ; beat++) {
      const start = Math.round(beat * intervalSamples);
      if (start >= length) break;
      for (let k = 0; k < kickSamples && start + k < length; k++) {
        const env = Math.exp((-k / sampleRate) * 28);
        mix[start + k] += 0.7 * env * Math.sin((2 * Math.PI * 65 * k) / sampleRate);
      }
    }
    const bpm = detectBpmFromPcm(mix, sampleRate);
    expect(bpm).not.toBeNull();
    expect(bpm!).toBeGreaterThanOrEqual(126);
    expect(bpm!).toBeLessThanOrEqual(130);
  });
});
