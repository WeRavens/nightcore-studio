import { floatSampleToInt16, resolveStereoChannels } from './wavEncoder';

const FLAC_BLOCK_SIZE = 4096;
const MAX_FIXED_ORDER = 4;
const MAX_PARTITION_ORDER = 4;
const MAX_RICE_PARAM = 14;

export interface FlacWorkerRequest {
  left: Float32Array;
  right: Float32Array | null;
  sampleRate: number;
}

export type FlacWorkerResponse =
  | { type: 'progress'; progress: number }
  | { type: 'done'; buffer: ArrayBuffer }
  | { type: 'error'; message: string };

// Precomputed CRC-8 table (polynomial 0x07, RFC 9639 frame header checksum).
const CRC8_TABLE = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let crc = i;
  for (let b = 0; b < 8; b++) {
    crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
  }
  CRC8_TABLE[i] = crc;
}

// Precomputed CRC-16 table (polynomial 0x8005, RFC 9639 frame footer checksum).
const CRC16_TABLE = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let crc = i << 8;
  for (let b = 0; b < 8; b++) {
    crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff;
  }
  CRC16_TABLE[i] = crc;
}

// Precomputed RFC 1321 MD5 constants and shift schedule.
const MD5_K = new Uint32Array(64);
for (let i = 0; i < 64; i++) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
}
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

class Md5Hasher {
  private a = 0x67452301;
  private b = 0xefcdab89;
  private c = 0x98badcfe;
  private d = 0x10325476;
  private readonly tail = new Uint8Array(64);
  private tailLen = 0;
  private totalBytes = 0;
  private readonly words = new Uint32Array(16);

  update(data: Uint8Array, length = data.length): void {
    this.totalBytes += length;
    let offset = 0;

    if (this.tailLen > 0) {
      const need = 64 - this.tailLen;
      if (length < need) {
        this.tail.set(data.subarray(0, length), this.tailLen);
        this.tailLen += length;
        return;
      }
      this.tail.set(data.subarray(0, need), this.tailLen);
      this.compress(this.tail, 0);
      this.tailLen = 0;
      offset = need;
    }

    while (offset + 64 <= length) {
      this.compress(data, offset);
      offset += 64;
    }

    if (offset < length) {
      this.tail.set(data.subarray(offset, length), 0);
      this.tailLen = length - offset;
    }
  }

  digest(): Uint8Array {
    const bitLenLow = (this.totalBytes * 8) >>> 0;
    const bitLenHigh = Math.floor((this.totalBytes * 8) / 0x100000000) >>> 0;

    const padLen = this.tailLen < 56 ? 56 - this.tailLen : 120 - this.tailLen;
    const pad = new Uint8Array(padLen + 8);
    pad[0] = 0x80;
    const view = new DataView(pad.buffer);
    view.setUint32(padLen, bitLenLow, true);
    view.setUint32(padLen + 4, bitLenHigh, true);

    const savedTotal = this.totalBytes;
    this.update(pad, pad.length);
    this.totalBytes = savedTotal;

    const out = new Uint8Array(16);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, this.a, true);
    outView.setUint32(4, this.b, true);
    outView.setUint32(8, this.c, true);
    outView.setUint32(12, this.d, true);
    return out;
  }

  private compress(block: Uint8Array, offset: number): void {
    const m = this.words;
    for (let i = 0; i < 16; i++) {
      const p = offset + i * 4;
      m[i] =
        block[p] |
        (block[p + 1] << 8) |
        (block[p + 2] << 16) |
        (block[p + 3] << 24);
    }

    let a = this.a;
    let b = this.b;
    let c = this.c;
    let d = this.d;

    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) & 15;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) & 15;
      }

      const temp = d;
      d = c;
      c = b;
      const sum = (a + f + MD5_K[i] + m[g]) | 0;
      const s = MD5_S[i];
      b = (b + ((sum << s) | (sum >>> (32 - s)))) | 0;
      a = temp;
    }

    this.a = (this.a + a) | 0;
    this.b = (this.b + b) | 0;
    this.c = (this.c + c) | 0;
    this.d = (this.d + d) | 0;
  }
}

class BitWriter {
  bytes: Uint8Array;
  byteLen = 0;
  private bitBuffer = 0;
  private bitCount = 0;

  constructor(initialCapacity: number) {
    this.bytes = new Uint8Array(Math.max(64, initialCapacity));
  }

  private ensureCapacity(extra: number): void {
    const required = this.byteLen + extra;
    if (required <= this.bytes.length) {
      return;
    }
    let nextCap = this.bytes.length;
    while (nextCap < required) {
      nextCap *= 2;
    }
    const grown = new Uint8Array(nextCap);
    grown.set(this.bytes.subarray(0, this.byteLen), 0);
    this.bytes = grown;
  }

  writeByte(value: number): void {
    this.ensureCapacity(1);
    this.bytes[this.byteLen++] = value & 0xff;
  }

  writeBytes(data: Uint8Array): void {
    this.ensureCapacity(data.length);
    this.bytes.set(data, this.byteLen);
    this.byteLen += data.length;
  }

  writeBits(value: number, numBits: number): void {
    let remaining = numBits;
    while (remaining > 0) {
      const space = 8 - this.bitCount;
      const take = remaining < space ? remaining : space;
      const shift = remaining - take;
      const bits = (value >>> shift) & ((1 << take) - 1);
      this.bitBuffer = (this.bitBuffer << take) | bits;
      this.bitCount += take;
      remaining -= take;
      if (this.bitCount === 8) {
        this.ensureCapacity(1);
        this.bytes[this.byteLen++] = this.bitBuffer;
        this.bitBuffer = 0;
        this.bitCount = 0;
      }
    }
  }

  writeZeroBits(count: number): void {
    let remaining = count;
    if (remaining <= 0) {
      return;
    }
    if (this.bitCount > 0) {
      const space = 8 - this.bitCount;
      if (remaining < space) {
        this.bitBuffer <<= remaining;
        this.bitCount += remaining;
        return;
      }
      this.ensureCapacity(1);
      this.bytes[this.byteLen++] = this.bitBuffer << space;
      this.bitBuffer = 0;
      this.bitCount = 0;
      remaining -= space;
    }
    const fullZeroBytes = remaining >>> 3;
    if (fullZeroBytes > 0) {
      this.ensureCapacity(fullZeroBytes);
      this.bytes.fill(0, this.byteLen, this.byteLen + fullZeroBytes);
      this.byteLen += fullZeroBytes;
      remaining &= 7;
    }
    if (remaining > 0) {
      this.bitBuffer = 0;
      this.bitCount = remaining;
    }
  }

  alignToByte(): void {
    if (this.bitCount > 0) {
      this.ensureCapacity(1);
      this.bytes[this.byteLen++] = (this.bitBuffer << (8 - this.bitCount)) & 0xff;
      this.bitBuffer = 0;
      this.bitCount = 0;
    }
  }

  toArrayBuffer(): ArrayBuffer {
    const out = new Uint8Array(this.byteLen);
    out.set(this.bytes.subarray(0, this.byteLen), 0);
    return out.buffer;
  }
}

function computeCrc8(data: Uint8Array, start: number, end: number): number {
  let crc = 0;
  for (let i = start; i < end; i++) {
    crc = CRC8_TABLE[crc ^ data[i]];
  }
  return crc;
}

function computeCrc16(data: Uint8Array, start: number, end: number): number {
  let crc = 0;
  for (let i = start; i < end; i++) {
    crc = ((crc << 8) & 0xffff) ^ CRC16_TABLE[((crc >>> 8) ^ data[i]) & 0xff];
  }
  return crc;
}

function writeUtf8Uint(writer: BitWriter, value: number): void {
  if (value < 0x80) {
    writer.writeByte(value);
  } else if (value < 0x800) {
    writer.writeByte(0xc0 | (value >>> 6));
    writer.writeByte(0x80 | (value & 0x3f));
  } else if (value < 0x10000) {
    writer.writeByte(0xe0 | (value >>> 12));
    writer.writeByte(0x80 | ((value >>> 6) & 0x3f));
    writer.writeByte(0x80 | (value & 0x3f));
  } else if (value < 0x200000) {
    writer.writeByte(0xf0 | (value >>> 18));
    writer.writeByte(0x80 | ((value >>> 12) & 0x3f));
    writer.writeByte(0x80 | ((value >>> 6) & 0x3f));
    writer.writeByte(0x80 | (value & 0x3f));
  } else if (value < 0x4000000) {
    writer.writeByte(0xf8 | (value >>> 24));
    writer.writeByte(0x80 | ((value >>> 18) & 0x3f));
    writer.writeByte(0x80 | ((value >>> 12) & 0x3f));
    writer.writeByte(0x80 | ((value >>> 6) & 0x3f));
    writer.writeByte(0x80 | (value & 0x3f));
  } else {
    writer.writeByte(0xfc | (value >>> 30));
    writer.writeByte(0x80 | ((value >>> 24) & 0x3f));
    writer.writeByte(0x80 | ((value >>> 18) & 0x3f));
    writer.writeByte(0x80 | ((value >>> 12) & 0x3f));
    writer.writeByte(0x80 | ((value >>> 6) & 0x3f));
    writer.writeByte(0x80 | (value & 0x3f));
  }
}

function getSampleRateCode(sampleRate: number): number {
  if (sampleRate === 44100) {
    return 0b1001;
  }
  if (sampleRate === 48000) {
    return 0b1010;
  }
  return 0b0000;
}

function computeFoldedResiduals(
  samples: Int16Array,
  frameSamples: number,
  order: number,
  out: Uint32Array,
): void {
  for (let i = order; i < frameSamples; i++) {
    let predicted = 0;
    switch (order) {
      case 0:
        predicted = 0;
        break;
      case 1:
        predicted = samples[i - 1];
        break;
      case 2:
        predicted = 2 * samples[i - 1] - samples[i - 2];
        break;
      case 3:
        predicted = 3 * samples[i - 1] - 3 * samples[i - 2] + samples[i - 3];
        break;
      case 4:
        predicted =
          4 * samples[i - 1] -
          6 * samples[i - 2] +
          4 * samples[i - 3] -
          samples[i - 4];
        break;
    }
    const r = samples[i] - predicted;
    out[i] = r >= 0 ? r * 2 : -r * 2 - 1;
  }
}

function pickBestRiceParam(
  folded: Uint32Array,
  start: number,
  end: number,
): { k: number; bits: number } {
  const count = end - start;
  let sum = 0;
  for (let i = start; i < end; i++) {
    sum += folded[i];
  }
  const est =
    sum === 0 ? 0 : Math.min(MAX_RICE_PARAM, Math.max(0, Math.floor(Math.log2(sum / count))));
  const minK = Math.max(0, est - 2);
  const maxK = Math.min(MAX_RICE_PARAM, est + 1);

  let bestK = minK;
  let bestBits = Number.POSITIVE_INFINITY;
  for (let k = minK; k <= maxK; k++) {
    let bits = 4 + count * (k + 1);
    for (let i = start; i < end; i++) {
      bits += folded[i] >>> k;
    }
    if (bits < bestBits) {
      bestBits = bits;
      bestK = k;
    }
  }
  return { k: bestK, bits: bestBits };
}

interface SubframeScratch {
  foldedPool: Uint32Array[];
  riceParams: Uint8Array;
  bestRiceParams: Uint8Array;
}

function createSubframeScratch(): SubframeScratch {
  const foldedPool: Uint32Array[] = [];
  for (let order = 0; order <= MAX_FIXED_ORDER; order++) {
    foldedPool.push(new Uint32Array(FLAC_BLOCK_SIZE));
  }
  return {
    foldedPool,
    riceParams: new Uint8Array(1 << MAX_PARTITION_ORDER),
    bestRiceParams: new Uint8Array(1 << MAX_PARTITION_ORDER),
  };
}

function encodeSubframe(
  writer: BitWriter,
  samples: Int16Array,
  frameSamples: number,
  scratch: SubframeScratch,
): void {
  const first = samples[0];
  let isConstant = true;
  for (let i = 1; i < frameSamples; i++) {
    if (samples[i] !== first) {
      isConstant = false;
      break;
    }
  }
  if (isConstant) {
    writer.writeBits(0x00, 8); // CONSTANT subframe header
    writer.writeBits(first & 0xffff, 16);
    return;
  }

  const verbatimBits = 8 + frameSamples * 16;
  let bestBits = verbatimBits;
  let bestOrder = -1;
  let bestPartitionOrder = 0;

  for (let order = 0; order <= MAX_FIXED_ORDER; order++) {
    if (frameSamples <= order) {
      break;
    }
    const folded = scratch.foldedPool[order];
    computeFoldedResiduals(samples, frameSamples, order, folded);

    for (let pOrder = 0; pOrder <= MAX_PARTITION_ORDER; pOrder++) {
      const partitions = 1 << pOrder;
      if (frameSamples % partitions !== 0) {
        break;
      }
      const partSamples = frameSamples >> pOrder;
      if (partSamples <= order) {
        break;
      }

      let totalBits = 8 + order * 16 + 2 + 4;
      for (let p = 0; p < partitions; p++) {
        const start = p === 0 ? order : p * partSamples;
        const end = (p + 1) * partSamples;
        const { k, bits } = pickBestRiceParam(folded, start, end);
        scratch.riceParams[p] = k;
        totalBits += bits;
        if (totalBits >= bestBits) {
          break;
        }
      }

      if (totalBits < bestBits) {
        bestBits = totalBits;
        bestOrder = order;
        bestPartitionOrder = pOrder;
        scratch.bestRiceParams.set(scratch.riceParams.subarray(0, partitions), 0);
      }
    }
  }

  if (bestOrder >= 0) {
    // FIXED LPC subframe
    writer.writeBits((0x08 | bestOrder) << 1, 8);
    for (let i = 0; i < bestOrder; i++) {
      writer.writeBits(samples[i] & 0xffff, 16);
    }
    writer.writeBits(0, 2); // 4-bit Rice coding method
    writer.writeBits(bestPartitionOrder, 4);

    const folded = scratch.foldedPool[bestOrder];
    const partitions = 1 << bestPartitionOrder;
    const partSamples = frameSamples >> bestPartitionOrder;
    for (let p = 0; p < partitions; p++) {
      const k = scratch.bestRiceParams[p];
      writer.writeBits(k, 4);
      const mask = (1 << k) - 1;
      const start = p === 0 ? bestOrder : p * partSamples;
      const end = (p + 1) * partSamples;
      for (let i = start; i < end; i++) {
        const value = folded[i];
        writer.writeZeroBits(value >>> k);
        writer.writeBits(1, 1);
        if (k > 0) {
          writer.writeBits(value & mask, k);
        }
      }
    }
    return;
  }

  // VERBATIM fallback guarantees lossless encoding even on uncompressible white noise.
  writer.writeBits(0x02, 8);
  for (let i = 0; i < frameSamples; i++) {
    writer.writeBits(samples[i] & 0xffff, 16);
  }
}

function writeStreamInfo(
  bytes: Uint8Array,
  sampleRate: number,
  totalSamples: number,
  md5: Uint8Array,
): void {
  // 4-byte magic: "fLaC"
  bytes[0] = 0x66;
  bytes[1] = 0x4c;
  bytes[2] = 0x61;
  bytes[3] = 0x43;

  // Metadata block header: last-block=1, type=0 (STREAMINFO), length=34
  bytes[4] = 0x80;
  bytes[5] = 0x00;
  bytes[6] = 0x00;
  bytes[7] = 0x22;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // minBlockSize = 4096, maxBlockSize = 4096
  view.setUint16(8, FLAC_BLOCK_SIZE, false);
  view.setUint16(10, FLAC_BLOCK_SIZE, false);
  // minFrameSize = 0, maxFrameSize = 0 (unknown, valid per RFC 9639)
  bytes[12] = 0;
  bytes[13] = 0;
  bytes[14] = 0;
  bytes[15] = 0;
  bytes[16] = 0;
  bytes[17] = 0;

  // 20-bit sampleRate | 3-bit (channels-1=1) | 5-bit (bps-1=15) | 36-bit totalSamples
  const channelsMinus1 = 1;
  const bpsMinus1 = 15;
  const totalHigh = Math.floor(totalSamples / 0x100000000) & 0x0f;
  const totalLow = totalSamples >>> 0;

  bytes[18] = (sampleRate >>> 12) & 0xff;
  bytes[19] = (sampleRate >>> 4) & 0xff;
  bytes[20] = ((sampleRate & 0x0f) << 4) | (channelsMinus1 << 1) | ((bpsMinus1 >>> 4) & 0x01);
  bytes[21] = ((bpsMinus1 & 0x0f) << 4) | totalHigh;
  view.setUint32(22, totalLow, false);

  // 16-byte MD5 signature of interleaved 16-bit LE PCM samples
  bytes.set(md5, 26);
}

/**
 * Synchronously encode float PCM channels into a pure-TypeScript RFC 9639
 * 16-bit stereo FLAC `ArrayBuffer` (CONSTANT, FIXED order 0..4 with Rice coding,
 * and VERBATIM fallback, plus real RFC 1321 MD5 and CRC-8/CRC-16 frame checksums).
 */
export function encodeFlacToArrayBuffer(
  channels: Float32Array[],
  sampleRate: number,
  onProgress?: (p: number) => void,
): ArrayBuffer {
  const safeSampleRate =
    Number.isFinite(sampleRate) && sampleRate > 0
      ? Math.min(0xfffff, Math.round(sampleRate))
      : 44100;
  const { left, right, numFrames } = resolveStereoChannels(channels);

  onProgress?.(0);

  const md5Hasher = new Md5Hasher();
  if (numFrames === 0) {
    const emptyBytes = new Uint8Array(42);
    writeStreamInfo(emptyBytes, safeSampleRate, 0, md5Hasher.digest());
    onProgress?.(1);
    return emptyBytes.buffer;
  }

  // Reserve 42 bytes for "fLaC" + STREAMINFO block (patched after MD5 finishes).
  const estimatedBytes = 42 + numFrames * 3;
  const writer = new BitWriter(estimatedBytes);
  for (let i = 0; i < 42; i++) {
    writer.writeByte(0);
  }

  const leftBlock = new Int16Array(FLAC_BLOCK_SIZE);
  const rightBlock = new Int16Array(FLAC_BLOCK_SIZE);
  const pcmBytes = new Uint8Array(FLAC_BLOCK_SIZE * 4);
  const scratch = createSubframeScratch();
  const sampleRateCode = getSampleRateCode(safeSampleRate);
  const monoInput = left === right;
  let lastPercent = -1;
  let frameIndex = 0;

  for (let offset = 0; offset < numFrames; offset += FLAC_BLOCK_SIZE) {
    const frameSamples = Math.min(FLAC_BLOCK_SIZE, numFrames - offset);
    for (let i = 0; i < frameSamples; i++) {
      const idx = offset + i;
      const l = floatSampleToInt16(left[idx] ?? 0);
      const r = monoInput ? l : floatSampleToInt16(right[idx] ?? 0);
      leftBlock[i] = l;
      rightBlock[i] = r;

      const p = i * 4;
      pcmBytes[p] = l & 0xff;
      pcmBytes[p + 1] = (l >>> 8) & 0xff;
      pcmBytes[p + 2] = r & 0xff;
      pcmBytes[p + 3] = (r >>> 8) & 0xff;
    }
    md5Hasher.update(pcmBytes, frameSamples * 4);

    // Frame header
    const frameStart = writer.byteLen;
    const isFullBlock = frameSamples === FLAC_BLOCK_SIZE;
    const blockSizeCode = isFullBlock ? 0b1100 : 0b0111;

    writer.writeByte(0xff);
    writer.writeByte(0xf8); // sync 0x3FFE (14) + reserved 0 (1) + fixed blocking 0 (1)
    writer.writeByte((blockSizeCode << 4) | sampleRateCode);
    writer.writeByte(0x18); // channel assignment 0001 (L/R) + sample size 100 (16-bit) + reserved 0
    writeUtf8Uint(writer, frameIndex);
    if (!isFullBlock) {
      const bsMinus1 = frameSamples - 1;
      writer.writeByte((bsMinus1 >>> 8) & 0xff);
      writer.writeByte(bsMinus1 & 0xff);
    }
    const headerCrc = computeCrc8(writer.bytes, frameStart, writer.byteLen);
    writer.writeByte(headerCrc);

    // Subframes (left, then right)
    encodeSubframe(writer, leftBlock, frameSamples, scratch);
    encodeSubframe(writer, rightBlock, frameSamples, scratch);

    // Byte-align and append CRC-16 over entire frame
    writer.alignToByte();
    const frameCrc = computeCrc16(writer.bytes, frameStart, writer.byteLen);
    writer.writeByte((frameCrc >>> 8) & 0xff);
    writer.writeByte(frameCrc & 0xff);

    frameIndex++;

    if (onProgress) {
      const ratio = Math.min(0.99, (offset + frameSamples) / numFrames);
      const percent = Math.floor(ratio * 100);
      if (percent > lastPercent) {
        lastPercent = percent;
        onProgress(ratio);
      }
    }
  }

  writeStreamInfo(writer.bytes, safeSampleRate, numFrames, md5Hasher.digest());
  const result = writer.toArrayBuffer();
  onProgress?.(1);
  return result;
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function encodeFlacSyncBlob(
  channels: Float32Array[],
  sampleRate: number,
  onProgress?: (p: number) => void,
): Blob {
  const buffer = encodeFlacToArrayBuffer(channels, sampleRate, onProgress);
  return new Blob([buffer], { type: 'audio/flac' });
}

/**
 * Encode float PCM audio channels into an `audio/flac` FLAC `Blob`.
 * Offloads encoding to `flacWorker.ts` when Web Workers are available,
 * falling back to synchronous `encodeFlacToArrayBuffer` in test/non-Worker runtimes.
 */
export async function encodeFlacPcm(
  channels: Float32Array[],
  sampleRate: number,
  onProgress?: (p: number) => void,
): Promise<Blob> {
  onProgress?.(0);

  const { left, right, numFrames } = resolveStereoChannels(channels);
  if (numFrames === 0) {
    return encodeFlacSyncBlob([], sampleRate, onProgress);
  }

  if (typeof Worker === 'undefined') {
    return encodeFlacSyncBlob(channels, sampleRate, onProgress);
  }

  return new Promise<Blob>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./flacWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve(encodeFlacSyncBlob(channels, sampleRate, onProgress));
      return;
    }

    let settled = false;
    const cleanup = () => {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<FlacWorkerResponse>) => {
      if (settled) {
        return;
      }
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress?.(clampProgress(msg.progress));
        return;
      }
      if (msg.type === 'done') {
        settled = true;
        cleanup();
        onProgress?.(1);
        resolve(new Blob([msg.buffer], { type: 'audio/flac' }));
        return;
      }
      if (msg.type === 'error') {
        settled = true;
        cleanup();
        reject(new Error(msg.message || 'FLAC worker encoding error.'));
      }
    };

    worker.onerror = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      try {
        resolve(encodeFlacSyncBlob(channels, sampleRate, onProgress));
      } catch (err) {
        reject(err instanceof Error ? err : new Error('FLAC encoding failed.'));
      }
    };

    const leftCopy = new Float32Array(left);
    const rightCopy = left === right ? null : new Float32Array(right);
    const payload: FlacWorkerRequest = {
      left: leftCopy,
      right: rightCopy,
      sampleRate,
    };
    const transferables: Transferable[] = rightCopy
      ? [leftCopy.buffer, rightCopy.buffer]
      : [leftCopy.buffer];

    worker.postMessage(payload, transferables);
  });
}
