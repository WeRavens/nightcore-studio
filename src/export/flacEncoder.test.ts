import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { floatSampleToInt16, encodeWav16Bit } from './wavEncoder';
import { encodeFlacPcm, encodeFlacToArrayBuffer } from './flacEncoder';

function crc8(bytes: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

function crc16(bytes: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

class BitReader {
  private byteOffset: number;
  private bitOffset = 0;

  constructor(private readonly data: Uint8Array, startByte: number) {
    this.byteOffset = startByte;
  }

  get currentByte(): number {
    return this.byteOffset;
  }

  readBit(): number {
    const bit = (this.data[this.byteOffset] >>> (7 - this.bitOffset)) & 1;
    this.bitOffset++;
    if (this.bitOffset === 8) {
      this.bitOffset = 0;
      this.byteOffset++;
    }
    return bit;
  }

  readBits(count: number): number {
    let val = 0;
    for (let i = 0; i < count; i++) {
      val = (val << 1) | this.readBit();
    }
    return val >>> 0;
  }

  readSignedBits(count: number): number {
    const raw = this.readBits(count);
    const signBit = 1 << (count - 1);
    return (raw & signBit) !== 0 ? raw - (1 << count) : raw;
  }

  readUnaryZeros(): number {
    let count = 0;
    while (this.readBit() === 0) {
      count++;
    }
    return count;
  }

  alignToByte(): void {
    if (this.bitOffset !== 0) {
      this.bitOffset = 0;
      this.byteOffset++;
    }
  }
}

function readUtf8Uint(data: Uint8Array, start: number): { value: number; length: number } {
  const first = data[start];
  if ((first & 0x80) === 0) {
    return { value: first, length: 1 };
  }
  let extra = 0;
  let mask = 0x40;
  while ((first & mask) !== 0) {
    extra++;
    mask >>>= 1;
  }
  let value = first & (mask - 1);
  for (let i = 1; i <= extra; i++) {
    const b = data[start + i];
    expect(b & 0xc0).toBe(0x80);
    value = value * 64 + (b & 0x3f);
  }
  return { value, length: extra + 1 };
}

function parseAndVerifyFlac(data: Uint8Array): {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  totalSamples: number;
  md5: Uint8Array;
  left: Int16Array;
  right: Int16Array;
  frameCount: number;
} {
  // Magic: fLaC
  expect(Array.from(data.subarray(0, 4))).toEqual([0x66, 0x4c, 0x61, 0x43]);
  // STREAMINFO block header: last=1, type=0, length=34
  expect(Array.from(data.subarray(4, 8))).toEqual([0x80, 0x00, 0x00, 0x22]);

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const minBlockSize = view.getUint16(8, false);
  const maxBlockSize = view.getUint16(10, false);
  const minFrameSize = (data[12] << 16) | (data[13] << 8) | data[14];
  const maxFrameSize = (data[15] << 16) | (data[16] << 8) | data[17];
  expect(minBlockSize).toBe(4096);
  expect(maxBlockSize).toBe(4096);
  expect(minFrameSize).toBe(0);
  expect(maxFrameSize).toBe(0);

  const sampleRate = (data[18] << 12) | (data[19] << 4) | (data[20] >>> 4);
  const channels = ((data[20] >>> 1) & 0x07) + 1;
  const bitsPerSample = (((data[20] & 0x01) << 4) | (data[21] >>> 4)) + 1;
  const totalSamplesHigh = data[21] & 0x0f;
  const totalSamplesLow = view.getUint32(22, false);
  const totalSamples = totalSamplesHigh * 0x100000000 + totalSamplesLow;
  const md5 = data.subarray(26, 42);

  const left = new Int16Array(totalSamples);
  const right = new Int16Array(totalSamples);

  let offset = 42;
  let sampleCursor = 0;
  let frameIndex = 0;

  while (offset < data.length) {
    const frameStart = offset;
    const syncWord = (data[offset] << 8) | data[offset + 1];
    expect(syncWord >>> 2).toBe(0x3ffe);
    expect(syncWord & 0x03).toBe(0);

    const blockSizeCode = data[offset + 2] >>> 4;
    const sampleRateCode = data[offset + 2] & 0x0f;
    const channelAssignment = data[offset + 3] >>> 4;
    const sampleSizeCode = (data[offset + 3] >>> 1) & 0x07;
    const headerReserved = data[offset + 3] & 0x01;

    expect(channelAssignment).toBe(0b0001);
    expect(sampleSizeCode).toBe(0b100);
    expect(headerReserved).toBe(0);
    if (sampleRate === 44100) {
      expect(sampleRateCode).toBe(0b1001);
    } else if (sampleRate === 48000) {
      expect(sampleRateCode).toBe(0b1010);
    } else {
      expect(sampleRateCode).toBe(0b0000);
    }

    let cursor = offset + 4;
    const decodedFrameNum = readUtf8Uint(data, cursor);
    expect(decodedFrameNum.value).toBe(frameIndex);
    cursor += decodedFrameNum.length;

    let blockSize: number;
    if (blockSizeCode === 0b1100) {
      blockSize = 4096;
    } else if (blockSizeCode === 0b0111) {
      blockSize = view.getUint16(cursor, false) + 1;
      cursor += 2;
    } else {
      throw new Error(`Unexpected blockSizeCode: ${blockSizeCode}`);
    }

    const expectedCrc8 = crc8(data.subarray(frameStart, cursor));
    expect(data[cursor]).toBe(expectedCrc8);
    cursor++;

    const reader = new BitReader(data, cursor);
    for (let ch = 0; ch < 2; ch++) {
      const target = ch === 0 ? left : right;
      const subframeHeader = reader.readBits(8);
      expect(subframeHeader & 0x81).toBe(0); // padding=0, wasted-bits=0
      const subframeType = (subframeHeader >>> 1) & 0x3f;

      if (subframeType === 0) {
        // CONSTANT
        const value = reader.readSignedBits(16);
        for (let i = 0; i < blockSize; i++) {
          target[sampleCursor + i] = value;
        }
      } else if (subframeType === 1) {
        // VERBATIM
        for (let i = 0; i < blockSize; i++) {
          target[sampleCursor + i] = reader.readSignedBits(16);
        }
      } else if (subframeType >= 8 && subframeType <= 12) {
        // FIXED order 0..4
        const order = subframeType - 8;
        const buf = new Int32Array(blockSize);
        for (let i = 0; i < order; i++) {
          buf[i] = reader.readSignedBits(16);
        }
        const codingMethod = reader.readBits(2);
        expect(codingMethod).toBe(0); // 4-bit Rice parameter
        const partitionOrder = reader.readBits(4);
        const partitions = 1 << partitionOrder;
        const partitionSamples = blockSize >> partitionOrder;
        let idx = order;
        for (let p = 0; p < partitions; p++) {
          const riceParam = reader.readBits(4);
          expect(riceParam).toBeLessThanOrEqual(14);
          const count = p === 0 ? partitionSamples - order : partitionSamples;
          for (let j = 0; j < count; j++) {
            const quotient = reader.readUnaryZeros();
            const remainder = riceParam > 0 ? reader.readBits(riceParam) : 0;
            const folded = quotient * (1 << riceParam) + remainder;
            const residual = (folded & 1) === 0 ? folded >>> 1 : -((folded + 1) >>> 1);
            let predicted = 0;
            switch (order) {
              case 0:
                predicted = 0;
                break;
              case 1:
                predicted = buf[idx - 1];
                break;
              case 2:
                predicted = 2 * buf[idx - 1] - buf[idx - 2];
                break;
              case 3:
                predicted = 3 * buf[idx - 1] - 3 * buf[idx - 2] + buf[idx - 3];
                break;
              case 4:
                predicted =
                  4 * buf[idx - 1] -
                  6 * buf[idx - 2] +
                  4 * buf[idx - 3] -
                  buf[idx - 4];
                break;
            }
            buf[idx] = predicted + residual;
            idx++;
          }
        }
        expect(idx).toBe(blockSize);
        for (let i = 0; i < blockSize; i++) {
          target[sampleCursor + i] = buf[i];
        }
      } else {
        throw new Error(`Unexpected subframe type: ${subframeType}`);
      }
    }

    reader.alignToByte();
    const frameBodyEnd = reader.currentByte;
    const expectedCrc16 = crc16(data.subarray(frameStart, frameBodyEnd));
    const actualCrc16 = view.getUint16(frameBodyEnd, false);
    expect(actualCrc16).toBe(expectedCrc16);

    offset = frameBodyEnd + 2;
    sampleCursor += blockSize;
    frameIndex++;
  }

  expect(sampleCursor).toBe(totalSamples);
  return { sampleRate, channels, bitsPerSample, totalSamples, md5, left, right, frameCount: frameIndex };
}

function computePcmMd5(left: Int16Array, right: Int16Array): Uint8Array {
  const raw = new Uint8Array(left.length * 4);
  const view = new DataView(raw.buffer);
  for (let i = 0; i < left.length; i++) {
    view.setInt16(i * 4, left[i], true);
    view.setInt16(i * 4 + 2, right[i], true);
  }
  return new Uint8Array(createHash('md5').update(raw).digest());
}

describe('flacEncoder', () => {
  it('writes valid RFC 9639 STREAMINFO, MD5, frame CRC-8/CRC-16, and lossless round-trip on 440 Hz stereo sine wave', () => {
    const sampleRate = 44100;
    const numFrames = sampleRate; // 1 second
    const left = new Float32Array(numFrames);
    const right = new Float32Array(numFrames);
    const expectedLeft = new Int16Array(numFrames);
    const expectedRight = new Int16Array(numFrames);

    for (let i = 0; i < numFrames; i++) {
      left[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.6;
      right[i] = Math.cos((2 * Math.PI * 440 * i) / sampleRate) * 0.6;
      expectedLeft[i] = floatSampleToInt16(left[i]);
      expectedRight[i] = floatSampleToInt16(right[i]);
    }

    const progressUpdates: number[] = [];
    const encoded = encodeFlacToArrayBuffer([left, right], sampleRate, (p) => {
      progressUpdates.push(p);
    });
    const bytes = new Uint8Array(encoded);
    const wavBlob = encodeWav16Bit([left, right], sampleRate);

    // Strictly smaller than equivalent 16-bit WAV (< 85%)
    expect(bytes.byteLength).toBeLessThan(wavBlob.size * 0.85);
    expect(progressUpdates[progressUpdates.length - 1]).toBe(1);

    const parsed = parseAndVerifyFlac(bytes);
    expect(parsed.sampleRate).toBe(44100);
    expect(parsed.channels).toBe(2);
    expect(parsed.bitsPerSample).toBe(16);
    expect(parsed.totalSamples).toBe(numFrames);
    expect(parsed.frameCount).toBe(Math.ceil(numFrames / 4096));

    const expectedMd5 = computePcmMd5(expectedLeft, expectedRight);
    expect(Array.from(parsed.md5)).toEqual(Array.from(expectedMd5));
    expect(parsed.md5.some((b) => b !== 0)).toBe(true);

    expect(parsed.left).toEqual(expectedLeft);
    expect(parsed.right).toEqual(expectedRight);
  });

  it('duplicates mono channel cleanly to stereo L/R without throwing', () => {
    const sampleRate = 48000;
    const mono = new Float32Array(5000);
    const expected = new Int16Array(5000);
    for (let i = 0; i < mono.length; i++) {
      mono[i] = Math.sin((2 * Math.PI * 880 * i) / sampleRate) * 0.4;
      expected[i] = floatSampleToInt16(mono[i]);
    }

    const encoded = encodeFlacToArrayBuffer([mono], sampleRate);
    const parsed = parseAndVerifyFlac(new Uint8Array(encoded));

    expect(parsed.sampleRate).toBe(48000);
    expect(parsed.channels).toBe(2);
    expect(parsed.totalSamples).toBe(5000);
    expect(parsed.left).toEqual(expected);
    expect(parsed.right).toEqual(expected);
    expect(Array.from(parsed.md5)).toEqual(Array.from(computePcmMd5(expected, expected)));
  });

  it('handles silence (CONSTANT), white noise (VERBATIM fallback), NaN/Infinity clamping, non-standard sample rate, and empty input', async () => {
    // Silence + NaN/Infinity clamping
    const messy = new Float32Array(4096);
    messy[10] = Number.NaN;
    messy[20] = Number.POSITIVE_INFINITY;
    messy[30] = Number.NEGATIVE_INFINITY;
    const silentEncoded = encodeFlacToArrayBuffer([messy, messy], 44100);
    const silentParsed = parseAndVerifyFlac(new Uint8Array(silentEncoded));
    expect(silentParsed.totalSamples).toBe(4096);
    expect(silentParsed.left.every((s) => s === 0)).toBe(true);
    expect(silentParsed.right.every((s) => s === 0)).toBe(true);
    // Single silent 4096-sample frame with CONSTANT subframes must be tiny (< 100 bytes)
    expect(silentEncoded.byteLength).toBeLessThan(100);

    // Deterministic pseudo-random white noise -> VERBATIM fallback keeps lossless & valid
    let seed = 0x12345678;
    const noiseL = new Float32Array(4101);
    const noiseR = new Float32Array(4101);
    const expL = new Int16Array(4101);
    const expR = new Int16Array(4101);
    for (let i = 0; i < noiseL.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      noiseL[i] = (seed / 0xffffffff) * 2 - 1;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      noiseR[i] = (seed / 0xffffffff) * 2 - 1;
      expL[i] = floatSampleToInt16(noiseL[i]);
      expR[i] = floatSampleToInt16(noiseR[i]);
    }
    const noiseEncoded = encodeFlacToArrayBuffer([noiseL, noiseR], 22050);
    const noiseParsed = parseAndVerifyFlac(new Uint8Array(noiseEncoded));
    expect(noiseParsed.sampleRate).toBe(22050);
    expect(noiseParsed.left).toEqual(expL);
    expect(noiseParsed.right).toEqual(expR);
    expect(Array.from(noiseParsed.md5)).toEqual(Array.from(computePcmMd5(expL, expR)));

    // Empty input -> valid 42-byte header with empty MD5
    const emptyEncoded = encodeFlacToArrayBuffer([], 44100);
    const emptyParsed = parseAndVerifyFlac(new Uint8Array(emptyEncoded));
    expect(emptyParsed.totalSamples).toBe(0);
    expect(emptyParsed.frameCount).toBe(0);
    expect(Array.from(emptyParsed.md5)).toEqual(
      Array.from(computePcmMd5(new Int16Array(0), new Int16Array(0))),
    );

    // Async Blob helper (non-Worker fallback in Vitest)
    const blobProgress: number[] = [];
    const blob = await encodeFlacPcm([noiseL, noiseR], 44100, (p) => blobProgress.push(p));
    expect(blob.type).toBe('audio/flac');
    expect(blob.size).toBeGreaterThan(42);
    expect(blobProgress[blobProgress.length - 1]).toBe(1);
  });

  it('compresses a quiet fading non-constant stereo signal smaller than WAV/VERBATIM with exact round-trip', () => {
    const sampleRate = 44100;
    const numFrames = 8192; // two full 4096-sample frames
    const left = new Float32Array(numFrames);
    const right = new Float32Array(numFrames);
    const expectedLeft = new Int16Array(numFrames);
    const expectedRight = new Int16Array(numFrames);

    for (let i = 0; i < numFrames; i++) {
      const t = i / (numFrames - 1);
      left[i] = 0.0002 * t;
      right[i] = 0.0002 * (1 - t);
      expectedLeft[i] = floatSampleToInt16(left[i]);
      expectedRight[i] = floatSampleToInt16(right[i]);
    }

    // Confirm both channels are non-constant (avoiding CONSTANT subframe shortcut)
    expect(new Set(expectedLeft).size).toBeGreaterThan(1);
    expect(new Set(expectedRight).size).toBeGreaterThan(1);

    const encoded = encodeFlacToArrayBuffer([left, right], sampleRate);
    const bytes = new Uint8Array(encoded);
    const wavBlob = encodeWav16Bit([left, right], sampleRate);
    const verbatimApproxBytes = 42 + 2 * (7 + 2 * (1 + 4096 * 2) + 2);

    expect(bytes.byteLength).toBeLessThan(verbatimApproxBytes);
    expect(bytes.byteLength).toBeLessThan(wavBlob.size * 0.5);

    const parsed = parseAndVerifyFlac(bytes);
    expect(parsed.totalSamples).toBe(numFrames);
    expect(parsed.left).toEqual(expectedLeft);
    expect(parsed.right).toEqual(expectedRight);
    expect(Array.from(parsed.md5)).toEqual(Array.from(computePcmMd5(expectedLeft, expectedRight)));
  });
});
