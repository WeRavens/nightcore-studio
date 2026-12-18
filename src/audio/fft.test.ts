import { describe, it, expect } from 'vitest';
import { computeFrameSpectrumAndWave } from './fft';

function makeSine(freqHz: number, durationSec: number, sampleRate: number): Float32Array {
  const len = Math.round(durationSec * sampleRate);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

describe('computeFrameSpectrumAndWave', () => {
  it('identifies ~440 Hz peak bin and keeps timeDomainData in [0..255]', () => {
    const sampleRate = 44100;
    const fftSize = 2048;
    const sine = makeSine(440, 1, sampleRate);
    const { frequencyData, timeDomainData } = computeFrameSpectrumAndWave(
      sine,
      sine,
      sampleRate,
      0.25,
      fftSize
    );

    expect(frequencyData).toBeInstanceOf(Uint8Array);
    expect(timeDomainData).toBeInstanceOf(Uint8Array);
    expect(frequencyData.length).toBe(fftSize / 2);
    expect(timeDomainData.length).toBe(fftSize);

    let peakBin = 0;
    let peakVal = -1;
    for (let i = 0; i < frequencyData.length; i++) {
      if (frequencyData[i] > peakVal) {
        peakVal = frequencyData[i];
        peakBin = i;
      }
    }

    const expectedBin = Math.round((440 * fftSize) / sampleRate);
    expect(Math.abs(peakBin - expectedBin)).toBeLessThanOrEqual(1);
    expect(peakVal).toBeGreaterThan(200);

    for (let i = 0; i < timeDomainData.length; i++) {
      expect(timeDomainData[i]).toBeGreaterThanOrEqual(0);
      expect(timeDomainData[i]).toBeLessThanOrEqual(255);
    }
  });

  it('handles mono input (same channel passed as L/R) and returns Uint8Array(1024) & Uint8Array(2048)', () => {
    const sampleRate = 44100;
    const mono = makeSine(1000, 0.5, sampleRate);
    const { frequencyData, timeDomainData } = computeFrameSpectrumAndWave(
      mono,
      mono,
      sampleRate,
      0
    );

    expect(frequencyData).toBeInstanceOf(Uint8Array);
    expect(timeDomainData).toBeInstanceOf(Uint8Array);
    expect(frequencyData.length).toBe(1024);
    expect(timeDomainData.length).toBe(2048);
  });

  it('returns zeroed spectrum and centered waveform for silence', () => {
    const sampleRate = 44100;
    const silence = new Float32Array(sampleRate);
    const { frequencyData, timeDomainData } = computeFrameSpectrumAndWave(
      silence,
      silence,
      sampleRate,
      0.1
    );

    expect(Math.max(...frequencyData)).toBe(0);
    for (let i = 0; i < timeDomainData.length; i++) {
      expect(timeDomainData[i]).toBe(128);
    }
  });
});
