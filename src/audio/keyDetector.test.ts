import { describe, expect, it } from 'vitest';
import {
  buildMusicalKey,
  detectMusicalKeyFromPcm,
  transposeMusicalKey,
} from './keyDetector';

function synthesizeChord(
  frequenciesHz: number[],
  durationSec = 3,
  sampleRate = 44100,
): Float32Array {
  const length = Math.floor(durationSec * sampleRate);
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let val = 0;
    for (const freq of frequenciesHz) {
      val += Math.sin((2 * Math.PI * freq * i) / sampleRate);
    }
    samples[i] = (val / frequenciesHz.length) * 0.45;
  }
  return samples;
}

describe('keyDetector & Camelot Wheel', () => {
  it('detects synthetic A minor and C major chords accurately', () => {
    // A3, C4, E4, A4
    const aMinor = synthesizeChord([220, 261.63, 329.63, 440]);
    const detectedAm = detectMusicalKeyFromPcm(aMinor, 44100);
    expect(detectedAm).not.toBeNull();
    expect(detectedAm?.shortLabel).toBe('Am');
    expect(detectedAm?.camelot).toBe('8A');

    // C3, E3, G3, C4, E4, G4
    const cMajor = synthesizeChord([130.81, 164.81, 196.0, 261.63, 329.63, 392.0]);
    const detectedC = detectMusicalKeyFromPcm(cMajor, 44100);
    expect(detectedC).not.toBeNull();
    expect(detectedC?.shortLabel).toBe('C');
    expect(detectedC?.camelot).toBe('8B');
  });

  it('returns null for silence or short buffers', () => {
    expect(detectMusicalKeyFromPcm(new Float32Array(100), 44100)).toBeNull();
    expect(detectMusicalKeyFromPcm(new Float32Array(8192), 44100)).toBeNull();
  });

  it('transposes musical keys and computes cents remainder', () => {
    const am = buildMusicalKey(9, 'minor', 0.9);
    expect(am.shortLabel).toBe('Am');
    expect(am.camelot).toBe('8A');

    const shifted4 = transposeMusicalKey(am, 4);
    expect(shifted4?.key.shortLabel).toBe('C#m');
    expect(shifted4?.key.camelot).toBe('12A');
    expect(shifted4?.semitoneShift).toBe(4);
    expect(shifted4?.centsRemainder).toBe(0);

    // Classic Nightcore 1.25x (+3.86 st)
    const shiftedClassic = transposeMusicalKey(am, 3.86);
    expect(shiftedClassic?.key.shortLabel).toBe('C#m');
    expect(shiftedClassic?.key.camelot).toBe('12A');
    expect(shiftedClassic?.semitoneShift).toBe(4);
    expect(shiftedClassic?.centsRemainder).toBe(-14);

    // Negative shift wraps cleanly around the octave
    const shiftedDown = transposeMusicalKey(buildMusicalKey(0, 'major'), -1);
    expect(shiftedDown?.key.shortLabel).toBe('B');
    expect(shiftedDown?.key.camelot).toBe('1B');
  });
});
