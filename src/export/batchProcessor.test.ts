// @vitest-environment jsdom
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as offlineRenderer from '../audio/offlineRenderer';
import { clampPitch, recommendNightcoreSpeed, speedToPitch } from '../audio/math';
import { DEFAULT_EDITOR_PARAMS } from '../audio/presets';
import { useBatchStore } from '../stores/batchStore';
import type { EditorParams } from '../types/studio';
import {
  buildBatchZipBlob,
  deduplicateBatchFileName,
  processBatchQueue,
  type BatchItemResult,
} from './batchProcessor';

function createRhythmicMockBuffer(durationSeconds = 4, sampleRate = 44100, bpm = 120): AudioBuffer {
  const length = Math.round(durationSeconds * sampleRate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const beatSamples = Math.max(1, Math.round((60 / bpm) * sampleRate));

  for (let i = 0; i < length; i++) {
    const posInBeat = i % beatSamples;
    const env = posInBeat < 1800 ? Math.exp(-posInBeat / 350) : 0.01;
    const sample = env * Math.sin((2 * Math.PI * 110 * i) / sampleRate);
    left[i] = sample;
    right[i] = sample;
  }

  return {
    sampleRate,
    length,
    duration: durationSeconds,
    numberOfChannels: 2,
    getChannelData: (ch: number) => (ch === 0 ? left : right),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

function createToneMockBuffer(sampleRate = 44100, length = 1024): AudioBuffer {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.4;
    left[i] = sample;
    right[i] = sample;
  }

  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: 2,
    getChannelData: (ch: number) => (ch === 0 ? left : right),
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob'));
    reader.readAsArrayBuffer(blob);
  });
}

describe('batchProcessor', () => {
  beforeEach(() => {
    useBatchStore.getState().clearItems();
    useBatchStore.getState().setConfig({
      presetId: 'classic-nightcore',
      autoBpm: true,
      format: 'mp3',
      bitrateKbps: 192,
      sampleRate: 44100,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('processes 2 tracks sequentially with autoBpm and wav format, updating items to done and emitting monotonic overallProgress', async () => {
    const events: string[] = [];
    const receivedParams: EditorParams[] = [];
    const progressValues: number[] = [];
    const itemUpdates: Array<{ id: string; status: string }> = [];

    const source1 = createRhythmicMockBuffer(4, 44100, 120);
    const source2 = createRhythmicMockBuffer(4, 44100, 140);
    const rendered = createToneMockBuffer(44100, 1200);

    const renderSpy = vi
      .spyOn(offlineRenderer, 'renderTransformedAudio')
      .mockImplementation(async (_buffer, itemParams) => {
        events.push(`render-start:${receivedParams.length + 1}`);
        receivedParams.push(itemParams);
        await Promise.resolve();
        events.push(`render-end:${receivedParams.length}`);
        return rendered;
      });

    const decodeAudio = vi.fn(async (blob: Blob) => {
      const idx = decodeAudio.mock.calls.length;
      events.push(`decode:${idx}`);
      return blob.size === 1 ? source1 : source2;
    });

    const baseParams: EditorParams = {
      ...DEFAULT_EDITOR_PARAMS,
      linked: false,
      speed: 1.0,
      pitchSemitones: 0,
      bassDb: 3,
      eqBands: [1, 0, 1, 2, 1],
    };

    const results = await processBatchQueue({
      items: [
        { id: 'track-1', file: new Blob([new Uint8Array([1])]), name: 'First Song.mp3' },
        { id: 'track-2', file: new Blob([new Uint8Array([1, 2])]), name: 'Second:Song.flac' },
      ],
      params: baseParams,
      autoBpm: true,
      format: 'wav',
      sampleRate: 44100,
      bitrateKbps: 192,
      decodeAudio,
      onItemUpdate: (item) => {
        itemUpdates.push({ id: item.id, status: item.status });
      },
      onOverallProgress: (progress) => {
        progressValues.push(progress);
      },
    });

    expect(events).toEqual([
      'decode:1',
      'render-start:1',
      'render-end:1',
      'decode:2',
      'render-start:2',
      'render-end:2',
    ]);
    expect(renderSpy).toHaveBeenCalledTimes(2);
    expect(itemUpdates).toEqual([
      { id: 'track-1', status: 'processing' },
      { id: 'track-1', status: 'done' },
      { id: 'track-2', status: 'processing' },
      { id: 'track-2', status: 'done' },
    ]);

    expect(progressValues.length).toBeGreaterThanOrEqual(2);
    expect(progressValues).toContain(0.5);
    expect(progressValues[progressValues.length - 1]).toBe(1);
    for (let i = 1; i < progressValues.length; i++) {
      expect(progressValues[i]).toBeGreaterThanOrEqual(progressValues[i - 1]);
    }

    expect(results).toHaveLength(2);
    for (let i = 0; i < results.length; i++) {
      const res = results[i];
      expect(res.status).toBe('done');
      expect(res.format).toBe('wav');
      expect(res.blob).toBeInstanceOf(Blob);
      expect(res.blob?.type).toBe('audio/wav');
      expect(res.sizeBytes).toBe(44 + 1200 * 4);
      expect(res.detectedBpm).not.toBeNull();
      const expectedSpeed = recommendNightcoreSpeed(res.detectedBpm);
      expect(res.appliedSpeed).toBe(expectedSpeed);
      expect(receivedParams[i].linked).toBe(true);
      expect(receivedParams[i].speed).toBe(expectedSpeed);
      expect(receivedParams[i].pitchSemitones).toBe(clampPitch(speedToPitch(expectedSpeed)));
      expect(receivedParams[i].bassDb).toBe(3);
    }
    expect(results[0].outputFileName).toBe('First Song [Nightcore].wav');
    expect(results[1].outputFileName).toBe('Second_Song [Nightcore].wav');
    expect(baseParams.linked).toBe(false);
  });

  it('isolates decode errors so item 1 fails with error status and item 2 still completes', async () => {
    const rendered = createToneMockBuffer(44100, 600);
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);

    const updates: BatchItemResult[] = [];
    const decodeAudio = vi
      .fn()
      .mockRejectedValueOnce(new Error('Corrupt audio header'))
      .mockResolvedValueOnce(createToneMockBuffer(44100, 800));

    const results = await processBatchQueue({
      items: [
        { id: 'bad', file: new Blob(['bad']), name: 'Broken.mp3' },
        { id: 'good', file: new Blob(['good']), name: 'Valid.wav' },
      ],
      params: { ...DEFAULT_EDITOR_PARAMS, speed: 1.25 },
      autoBpm: false,
      format: 'wav',
      sampleRate: 44100,
      bitrateKbps: 192,
      decodeAudio,
      onItemUpdate: (item) => updates.push(item),
    });

    expect(results).toHaveLength(2);
    expect(results[0].status).toBe('error');
    expect(results[0].errorMessage).toContain('Corrupt audio header');
    expect(results[0].blob).toBeNull();
    expect(results[0].sizeBytes).toBe(0);

    expect(results[1].status).toBe('done');
    expect(results[1].outputFileName).toBe('Valid [Nightcore].wav');
    expect(results[1].appliedSpeed).toBe(1.25);
    expect(results[1].detectedBpm).toBeNull();
    expect(results[1].blob).toBeInstanceOf(Blob);
    expect(results[1].sizeBytes).toBe(44 + 600 * 4);

    expect(updates.map((u) => `${u.id}:${u.status}`)).toEqual([
      'bad:processing',
      'bad:error',
      'good:processing',
      'good:done',
    ]);
  });

  it('stops before item 2 when AbortSignal aborts and marks remaining items cancelled', async () => {
    const controller = new AbortController();
    const rendered = createToneMockBuffer(44100, 500);
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);

    const decodeAudio = vi.fn().mockResolvedValue(createToneMockBuffer(44100, 500));
    const updates: Array<{ id: string; status: string }> = [];

    const results = await processBatchQueue({
      items: [
        { id: '1', file: new Blob(['a']), name: 'One.mp3' },
        { id: '2', file: new Blob(['b']), name: 'Two.mp3' },
        { id: '3', file: new Blob(['c']), name: 'Three.mp3' },
      ],
      params: { ...DEFAULT_EDITOR_PARAMS, speed: 1.25 },
      autoBpm: false,
      format: 'wav',
      sampleRate: 44100,
      bitrateKbps: 192,
      signal: controller.signal,
      decodeAudio,
      onItemUpdate: (item) => {
        updates.push({ id: item.id, status: item.status });
        if (item.id === '1' && item.status === 'done') {
          controller.abort();
        }
      },
    });

    expect(decodeAudio).toHaveBeenCalledTimes(1);
    expect(results.map((r) => `${r.id}:${r.status}`)).toEqual([
      '1:done',
      '2:cancelled',
      '3:cancelled',
    ]);
    expect(updates).toEqual([
      { id: '1', status: 'processing' },
      { id: '1', status: 'done' },
      { id: '2', status: 'cancelled' },
      { id: '3', status: 'cancelled' },
    ]);
  });

  it('aborts mid-item after decodeAudio and marks the active and remaining items cancelled without rendering', async () => {
    const controller = new AbortController();
    const renderSpy = vi
      .spyOn(offlineRenderer, 'renderTransformedAudio')
      .mockResolvedValue(createToneMockBuffer(44100, 500));

    const decodeAudio = vi.fn(async () => {
      controller.abort();
      return createToneMockBuffer(44100, 500);
    });
    const updates: Array<{ id: string; status: string }> = [];

    const results = await processBatchQueue({
      items: [
        { id: '1', file: new Blob(['a']), name: 'Active.mp3' },
        { id: '2', file: new Blob(['b']), name: 'Queued.mp3' },
      ],
      params: { ...DEFAULT_EDITOR_PARAMS, speed: 1.25 },
      autoBpm: false,
      format: 'wav',
      sampleRate: 44100,
      bitrateKbps: 192,
      signal: controller.signal,
      decodeAudio,
      onItemUpdate: (item) => updates.push({ id: item.id, status: item.status }),
    });

    expect(decodeAudio).toHaveBeenCalledTimes(1);
    expect(renderSpy).not.toHaveBeenCalled();
    expect(results.map((r) => `${r.id}:${r.status}`)).toEqual([
      '1:cancelled',
      '2:cancelled',
    ]);
    expect(results.every((r) => r.blob === null)).toBe(true);
    expect(updates).toEqual([
      { id: '1', status: 'processing' },
      { id: '1', status: 'cancelled' },
      { id: '2', status: 'cancelled' },
    ]);
  });

  it('encodes tracks as lossless audio/flac when format is flac', async () => {
    vi.stubGlobal('Worker', undefined);
    const rendered = createToneMockBuffer(44100, 1024);
    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);

    const results = await processBatchQueue({
      items: [{ id: 'flac-1', file: new Blob(['src']), name: 'Lossless Track.wav' }],
      params: { ...DEFAULT_EDITOR_PARAMS, speed: 1.2 },
      autoBpm: false,
      format: 'flac',
      sampleRate: 44100,
      bitrateKbps: 192,
      decodeAudio: vi.fn().mockResolvedValue(rendered),
    });

    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('done');
    expect(results[0].format).toBe('flac');
    expect(results[0].outputFileName).toBe('Lossless Track [Nightcore].flac');
    expect(results[0].blob).toBeInstanceOf(Blob);
    expect(results[0].blob?.type).toBe('audio/flac');

    const bytes = await readBlobBytes(results[0].blob!);
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x66, 0x4c, 0x61, 0x43]);
    vi.unstubAllGlobals();
  });

  it('deduplicates identical filenames case-insensitively and round-trips through fflate unzipSync', async () => {
    const used = new Set<string>();
    expect(deduplicateBatchFileName('song [Nightcore].mp3', used)).toBe('song [Nightcore].mp3');
    expect(deduplicateBatchFileName('song [Nightcore].mp3', used)).toBe('song [Nightcore] (2).mp3');
    expect(deduplicateBatchFileName('SONG [Nightcore].mp3', used)).toBe('SONG [Nightcore] (3).mp3');

    const payloadA = new TextEncoder().encode('track-a-bytes');
    const payloadB = new TextEncoder().encode('track-b-bytes');
    const payloadC = new TextEncoder().encode('track-c-bytes');

    const zipBlob = await buildBatchZipBlob([
      {
        outputFileName: 'song [Nightcore].mp3',
        blob: new Blob([payloadA], { type: 'audio/mpeg' }),
        status: 'done',
      },
      {
        outputFileName: 'song [Nightcore].mp3',
        blob: new Blob([payloadB], { type: 'audio/mpeg' }),
        status: 'done',
      },
      {
        outputFileName: 'SONG [Nightcore].mp3',
        blob: new Blob([payloadC], { type: 'audio/mpeg' }),
        status: 'done',
      },
      {
        outputFileName: 'failed [Nightcore].mp3',
        blob: new Blob(['ignored'], { type: 'audio/mpeg' }),
        status: 'error',
      },
      {
        outputFileName: 'null-blob [Nightcore].mp3',
        blob: null,
        status: 'done',
      },
    ]);

    expect(zipBlob.type).toBe('application/zip');
    const unzipped = unzipSync(await readBlobBytes(zipBlob));
    expect(Object.keys(unzipped).sort()).toEqual([
      'SONG [Nightcore] (3).mp3',
      'song [Nightcore] (2).mp3',
      'song [Nightcore].mp3',
    ]);
    expect(new TextDecoder().decode(unzipped['song [Nightcore].mp3'])).toBe('track-a-bytes');
    expect(new TextDecoder().decode(unzipped['song [Nightcore] (2).mp3'])).toBe('track-b-bytes');
    expect(new TextDecoder().decode(unzipped['SONG [Nightcore] (3).mp3'])).toBe('track-c-bytes');
  });

  it('supports useBatchStore addFiles, removeItem, clearItems, and setConfig', () => {
    const fileA = new File([new Uint8Array([1, 2])], 'Alpha.mp3', { type: 'audio/mpeg' });
    const fileB = new File([new Uint8Array([3, 4])], 'Beta.wav', { type: 'audio/wav' });

    useBatchStore.getState().addFiles([fileA, fileB]);
    let state = useBatchStore.getState();
    expect(state.items).toHaveLength(2);
    expect(state.items[0].sourceName).toBe('Alpha.mp3');
    expect(state.items[0].outputFileName).toBe('Alpha [Nightcore].mp3');
    expect(state.items[0].status).toBe('pending');
    expect(state.items[0].format).toBe('mp3');
    expect(state.items[1].sourceName).toBe('Beta.wav');
    expect(state.items[1].outputFileName).toBe('Beta [Nightcore].mp3');

    useBatchStore.getState().setConfig({
      presetId: 'anime-nightcore',
      autoBpm: false,
      format: 'flac',
      bitrateKbps: 320,
      sampleRate: 48000,
    });
    state = useBatchStore.getState();
    expect(state.presetId).toBe('anime-nightcore');
    expect(state.autoBpm).toBe(false);
    expect(state.format).toBe('flac');
    expect(state.bitrateKbps).toBe(320);
    expect(state.sampleRate).toBe(48000);
    expect(state.items[0].format).toBe('flac');
    expect(state.items[0].outputFileName).toBe('Alpha [Nightcore].flac');

    const firstId = state.items[0].id;
    useBatchStore.getState().removeItem(firstId);
    expect(useBatchStore.getState().items).toHaveLength(1);
    expect(useBatchStore.getState().items[0].sourceName).toBe('Beta.wav');

    useBatchStore.getState().clearItems();
    expect(useBatchStore.getState().items).toHaveLength(0);
    expect(useBatchStore.getState().overallProgress).toBe(0);
  });

  it('emits smooth monotonic intermediate overallProgress during MP3 encoding', async () => {
    const progressValues: number[] = [];
    const source = createToneMockBuffer(44100, 16384);
    const rendered = createToneMockBuffer(44100, 16384);

    vi.spyOn(offlineRenderer, 'renderTransformedAudio').mockResolvedValue(rendered);

    await processBatchQueue({
      items: [{ id: 'mp3-prog-1', file: new Blob([new Uint8Array([1])]), name: 'Prog.wav' }],
      params: { ...DEFAULT_EDITOR_PARAMS },
      autoBpm: false,
      format: 'mp3',
      sampleRate: 44100,
      bitrateKbps: 192,
      decodeAudio: async () => source,
      onOverallProgress: (p) => progressValues.push(p),
    });

    expect(progressValues.length).toBeGreaterThanOrEqual(4);
    expect(progressValues[progressValues.length - 1]).toBe(1);
    for (let i = 1; i < progressValues.length; i++) {
      expect(progressValues[i]).toBeGreaterThanOrEqual(progressValues[i - 1]);
    }
    expect(progressValues.some((p) => p > 0 && p < 1)).toBe(true);
  });
});
