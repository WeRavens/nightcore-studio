import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeMp3Pcm } from './mp3Encoder';

function createSineWave(length: number, sampleRate: number, freqHz = 440): Float32Array {
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    samples[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 0.6;
  }
  return samples;
}

describe('encodeMp3Pcm', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('encodes stereo 44100 Hz sine wave at 192 kbps into non-empty audio/mpeg Blob', async () => {
    const left = createSineWave(44100 / 2, 44100, 440);
    const right = createSineWave(44100 / 2, 44100, 554.37);
    const progressEvents: number[] = [];

    const blob = await encodeMp3Pcm([left, right], 44100, 192, (p) => {
      progressEvents.push(p);
    });

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('audio/mpeg');
    expect(blob.size).toBeGreaterThan(1000);
    expect(progressEvents.length).toBeGreaterThanOrEqual(2);
    expect(progressEvents[0]).toBe(0);
    expect(progressEvents[progressEvents.length - 1]).toBe(1);
  });

  it('encodes mono input cleanly without throwing', async () => {
    const mono = createSineWave(8192, 48000, 330);

    const blob = await encodeMp3Pcm([mono], 48000, 256);

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('audio/mpeg');
    expect(blob.size).toBeGreaterThan(0);
  });

  it('uses Web Worker when Worker global is available', async () => {
    const progressEvents: number[] = [];
    const terminate = vi.fn();

    class MockWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      terminate = terminate;

      postMessage(_data: unknown) {
        queueMicrotask(() => {
          this.onmessage?.({ data: { type: 'progress', progress: 0.5 } } as MessageEvent);
          const payload = new Uint8Array([0xff, 0xfb, 0x90, 0x00]).buffer;
          this.onmessage?.({ data: { type: 'done', buffer: payload } } as MessageEvent);
        });
      }
    }

    vi.stubGlobal('Worker', MockWorker);

    const left = createSineWave(2048, 44100, 440);
    const right = createSineWave(2048, 44100, 440);
    const blob = await encodeMp3Pcm([left, right], 44100, 320, (p) => {
      progressEvents.push(p);
    });

    expect(blob.type).toBe('audio/mpeg');
    expect(blob.size).toBe(4);
    expect(progressEvents).toContain(0.5);
    expect(progressEvents[progressEvents.length - 1]).toBe(1);
    expect(terminate).toHaveBeenCalledTimes(1);
  });
});
