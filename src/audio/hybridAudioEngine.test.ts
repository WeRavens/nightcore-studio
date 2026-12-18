import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DEFAULT_EQ_FREQUENCIES, type EditorParams } from '../types/studio';
import { DEFAULT_EDITOR_PARAMS } from './presets';
import { createEffectChain, applyParamsToChain } from './audioChain';
import { HybridAudioEngine, getAudioEngine } from './hybridAudioEngine';
import { computeOfflineRenderLength, renderTransformedAudio } from './offlineRenderer';
import * as soundtouchOfflineModule from './soundtouchOffline';

interface ScheduledRamp {
  type: 'set' | 'linear';
  value: number;
  time: number;
}

class MockAudioParam {
  private _value: number;
  readonly getTime: () => number;
  readonly history: ScheduledRamp[] = [];

  setValueAtTime = vi.fn((value: number, startTime: number) => {
    this.history.push({ type: 'set', value, time: startTime });
    if (startTime <= this.getTime()) {
      this._value = value;
    }
    return this;
  });

  linearRampToValueAtTime = vi.fn((value: number, endTime: number) => {
    this.history.push({ type: 'linear', value, time: endTime });
    return this;
  });

  setTargetAtTime = vi.fn((target: number, startTime: number) => {
    this.history.push({ type: 'set', value: target, time: startTime });
    return this;
  });

  cancelScheduledValues = vi.fn((cancelTime: number) => {
    for (let i = this.history.length - 1; i >= 0; i--) {
      if (this.history[i].time >= cancelTime) {
        this.history.splice(i, 1);
      }
    }
    return this;
  });

  cancelAndHoldAtTime?: (cancelTime: number) => AudioParam;

  constructor(initialValue: number, getTime: () => number) {
    this._value = initialValue;
    this.getTime = getTime;
  }

  get value(): number {
    const now = this.getTime();
    let current = this._value;
    let prevTime = 0;
    for (const ev of this.history) {
      if (ev.type === 'set') {
        if (now >= ev.time) {
          current = ev.value;
          prevTime = ev.time;
        }
      } else {
        if (now >= ev.time) {
          current = ev.value;
          prevTime = ev.time;
        } else if (now > prevTime && ev.time > prevTime) {
          const ratio = (now - prevTime) / (ev.time - prevTime);
          return current + (ev.value - current) * ratio;
        } else {
          break;
        }
      }
    }
    return current;
  }

  set value(v: number) {
    this._value = v;
  }
}

class MockAudioNode {
  readonly connections: unknown[] = [];
  connect = vi.fn((dest: unknown) => {
    this.connections.push(dest);
    return dest;
  });
  disconnect = vi.fn(() => {
    this.connections.length = 0;
  });
}

class MockGainNode extends MockAudioNode {
  readonly gain: MockAudioParam;
  constructor(getTime: () => number) {
    super();
    this.gain = new MockAudioParam(1, getTime);
  }
}

class MockBiquadFilterNode extends MockAudioNode {
  type: BiquadFilterType = 'peaking';
  readonly frequency: MockAudioParam;
  readonly gain: MockAudioParam;
  readonly Q: MockAudioParam;
  constructor(getTime: () => number) {
    super();
    this.frequency = new MockAudioParam(350, getTime);
    this.gain = new MockAudioParam(0, getTime);
    this.Q = new MockAudioParam(1, getTime);
  }
}

class MockConvolverNode extends MockAudioNode {
  buffer: AudioBuffer | null = null;
  normalize = true;
}

class MockDynamicsCompressorNode extends MockAudioNode {
  readonly threshold: MockAudioParam;
  readonly knee: MockAudioParam;
  readonly ratio: MockAudioParam;
  readonly attack: MockAudioParam;
  readonly release: MockAudioParam;
  constructor(getTime: () => number) {
    super();
    this.threshold = new MockAudioParam(-24, getTime);
    this.knee = new MockAudioParam(30, getTime);
    this.ratio = new MockAudioParam(12, getTime);
    this.attack = new MockAudioParam(0.003, getTime);
    this.release = new MockAudioParam(0.25, getTime);
  }
}

class MockAnalyserNode extends MockAudioNode {
  fftSize = 2048;
  smoothingTimeConstant = 0.8;
  get frequencyBinCount(): number {
    return this.fftSize / 2;
  }
  getByteFrequencyData = vi.fn((arr: Uint8Array) => {
    arr.fill(42);
  });
  getByteTimeDomainData = vi.fn((arr: Uint8Array) => {
    arr.fill(128);
  });
}

class MockBufferSourceNode extends MockAudioNode {
  buffer: AudioBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate: MockAudioParam;
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn((_when?: number) => {
    // Allow tests to inspect stop calls without throwing.
  });
  constructor(getTime: () => number) {
    super();
    this.playbackRate = new MockAudioParam(1, getTime);
  }
}

function createMockAudioBuffer(durationSec: number, sampleRate = 44100, channels = 2): AudioBuffer {
  const length = Math.max(1, Math.round(durationSec * sampleRate));
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    duration: length / sampleRate,
    length,
    numberOfChannels: channels,
    sampleRate,
    getChannelData: (ch: number) => data[ch] ?? data[0],
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  } as unknown as AudioBuffer;
}

class MockAudioContext {
  currentTime = 0;
  sampleRate = 44100;
  state: AudioContextState = 'running';
  readonly destination = new MockAudioNode();
  readonly createdGains: MockGainNode[] = [];
  readonly createdSources: MockBufferSourceNode[] = [];
  readonly createdFilters: MockBiquadFilterNode[] = [];
  readonly createdConvolvers: MockConvolverNode[] = [];
  readonly createdCompressors: MockDynamicsCompressorNode[] = [];
  readonly createdAnalysers: MockAnalyserNode[] = [];

  readonly audioWorklet = {
    addModule: vi.fn(async (_url: string) => undefined),
  };

  resume = vi.fn(async () => {
    this.state = 'running';
  });

  close = vi.fn(async () => {
    this.state = 'closed';
  });

  createGain = vi.fn(() => {
    const node = new MockGainNode(() => this.currentTime);
    this.createdGains.push(node);
    return node as unknown as GainNode;
  });

  createBiquadFilter = vi.fn(() => {
    const node = new MockBiquadFilterNode(() => this.currentTime);
    this.createdFilters.push(node);
    return node as unknown as BiquadFilterNode;
  });

  createConvolver = vi.fn(() => {
    const node = new MockConvolverNode();
    this.createdConvolvers.push(node);
    return node as unknown as ConvolverNode;
  });

  createDynamicsCompressor = vi.fn(() => {
    const node = new MockDynamicsCompressorNode(() => this.currentTime);
    this.createdCompressors.push(node);
    return node as unknown as DynamicsCompressorNode;
  });

  createAnalyser = vi.fn(() => {
    const node = new MockAnalyserNode();
    this.createdAnalysers.push(node);
    return node as unknown as AnalyserNode;
  });

  createBufferSource = vi.fn(() => {
    const node = new MockBufferSourceNode(() => this.currentTime);
    this.createdSources.push(node);
    return node as unknown as AudioBufferSourceNode;
  });

  createBuffer = vi.fn((numberOfChannels: number, length: number, sampleRate: number) => {
    return createMockAudioBuffer(length / sampleRate, sampleRate, numberOfChannels);
  });

  decodeAudioData = vi.fn(async () => createMockAudioBuffer(10, this.sampleRate, 2));
}

describe('audioChain, HybridAudioEngine, and offlineRenderer', () => {
  let mockCtx: MockAudioContext;

  beforeEach(() => {
    mockCtx = new MockAudioContext();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('createEffectChain & applyParamsToChain', () => {
    it('configures Bass lowshelf @ 100Hz, Treble highshelf @ 6000Hz, 5 peaking EQ filters, Soft Limiter, and AnalyserNode', () => {
      const chain = createEffectChain(mockCtx as unknown as BaseAudioContext);

      expect(chain.bassFilter.type).toBe('lowshelf');
      expect(chain.bassFilter.frequency.value).toBe(100);

      expect(chain.trebleFilter.type).toBe('highshelf');
      expect(chain.trebleFilter.frequency.value).toBe(6000);

      expect(chain.eqFilters).toHaveLength(5);
      const freqs = chain.eqFilters.map((f) => f.frequency.value);
      expect(freqs).toEqual([...DEFAULT_EQ_FREQUENCIES]);
      for (const filter of chain.eqFilters) {
        expect(filter.type).toBe('peaking');
      }

      expect(chain.limiter.threshold.value).toBe(-1.5);
      expect(chain.limiter.knee.value).toBe(6);
      expect(chain.limiter.ratio.value).toBe(12);
      expect(chain.limiter.attack.value).toBeCloseTo(0.003, 5);
      expect(chain.limiter.release.value).toBeCloseTo(0.15, 5);

      expect(chain.analyser).not.toBeNull();
      expect(chain.analyser!.fftSize).toBe(2048);
      expect(chain.analyser!.smoothingTimeConstant).toBeCloseTo(0.8, 5);
    });

    it('omits AnalyserNode when includeAnalyser is false', () => {
      const chain = createEffectChain(mockCtx as unknown as BaseAudioContext, false);
      expect(chain.analyser).toBeNull();
      expect(chain.output).toBe(chain.limiter);
    });

    it('applyParamsToChain with isOriginalBypass=true zeroes Bass/Treble/EQ/ReverbWet while keeping Dry at 1', () => {
      const chain = createEffectChain(mockCtx as unknown as BaseAudioContext);
      const params: EditorParams = {
        ...DEFAULT_EDITOR_PARAMS,
        speed: 1.25,
        pitchSemitones: 3.86,
        volume: 120,
        bassDb: 6,
        trebleDb: 4,
        reverbMix: 55,
        reverbDecay: 3.2,
        eqEnabled: true,
        eqBands: [3, -2, 4, 5, -1],
      };

      applyParamsToChain(chain, params, false);
      expect(chain.bassFilter.gain.value).toBe(6);
      expect(chain.trebleFilter.gain.value).toBe(4);
      expect(chain.eqFilters.map((f) => f.gain.value)).toEqual([3, -2, 4, 5, -1]);
      expect(chain.wetGain.gain.value).toBeGreaterThan(0);
      expect(chain.convolver.buffer).not.toBeNull();

      applyParamsToChain(chain, params, true);
      expect(chain.bassFilter.gain.value).toBe(0);
      expect(chain.trebleFilter.gain.value).toBe(0);
      expect(chain.eqFilters.map((f) => f.gain.value)).toEqual([0, 0, 0, 0, 0]);
      expect(chain.wetGain.gain.value).toBe(0);
      expect(chain.dryGain.gain.value).toBe(1);
    });

    it('zeroes EQ filters when eqEnabled is false while preserving Bass/Treble/Reverb', () => {
      const chain = createEffectChain(mockCtx as unknown as BaseAudioContext);
      const params: EditorParams = {
        ...DEFAULT_EDITOR_PARAMS,
        bassDb: 5,
        trebleDb: -3,
        eqEnabled: false,
        eqBands: [4, 3, -2, 5, 1],
      };

      applyParamsToChain(chain, params, false);
      expect(chain.bassFilter.gain.value).toBe(5);
      expect(chain.trebleFilter.gain.value).toBe(-3);
      expect(chain.eqFilters.map((f) => f.gain.value)).toEqual([0, 0, 0, 0, 0]);
    });
  });

  describe('HybridAudioEngine', () => {
    it('tracks canonical sourceTimeSeconds at 0.50x and 2.00x and clamps seeks to [0, duration]', async () => {
      const engine = new HybridAudioEngine({
        context: mockCtx as unknown as AudioContext,
      });
      const buffer = createMockAudioBuffer(100, 44100, 2);
      engine.loadBuffer(buffer);

      // Clamping while paused
      engine.seek(-25);
      expect(engine.getSourceTimeSeconds()).toBe(0);
      engine.seek(250);
      expect(engine.getSourceTimeSeconds()).toBe(100);
      engine.seek(Number.NaN);
      expect(engine.getSourceTimeSeconds()).toBe(0);

      // Start at 0.50x speed
      engine.updateParams({ ...DEFAULT_EDITOR_PARAMS, speed: 0.5, linked: true });
      await engine.play();
      mockCtx.currentTime = 10;
      expect(engine.getSourceTimeSeconds()).toBeCloseTo(5.0, 5);

      // Switch to 2.00x speed mid-playback
      engine.updateParams({ ...DEFAULT_EDITOR_PARAMS, speed: 2.0, linked: true });
      mockCtx.currentTime = 20;
      expect(engine.getSourceTimeSeconds()).toBeCloseTo(25.0, 5);

      // Seek to near end at 2.00x and overshoot past duration -> clamps to [0, 100]
      engine.seek(95);
      expect(engine.getSourceTimeSeconds()).toBeCloseTo(95.0, 5);
      mockCtx.currentTime = 30;
      expect(engine.getSourceTimeSeconds()).toBe(100);

      // Negative seek while playing clamps cleanly to 0
      engine.seek(-10);
      expect(engine.getSourceTimeSeconds()).toBe(0);
      expect(Number.isNaN(engine.getSourceTimeSeconds())).toBe(false);

      engine.dispose();
    });

    it('ramps gain over 15ms on setABMode without NaN or negative time', async () => {
      const engine = new HybridAudioEngine({
        context: mockCtx as unknown as AudioContext,
      });
      const buffer = createMockAudioBuffer(120, 44100, 2);
      engine.loadBuffer(buffer);
      engine.updateParams({
        ...DEFAULT_EDITOR_PARAMS,
        speed: 2.0,
        pitchSemitones: 12,
        bassDb: 4,
        reverbMix: 30,
      });

      await engine.play();
      mockCtx.currentTime = 10;
      expect(engine.getSourceTimeSeconds()).toBeCloseTo(20, 5);

      // Toggle to Mode A (Original) -> speed 1.0, 15ms gain ramp
      engine.setABMode('A');
      const aTime = engine.getSourceTimeSeconds();
      expect(aTime).toBeCloseTo(20, 5);
      expect(aTime).toBeGreaterThanOrEqual(0);

      // Verify at least one branch gain node ramped over 0.015s (15ms)
      const has15msRamp = mockCtx.createdGains.some((g) =>
        g.gain.linearRampToValueAtTime.mock.calls.some(
          (call) => Math.abs((call[1] as number) - (10 + 0.015)) < 1e-6
        )
      );
      expect(has15msRamp).toBe(true);

      // Advance 5s in Mode A -> sourceTimeSeconds advances at 1.0x
      mockCtx.currentTime = 15;
      expect(engine.getSourceTimeSeconds()).toBeCloseTo(25, 5);

      // Toggle back to Mode B -> speed 2.0, 15ms gain ramp
      engine.setABMode('B');
      mockCtx.currentTime = 20;
      expect(engine.getSourceTimeSeconds()).toBeCloseTo(35, 5);

      engine.dispose();
    });

    it('handles loop wrapping, pause, frequency/time-domain reads, and lazy singleton', async () => {
      const engine = new HybridAudioEngine({
        context: mockCtx as unknown as AudioContext,
      });
      const buffer = createMockAudioBuffer(20, 44100, 2);
      engine.loadBuffer(buffer);
      engine.setLoop(true);
      engine.updateParams({ ...DEFAULT_EDITOR_PARAMS, speed: 1.5 });

      await engine.play();
      mockCtx.currentTime = 18; // 27s source -> 27 % 20 = 7s
      expect(engine.getSourceTimeSeconds()).toBeCloseTo(7, 5);

      engine.pause();
      mockCtx.currentTime = 25;
      expect(engine.getSourceTimeSeconds()).toBeCloseTo(7, 5);

      const freq = engine.getFrequencyData();
      const wave = engine.getTimeDomainData();
      expect(freq).toBeInstanceOf(Uint8Array);
      expect(freq.length).toBe(1024);
      expect(wave).toBeInstanceOf(Uint8Array);
      expect(wave.length).toBe(2048);

      engine.dispose();

      const s1 = getAudioEngine();
      const s2 = getAudioEngine();
      expect(s1).toBe(s2);
    });

    it('lazily registers @soundtouchjs/audio-worklet/processor when switching to Unlinked mode', async () => {
      class MockAudioWorkletNode extends MockAudioNode {
        readonly parameters = new Map<string, MockAudioParam>([
          ['pitch', new MockAudioParam(1, () => mockCtx.currentTime)],
          ['pitchSemitones', new MockAudioParam(0, () => mockCtx.currentTime)],
          ['playbackRate', new MockAudioParam(1, () => mockCtx.currentTime)],
        ]);
        readonly port = {
          postMessage: vi.fn(),
          onmessage: null as ((ev: MessageEvent) => void) | null,
        };
        addEventListener = vi.fn();
        dispatchEvent = vi.fn();
        constructor(_ctx: BaseAudioContext, _name: string, _options?: unknown) {
          super();
        }
      }
      vi.stubGlobal('AudioWorkletNode', MockAudioWorkletNode);

      const engine = new HybridAudioEngine({
        context: mockCtx as unknown as AudioContext,
      });
      const buffer = createMockAudioBuffer(30, 44100, 2);
      engine.loadBuffer(buffer);

      // Linked mode should NOT register the AudioWorklet processor
      await engine.play();
      expect(mockCtx.audioWorklet.addModule).not.toHaveBeenCalled();

      // Switch to Unlinked mode -> lazily registers processor once
      engine.updateParams({
        ...DEFAULT_EDITOR_PARAMS,
        linked: false,
        speed: 1.2,
        pitchSemitones: 4.0,
      });

      // Wait for async dynamic import + addModule registration
      await vi.waitFor(() => {
        expect(mockCtx.audioWorklet.addModule).toHaveBeenCalledTimes(1);
      });
      const registeredUrl = mockCtx.audioWorklet.addModule.mock.calls[0]?.[0];
      expect(typeof registeredUrl).toBe('string');
      expect(registeredUrl).toContain('soundtouch-processor');

      // Subsequent updates in Unlinked mode must NOT re-register addModule
      engine.updateParams({
        ...DEFAULT_EDITOR_PARAMS,
        linked: false,
        speed: 1.35,
        pitchSemitones: -2.0,
      });
      await new Promise((r) => setTimeout(r, 10));
      expect(mockCtx.audioWorklet.addModule).toHaveBeenCalledTimes(1);

      engine.dispose();
    });

    it('ignores stale onended from fading A/B source and fires onEnded on natural completion', async () => {
      const engine = new HybridAudioEngine({
        context: mockCtx as unknown as AudioContext,
      });
      const onEnded = vi.fn();
      engine.setOnEnded(onEnded);
      engine.loadBuffer(createMockAudioBuffer(30, 44100, 2));

      await engine.play();
      const firstSource = mockCtx.createdSources[0];
      engine.setABMode('A');
      const secondSource = mockCtx.createdSources[1];

      // Old source finishing its 15ms crossfade must NOT stop active playback
      firstSource.onended?.();
      expect(engine.getIsPlaying()).toBe(true);
      expect(onEnded).not.toHaveBeenCalled();

      // Active source finishing naturally stops playback and notifies listener
      secondSource.onended?.();
      expect(engine.getIsPlaying()).toBe(false);
      expect(engine.getSourceTimeSeconds()).toBe(30);
      expect(onEnded).toHaveBeenCalledTimes(1);

      engine.dispose();
    });

    it('handles seek, setABMode, updateParams, and pause during async play() startup without leaking sources or corrupting time', async () => {
      let resolveResume!: () => void;
      mockCtx.state = 'suspended';
      mockCtx.resume = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveResume = () => {
              mockCtx.state = 'running';
              resolve();
            };
          })
      );

      const engine = new HybridAudioEngine({
        context: mockCtx as unknown as AudioContext,
      });
      engine.loadBuffer(createMockAudioBuffer(120, 44100, 2));
      engine.updateParams({ ...DEFAULT_EDITOR_PARAMS, speed: 2.0 });

      // Start async play() while suspended; activeBranch is still null while awaiting resume()
      const playPromise = engine.play();
      mockCtx.currentTime = 12;

      // Before activeBranch exists, sourceTime must stay at pausedSourceTime (0), not drift
      expect(engine.getSourceTimeSeconds()).toBe(0);

      // Seek, toggle A/B, and updateParams during async startup must NOT spawn extra AudioBufferSourceNodes
      engine.seek(42);
      expect(engine.getSourceTimeSeconds()).toBe(42);
      engine.setABMode('A');
      engine.updateParams({ ...DEFAULT_EDITOR_PARAMS, speed: 1.5, bassDb: 4 });
      expect(mockCtx.createdSources).toHaveLength(0);

      // Finish resuming -> exactly ONE source node starts at the seeked offset (42)
      resolveResume();
      await playPromise;
      expect(mockCtx.createdSources).toHaveLength(1);
      expect(mockCtx.createdSources[0].start).toHaveBeenCalledWith(0, 42);
      expect(engine.getSourceTimeSeconds()).toBe(42);

      engine.dispose();

      // Also verify pause() during async play() startup cancels cleanly without starting any source
      const mockCtx2 = new MockAudioContext();
      let resolveResume2!: () => void;
      mockCtx2.state = 'suspended';
      mockCtx2.resume = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveResume2 = () => {
              mockCtx2.state = 'running';
              resolve();
            };
          })
      );
      const engine2 = new HybridAudioEngine({
        context: mockCtx2 as unknown as AudioContext,
      });
      engine2.loadBuffer(createMockAudioBuffer(60, 44100, 2));
      engine2.seek(18);
      const playPromise2 = engine2.play();
      mockCtx2.currentTime = 5;
      engine2.pause();
      resolveResume2();
      await playPromise2;

      expect(mockCtx2.createdSources).toHaveLength(0);
      expect(engine2.getIsPlaying()).toBe(false);
      expect(engine2.getSourceTimeSeconds()).toBe(18);

      engine2.dispose();
    });

    it('preserves active mid-ramp value in applyParamsToChain and crossfadeToBranch before cancelling scheduled values', async () => {
      // 1. applyParamsToChain fallback (without cancelAndHoldAtTime)
      const chain = createEffectChain(mockCtx as unknown as BaseAudioContext);
      mockCtx.currentTime = 0;
      applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, bassDb: 10 }, false, 0);

      // At 7.5ms (halfway through 15ms ramp from 0 -> 10 dB), bass gain is 5 dB
      mockCtx.currentTime = 0.0075;
      expect(chain.bassFilter.gain.value).toBeCloseTo(5, 5);

      applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, bassDb: -4 }, false, 0.0075);
      const bassParam = chain.bassFilter.gain as unknown as MockAudioParam;
      const lastBassSet = bassParam.setValueAtTime.mock.calls.at(-1);
      expect(lastBassSet?.[0]).toBeCloseTo(5, 5);
      expect(lastBassSet?.[1]).toBeCloseTo(0.0075, 6);

      // 2. applyParamsToChain prefers cancelAndHoldAtTime when available
      const trebleParam = chain.trebleFilter.gain as unknown as MockAudioParam;
      const cancelAndHoldSpy = vi.fn((cancelTime: number) => {
        const held = trebleParam.value;
        trebleParam.cancelScheduledValues(cancelTime);
        trebleParam.setValueAtTime(held, cancelTime);
        return trebleParam as unknown as AudioParam;
      });
      trebleParam.cancelAndHoldAtTime = cancelAndHoldSpy;
      mockCtx.currentTime = 0.02;
      applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, trebleDb: 8 }, false, 0.02);
      mockCtx.currentTime = 0.0275;
      applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, trebleDb: 2 }, false, 0.0275);
      expect(cancelAndHoldSpy).toHaveBeenCalledWith(0.0275);
      expect(trebleParam.setValueAtTime.mock.calls.at(-1)?.[0]).toBeCloseTo(4, 5);

      // 3. crossfadeToBranch mid-ramp (< 15ms) preserves interpolated branchGain value
      const engineCtx = new MockAudioContext();
      const engine = new HybridAudioEngine({
        context: engineCtx as unknown as AudioContext,
      });
      engine.loadBuffer(createMockAudioBuffer(60, 44100, 2));
      await engine.play();

      engineCtx.currentTime = 1.0;
      engine.setABMode('A');
      const branch2Gain = engineCtx.createdGains.at(-1)!.gain;

      // 7.5ms into the 0 -> 1 fade-in ramp, branch2Gain.value is ~0.5
      engineCtx.currentTime = 1.0075;
      expect(branch2Gain.value).toBeCloseTo(0.5, 5);

      // Rapid toggle back to 'B' must capture ~0.5 before cancelling the fade-in ramp
      engine.setABMode('B');
      const fadeOutSetCall = branch2Gain.setValueAtTime.mock.calls.at(-1);
      expect(fadeOutSetCall?.[0]).toBeCloseTo(0.5, 5);
      expect(fadeOutSetCall?.[1]).toBeCloseTo(1.0075, 6);

      engine.dispose();
    });
  });

  describe('computeOfflineRenderLength & renderTransformedAudio', () => {
    it('computeOfflineRenderLength includes reverb tail only when reverbMix > 0', () => {
      const noReverb = computeOfflineRenderLength(10, 1.25, 0, 2.5, 44100);
      expect(noReverb).toBe(Math.ceil((10 / 1.25) * 44100));

      const withReverb = computeOfflineRenderLength(10, 1.25, 40, 2.5, 44100);
      expect(withReverb).toBeGreaterThan(noReverb);
      expect(withReverb - noReverb).toBe(Math.ceil(2.5 * 44100));
    });

    it('renderTransformedAudio uses OfflineAudioContext directly in Linked mode and SoundTouch offline before OfflineAudioContext in Unlinked mode', async () => {
      const renderedBuffers: AudioBuffer[] = [];
      const stSpy = vi.spyOn(soundtouchOfflineModule, 'processWithSoundTouchOffline');

      class MockOfflineAudioContext extends MockAudioContext {
        readonly length: number;
        constructor(numberOfChannels: number, length: number, sampleRate: number) {
          super();
          this.length = length;
          this.sampleRate = sampleRate;
          void numberOfChannels;
        }
        startRendering = vi.fn(async () => {
          const out = createMockAudioBuffer(this.length / this.sampleRate, this.sampleRate, 2);
          renderedBuffers.push(out);
          return out;
        });
      }
      vi.stubGlobal('OfflineAudioContext', MockOfflineAudioContext);

      const sourceBuffer = createMockAudioBuffer(2, 44100, 1);
      const ch0 = sourceBuffer.getChannelData(0);
      for (let i = 0; i < ch0.length; i++) {
        ch0[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / 44100);
      }

      const linkedOut = await renderTransformedAudio(
        sourceBuffer,
        { ...DEFAULT_EDITOR_PARAMS, linked: true, speed: 1.25 },
        44100
      );
      expect(linkedOut.sampleRate).toBe(44100);
      expect(renderedBuffers).toHaveLength(1);
      expect(stSpy).not.toHaveBeenCalled();

      const unlinkedOut = await renderTransformedAudio(
        sourceBuffer,
        { ...DEFAULT_EDITOR_PARAMS, linked: false, speed: 1.2, pitchSemitones: 4 },
        48000
      );
      expect(unlinkedOut.sampleRate).toBe(48000);
      expect(renderedBuffers).toHaveLength(2);
      expect(stSpy).toHaveBeenCalledTimes(1);
      expect(stSpy).toHaveBeenCalledWith(expect.any(Array), 44100, 1.2, 4);
    });
  });
});
