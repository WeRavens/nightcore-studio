import { describe, expect, it } from 'vitest';
import { encodeWav16Bit } from './wavEncoder';

async function readBlobBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob'));
    reader.readAsArrayBuffer(blob);
  });
}

function readAscii(view: DataView, start: number, length: number): string {
  let result = '';
  for (let i = 0; i < length; i++) {
    result += String.fromCharCode(view.getUint8(start + i));
  }
  return result;
}

describe('encodeWav16Bit', () => {
  it('encodes 44100 Hz stereo 1000 samples with valid RIFF/WAVE header and exact byte size', async () => {
    const left = new Float32Array(1000);
    const right = new Float32Array(1000);
    for (let i = 0; i < 1000; i++) {
      left[i] = Math.sin((2 * Math.PI * 440 * i) / 44100) * 0.8;
      right[i] = Math.cos((2 * Math.PI * 440 * i) / 44100) * 0.5;
    }

    const blob = encodeWav16Bit([left, right], 44100);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 1000 * 4);

    const buffer = await readBlobBuffer(blob);
    const view = new DataView(buffer);

    expect(readAscii(view, 0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + 1000 * 4);
    expect(readAscii(view, 8, 4)).toBe('WAVE');
    expect(readAscii(view, 12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(28, true)).toBe(44100 * 4);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(readAscii(view, 36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(1000 * 4);
  });

  it('duplicates mono channel 0 to stereo R channel (44 + 500 * 4 bytes, non-zero R channel)', async () => {
    const mono = new Float32Array(500);
    for (let i = 0; i < 500; i++) {
      mono[i] = 0.5;
    }

    const blob = encodeWav16Bit([mono], 48000);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 500 * 4);

    const buffer = await readBlobBuffer(blob);
    const view = new DataView(buffer);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48000);

    let nonZeroRightSamples = 0;
    for (let i = 0; i < 500; i++) {
      const leftSample = view.getInt16(44 + i * 4, true);
      const rightSample = view.getInt16(44 + i * 4 + 2, true);
      expect(rightSample).toBe(leftSample);
      if (rightSample !== 0) {
        nonZeroRightSamples++;
      }
    }
    expect(nonZeroRightSamples).toBe(500);
  });

  it('clamps out-of-range and non-finite float samples cleanly', async () => {
    const left = new Float32Array([2.5, -2.5, Number.NaN, 0]);
    const right = new Float32Array([1.0, -1.0, Number.POSITIVE_INFINITY, -0.5]);

    const blob = encodeWav16Bit([left, right], 44100);
    const view = new DataView(await readBlobBuffer(blob));

    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(32767);
    expect(view.getInt16(48, true)).toBe(-32768);
    expect(view.getInt16(50, true)).toBe(-32768);
    expect(view.getInt16(52, true)).toBe(0);
    expect(view.getInt16(54, true)).toBe(0);
  });
});
