import type { SoundTouchNode } from '@soundtouchjs/audio-worklet';
import soundtouchProcessorUrl from '@soundtouchjs/audio-worklet/processor?url';
import type { EditorParams, LoopRegion } from '../types/studio';
import {
  applyParamsToChain,
  createEffectChain,
  rampAudioParam,
  type AudioEffectChain,
} from './audioChain';
import { clampPitch, clampSourceTime, clampSpeed } from './math';
import { DEFAULT_EDITOR_PARAMS } from './presets';

export type ABMode = 'A' | 'B';

export interface OutputMeterLevels {
  leftPeakDb: number;
  rightPeakDb: number;
  rmsDb: number;
  clipping: boolean;
}

const METER_FLOOR_DB = -60;
const METER_CLIP_DB = -0.5;
const METER_BUFFER_SIZE = 1024;

/** Convert a linear amplitude (`0..∞`) to dBFS, clamped to `[floorDb, 12]`. */
export function linearToDb(linear: number, floorDb = METER_FLOOR_DB): number {
  if (!Number.isFinite(linear) || linear <= 0) {
    return floorDb;
  }
  const db = 20 * Math.log10(linear);
  if (!Number.isFinite(db) || db <= floorDb) {
    return floorDb;
  }
  return Math.min(12, db);
}

export interface HybridAudioEngineOptions {
  context?: AudioContext;
  createContext?: () => AudioContext;
}

interface ActiveBranch {
  source: AudioBufferSourceNode;
  branchGain: GainNode;
  workletNode: SoundTouchNode | null;
}

const AB_CROSSFADE_SECONDS = 0.015;
const MIN_LOOP_SPAN_SECONDS = 0.25;
const DEFAULT_FREQUENCY_BINS = 1024;
const DEFAULT_TIME_DOMAIN_SIZE = 2048;

function defaultCreateAudioContext(): AudioContext {
  const AudioCtx =
    globalThis.AudioContext ??
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API AudioContext is not available in this environment.');
  }
  return new AudioCtx();
}

function getSafeContextTime(ctx: BaseAudioContext | null): number {
  if (!ctx || !Number.isFinite(ctx.currentTime) || ctx.currentTime < 0) {
    return 0;
  }
  return ctx.currentTime;
}

/**
 * Hybrid Real-Time Audio Engine:
 * - Linked mode uses native `AudioBufferSourceNode.playbackRate` varispeed for zero DSP artifacts.
 * - Unlinked mode lazily registers `@soundtouchjs/audio-worklet/processor` for independent speed & pitch.
 * - Tracks canonical `sourceTimeSeconds` across speed changes and A/B comparisons with 15ms crossfades.
 */
export class HybridAudioEngine {
  private readonly createContext: () => AudioContext;
  private ctx: AudioContext | null;
  private chain: AudioEffectChain | null = null;
  private buffer: AudioBuffer | null = null;
  private params: EditorParams = {
    ...DEFAULT_EDITOR_PARAMS,
    eqBands: [...DEFAULT_EDITOR_PARAMS.eqBands],
  };
  private abMode: ABMode = 'B';
  private loop = false;
  private loopRegion: LoopRegion | null = null;
  private isPlaying = false;
  private pausedSourceTime = 0;
  private anchorSourceTime = 0;
  private anchorContextTime = 0;
  private activeSpeed = 1.0;
  private activeBranch: ActiveBranch | null = null;
  private fadingBranches = new Set<ActiveBranch>();
  private playbackGeneration = 0;
  private workletRegistered = false;
  private workletRegistrationPromise: Promise<boolean> | null = null;
  private soundTouchNodeCtor: typeof SoundTouchNode | null = null;
  private frequencyBuffer: Uint8Array<ArrayBuffer> | null = null;
  private timeDomainBuffer: Uint8Array<ArrayBuffer> | null = null;
  private meterLeftBuffer: Float32Array<ArrayBuffer> | null = null;
  private meterRightBuffer: Float32Array<ArrayBuffer> | null = null;
  private meterByteBuffer: Uint8Array<ArrayBuffer> | null = null;
  private onEndedCallback: (() => void) | null = null;

  constructor(options: HybridAudioEngineOptions = {}) {
    this.ctx = options.context ?? null;
    this.createContext = options.createContext ?? defaultCreateAudioContext;
  }

  /** Register a listener invoked when non-looping playback naturally reaches the end of the track. */
  setOnEnded(callback: (() => void) | null): void {
    this.onEndedCallback = callback;
  }

  /** Return whether audio is currently playing. */
  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  /** Return loaded track duration in seconds (`0` if no buffer loaded). */
  getDuration(): number {
    if (!this.buffer || !Number.isFinite(this.buffer.duration) || this.buffer.duration <= 0) {
      return 0;
    }
    return this.buffer.duration;
  }

  /** Decode raw audio file bytes using the engine's `AudioContext`. */
  async decodeAudioData(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
    this.ensureContextAndChain();
    return this.ctx!.decodeAudioData(arrayBuffer);
  }

  /** Load a decoded `AudioBuffer` and reset playhead to `0`. */
  loadBuffer(buffer: AudioBuffer): void {
    this.playbackGeneration++;
    this.stopAllBranchesImmediate();
    this.isPlaying = false;
    this.buffer = buffer;
    this.loopRegion = null;
    this.pausedSourceTime = 0;
    this.anchorSourceTime = 0;
    this.anchorContextTime = getSafeContextTime(this.ctx);
  }

  /** Start or resume playback from the current canonical `sourceTimeSeconds`. */
  async play(): Promise<void> {
    if (!this.buffer || this.isPlaying) {
      return;
    }

    this.ensureContextAndChain();
    const ctx = this.ctx!;
    const gen = ++this.playbackGeneration;
    this.isPlaying = true;

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      await ctx.resume();
      if (gen !== this.playbackGeneration || !this.isPlaying) {
        return;
      }
    }

    if (this.shouldUseSoundTouch() && !this.workletRegistered) {
      await this.ensureWorkletRegistered();
      if (gen !== this.playbackGeneration || !this.isPlaying) {
        return;
      }
    }

    const duration = this.getDuration();
    let offset = clampSourceTime(this.pausedSourceTime, duration);
    if (this.loop && this.loopRegion && offset >= this.loopRegion.endSec) {
      offset = this.loopRegion.startSec;
      this.pausedSourceTime = offset;
    } else if (duration > 0 && offset >= duration) {
      offset = 0;
      this.pausedSourceTime = 0;
    }

    applyParamsToChain(this.chain!, this.params, this.abMode === 'A');
    this.startBranchAt(offset, 0);
  }

  /** Pause playback and preserve exact canonical `sourceTimeSeconds`. */
  pause(): void {
    if (!this.isPlaying) {
      this.playbackGeneration++;
      return;
    }
    this.pausedSourceTime = this.getSourceTimeSeconds();
    this.playbackGeneration++;
    this.isPlaying = false;
    this.stopAllBranchesImmediate();
  }

  /** Seek to `timeSeconds` (clamped to `[0, duration]`), preserving play/pause state. */
  seek(timeSeconds: number): void {
    const duration = this.getDuration();
    let clamped = clampSourceTime(timeSeconds, duration);
    if (this.loop && this.loopRegion && clamped >= this.loopRegion.endSec) {
      const span = this.loopRegion.endSec - this.loopRegion.startSec;
      if (span > 0) {
        clamped = this.loopRegion.startSec + ((clamped - this.loopRegion.startSec) % span);
      }
    }
    this.pausedSourceTime = clamped;

    if (!this.isPlaying || !this.ctx || !this.chain || !this.buffer || !this.activeBranch) {
      this.anchorSourceTime = clamped;
      this.anchorContextTime = getSafeContextTime(this.ctx);
      return;
    }

    this.crossfadeToBranch(clamped, AB_CROSSFADE_SECONDS);
  }

  /** Toggle seamless track or A–B region looping. */
  setLoop(loop: boolean): void {
    const currentPos = this.getSourceTimeSeconds();
    this.loop = Boolean(loop);

    if (this.isPlaying && this.ctx && this.activeBranch) {
      this.anchorSourceTime = currentPos;
      this.anchorContextTime = getSafeContextTime(this.ctx);
    }
    if (this.activeBranch) {
      const duration = this.getDuration();
      this.activeBranch.source.loop = this.loop;
      if (this.loop && this.loopRegion) {
        this.applySourceLoopBounds(
          this.activeBranch.source,
          this.loopRegion.startSec,
          this.loopRegion.endSec,
        );
        if (this.isPlaying && currentPos >= this.loopRegion.endSec) {
          this.crossfadeToBranch(this.loopRegion.startSec, AB_CROSSFADE_SECONDS);
        }
      } else {
        this.applySourceLoopBounds(this.activeBranch.source, 0, duration);
      }
    }
  }

  /** Set or clear the active A–B loop region in canonical source seconds. */
  setLoopRegion(region: LoopRegion | null): void {
    const duration = this.getDuration();
    if (
      !region ||
      duration <= MIN_LOOP_SPAN_SECONDS ||
      !Number.isFinite(region.startSec) ||
      !Number.isFinite(region.endSec)
    ) {
      this.loopRegion = null;
      if (this.activeBranch) {
        this.applySourceLoopBounds(this.activeBranch.source, 0, duration);
      }
      return;
    }

    const startSec = clampSourceTime(Math.min(region.startSec, region.endSec), duration);
    const endSec = clampSourceTime(Math.max(region.startSec, region.endSec), duration);
    if (endSec - startSec < MIN_LOOP_SPAN_SECONDS) {
      this.loopRegion = null;
      if (this.activeBranch) {
        this.applySourceLoopBounds(this.activeBranch.source, 0, duration);
      }
      return;
    }

    const currentPos = this.getSourceTimeSeconds();
    this.loopRegion = { startSec, endSec };

    if (this.activeBranch && this.ctx) {
      const now = getSafeContextTime(this.ctx);
      this.anchorSourceTime = currentPos;
      this.anchorContextTime = now;
      if (this.loop) {
        this.applySourceLoopBounds(this.activeBranch.source, startSec, endSec);
      } else {
        this.applySourceLoopBounds(this.activeBranch.source, 0, duration);
      }

      if (this.isPlaying && this.loop && currentPos >= endSec) {
        this.crossfadeToBranch(startSec, AB_CROSSFADE_SECONDS);
      }
    }
  }

  private applySourceLoopBounds(
    source: AudioBufferSourceNode,
    startSec: number,
    endSec: number,
  ): void {
    if (startSec >= source.loopEnd) {
      source.loopEnd = endSec;
      source.loopStart = startSec;
    } else {
      source.loopStart = startSec;
      source.loopEnd = endSec;
    }
  }

  /** Update editor DSP parameters in real time and lazily register SoundTouch worklet when unlinked. */
  updateParams(nextParams: EditorParams): void {
    const normalized: EditorParams = {
      ...nextParams,
      speed: clampSpeed(nextParams.speed),
      pitchSemitones: clampPitch(nextParams.pitchSemitones),
      eqBands: [...nextParams.eqBands] as [number, number, number, number, number],
    };

    const currentPos = this.getSourceTimeSeconds();
    const prevUseSoundTouch = this.shouldUseSoundTouch();
    this.params = normalized;
    const nextUseSoundTouch = this.shouldUseSoundTouch();

    if (!this.ctx || !this.chain) {
      return;
    }

    if (!normalized.linked && !this.workletRegistered) {
      const gen = this.playbackGeneration;
      const registration = this.ensureWorkletRegistered();
      if (this.isPlaying && nextUseSoundTouch) {
        void registration.then((registered) => {
          if (
            registered &&
            this.isPlaying &&
            this.activeBranch &&
            !this.activeBranch.workletNode &&
            gen === this.playbackGeneration &&
            this.shouldUseSoundTouch()
          ) {
            this.crossfadeToBranch(this.getSourceTimeSeconds(), AB_CROSSFADE_SECONDS);
          }
        });
      }
    }

    const now = getSafeContextTime(this.ctx);
    applyParamsToChain(this.chain, this.params, this.abMode === 'A', now);

    if (!this.isPlaying || !this.buffer || !this.activeBranch) {
      return;
    }

    if (prevUseSoundTouch !== nextUseSoundTouch) {
      if (!nextUseSoundTouch || this.workletRegistered) {
        this.crossfadeToBranch(currentPos, AB_CROSSFADE_SECONDS);
      } else {
        // Keep speed accurate immediately until the async AudioWorklet registration finishes.
        this.reanchorRate(currentPos, now);
      }
      return;
    }

    this.reanchorRate(currentPos, now);
  }

  /** Switch between Original ('A') and Nightcore ('B') with a click-free 15ms crossfade. */
  setABMode(mode: ABMode): void {
    if (this.abMode === mode) {
      return;
    }

    const currentPos = this.getSourceTimeSeconds();
    this.abMode = mode;

    if (!this.ctx || !this.chain) {
      return;
    }

    const now = getSafeContextTime(this.ctx);
    applyParamsToChain(this.chain, this.params, mode === 'A', now);

    if (!this.isPlaying || !this.buffer || !this.activeBranch) {
      this.pausedSourceTime = currentPos;
      return;
    }

    if (this.shouldUseSoundTouch() && !this.workletRegistered) {
      const gen = this.playbackGeneration;
      this.crossfadeToBranch(currentPos, AB_CROSSFADE_SECONDS);
      void this.ensureWorkletRegistered().then((registered) => {
        if (
          registered &&
          this.isPlaying &&
          this.activeBranch &&
          !this.activeBranch.workletNode &&
          gen === this.playbackGeneration &&
          this.shouldUseSoundTouch()
        ) {
          this.crossfadeToBranch(this.getSourceTimeSeconds(), AB_CROSSFADE_SECONDS);
        }
      });
      return;
    }

    this.crossfadeToBranch(currentPos, AB_CROSSFADE_SECONDS);
  }

  /** Return canonical source track position in seconds, clamped to `[0, duration]`. */
  getSourceTimeSeconds(): number {
    const duration = this.getDuration();
    if (duration <= 0) {
      return 0;
    }
    if (!this.isPlaying || !this.ctx || !this.activeBranch) {
      return clampSourceTime(this.pausedSourceTime, duration);
    }

    const now = getSafeContextTime(this.ctx);
    const elapsed = Math.max(0, now - this.anchorContextTime);
    const speed =
      Number.isFinite(this.activeSpeed) && this.activeSpeed > 0 ? this.activeSpeed : 1.0;
    const raw = this.anchorSourceTime + elapsed * speed;
    if (!Number.isFinite(raw) || raw <= 0) {
      return 0;
    }
    if (this.loop) {
      if (this.loopRegion && raw >= this.loopRegion.endSec) {
        const span = this.loopRegion.endSec - this.loopRegion.startSec;
        if (span > 0) {
          const wrapped = this.loopRegion.startSec + ((raw - this.loopRegion.startSec) % span);
          return Number.isFinite(wrapped) ? wrapped : this.loopRegion.startSec;
        }
      }
      const wrapped = raw % duration;
      return Number.isFinite(wrapped) && wrapped >= 0 ? wrapped : 0;
    }
    return clampSourceTime(raw, duration);
  }

  /** Read live FFT byte spectrum (`0..255`) from the chain's `AnalyserNode`. */
  getFrequencyData(target?: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    const analyser = this.chain?.analyser ?? null;
    const size = analyser ? analyser.frequencyBinCount : DEFAULT_FREQUENCY_BINS;
    const output = target ?? this.ensureFrequencyBuffer(size);

    if (analyser) {
      analyser.getByteFrequencyData(output);
    } else {
      output.fill(0);
    }
    return output;
  }

  /** Read live time-domain byte waveform (`0..255`) from the chain's `AnalyserNode`. */
  getTimeDomainData(target?: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    const analyser = this.chain?.analyser ?? null;
    const size = analyser ? analyser.fftSize : DEFAULT_TIME_DOMAIN_SIZE;
    const output = target ?? this.ensureTimeDomainBuffer(size);

    if (analyser) {
      analyser.getByteTimeDomainData(output);
    } else {
      output.fill(128);
    }
    return output;
  }

  /**
   * Read post-limiter stereo L/R sample peak dBFS, combined RMS dB, and clipping state
   * using preallocated buffers for zero per-frame garbage collection.
   */
  getOutputLevels(): OutputMeterLevels {
    if (!this.isPlaying || !this.chain) {
      return {
        leftPeakDb: METER_FLOOR_DB,
        rightPeakDb: METER_FLOOR_DB,
        rmsDb: METER_FLOOR_DB,
        clipping: false,
      };
    }

    const { leftAnalyser, rightAnalyser, analyser } = this.chain;
    const readChannelStats = (
      node: AnalyserNode | null,
      target: Float32Array<ArrayBuffer>,
    ): { peak: number; sumSq: number; count: number } => {
      if (!node) {
        return { peak: 0, sumSq: 0, count: 0 };
      }
      const len = Math.min(target.length, node.fftSize || target.length);
      if (typeof node.getFloatTimeDomainData === 'function') {
        node.getFloatTimeDomainData(target);
      } else if (typeof node.getByteTimeDomainData === 'function') {
        if (!this.meterByteBuffer || this.meterByteBuffer.length < len) {
          this.meterByteBuffer = new Uint8Array(new ArrayBuffer(len));
        }
        node.getByteTimeDomainData(this.meterByteBuffer);
        for (let i = 0; i < len; i++) {
          target[i] = (this.meterByteBuffer[i] - 128) / 128;
        }
      } else {
        return { peak: 0, sumSq: 0, count: 0 };
      }

      let peak = 0;
      let sumSq = 0;
      for (let i = 0; i < len; i++) {
        const s = target[i];
        const abs = s < 0 ? -s : s;
        if (abs > peak) {
          peak = abs;
        }
        sumSq += s * s;
      }
      return { peak, sumSq, count: len };
    };

    if (!this.meterLeftBuffer || this.meterLeftBuffer.length < METER_BUFFER_SIZE) {
      this.meterLeftBuffer = new Float32Array(new ArrayBuffer(METER_BUFFER_SIZE * 4));
    }
    if (!this.meterRightBuffer || this.meterRightBuffer.length < METER_BUFFER_SIZE) {
      this.meterRightBuffer = new Float32Array(new ArrayBuffer(METER_BUFFER_SIZE * 4));
    }

    if (leftAnalyser && rightAnalyser) {
      const leftStats = readChannelStats(leftAnalyser, this.meterLeftBuffer);
      const rightStats = readChannelStats(rightAnalyser, this.meterRightBuffer);
      const leftPeakDb = linearToDb(leftStats.peak);
      const rightPeakDb = linearToDb(rightStats.peak);
      const totalCount = leftStats.count + rightStats.count;
      const rms = totalCount > 0 ? Math.sqrt((leftStats.sumSq + rightStats.sumSq) / totalCount) : 0;
      const rmsDb = linearToDb(rms);
      return {
        leftPeakDb,
        rightPeakDb,
        rmsDb,
        clipping: Math.max(leftPeakDb, rightPeakDb) >= METER_CLIP_DB,
      };
    }

    const monoStats = readChannelStats(analyser, this.meterLeftBuffer);
    const peakDb = linearToDb(monoStats.peak);
    const rms = monoStats.count > 0 ? Math.sqrt(monoStats.sumSq / monoStats.count) : 0;
    const rmsDb = linearToDb(rms);
    return {
      leftPeakDb: peakDb,
      rightPeakDb: peakDb,
      rmsDb,
      clipping: peakDb >= METER_CLIP_DB,
    };
  }

  /** Stop playback, disconnect nodes, and close the `AudioContext`. */
  dispose(): void {
    this.playbackGeneration++;
    this.isPlaying = false;
    this.stopAllBranchesImmediate();
    if (this.chain) {
      try {
        this.chain.input.disconnect();
        this.chain.output.disconnect();
      } catch {
        // Ignore disconnect errors on already-torn-down graphs.
      }
      this.chain = null;
    }
    if (this.ctx) {
      if (typeof this.ctx.close === 'function' && this.ctx.state !== 'closed') {
        void this.ctx.close().catch(() => undefined);
      }
      this.ctx = null;
    }
    this.buffer = null;
    this.loopRegion = null;
    this.pausedSourceTime = 0;
    this.anchorSourceTime = 0;
    this.anchorContextTime = 0;
    this.workletRegistered = false;
    this.workletRegistrationPromise = null;
    this.soundTouchNodeCtor = null;
  }

  private ensureContextAndChain(): void {
    if (!this.ctx) {
      this.ctx = this.createContext();
    }
    if (!this.chain) {
      this.chain = createEffectChain(this.ctx, true);
      this.chain.output.connect(this.ctx.destination);
      applyParamsToChain(this.chain, this.params, this.abMode === 'A');
    }
  }

  private getEffectiveSpeed(): number {
    return this.abMode === 'A' ? 1.0 : clampSpeed(this.params.speed);
  }

  private shouldUseSoundTouch(): boolean {
    return this.abMode === 'B' && !this.params.linked;
  }

  private async ensureWorkletRegistered(): Promise<boolean> {
    const ctx = this.ctx;
    if (!ctx || !('audioWorklet' in ctx) || !ctx.audioWorklet) {
      return false;
    }
    if (this.workletRegistered) {
      return true;
    }
    if (!this.workletRegistrationPromise) {
      this.workletRegistrationPromise = (async () => {
        try {
          const { SoundTouchNode } = await import('@soundtouchjs/audio-worklet');
          this.soundTouchNodeCtor = SoundTouchNode;
          await SoundTouchNode.register(ctx, soundtouchProcessorUrl);
          if (this.ctx === ctx) {
            this.workletRegistered = true;
            return true;
          }
          return false;
        } catch {
          this.workletRegistrationPromise = null;
          return false;
        }
      })();
    }
    return this.workletRegistrationPromise;
  }

  private reanchorRate(currentPos: number, now: number): void {
    const nextSpeed = this.getEffectiveSpeed();
    this.anchorSourceTime = currentPos;
    this.anchorContextTime = now;
    this.activeSpeed = nextSpeed;

    if (!this.activeBranch) {
      return;
    }
    const { source, workletNode } = this.activeBranch;
    if (typeof source.playbackRate.setValueAtTime === 'function') {
      source.playbackRate.setValueAtTime(nextSpeed, now);
    } else {
      source.playbackRate.value = nextSpeed;
    }
    if (workletNode) {
      const pitchSemis = clampPitch(this.params.pitchSemitones);
      if (typeof workletNode.playbackRate.setValueAtTime === 'function') {
        workletNode.playbackRate.setValueAtTime(nextSpeed, now);
        workletNode.pitch.setValueAtTime(1.0, now);
        workletNode.pitchSemitones.setValueAtTime(pitchSemis, now);
      } else {
        workletNode.playbackRate.value = nextSpeed;
        workletNode.pitch.value = 1.0;
        workletNode.pitchSemitones.value = pitchSemis;
      }
    }
  }

  private startBranchAt(sourceOffset: number, fadeInSeconds: number): void {
    if (!this.ctx || !this.chain || !this.buffer) {
      return;
    }
    const duration = this.getDuration();
    const safeOffset = clampSourceTime(sourceOffset, duration);
    const now = getSafeContextTime(this.ctx);
    const effectiveSpeed = this.getEffectiveSpeed();

    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;
    source.loop = this.loop;
    source.loopStart = this.loop && this.loopRegion ? this.loopRegion.startSec : 0;
    source.loopEnd = this.loop && this.loopRegion ? this.loopRegion.endSec : duration;
    source.playbackRate.value = effectiveSpeed;

    const branchGain = this.ctx.createGain();
    if (
      fadeInSeconds > 0 &&
      typeof branchGain.gain.setValueAtTime === 'function' &&
      typeof branchGain.gain.linearRampToValueAtTime === 'function'
    ) {
      branchGain.gain.setValueAtTime(0, now);
      branchGain.gain.linearRampToValueAtTime(1, now + fadeInSeconds);
    } else {
      branchGain.gain.value = 1;
    }

    let workletNode: SoundTouchNode | null = null;
    if (this.shouldUseSoundTouch() && this.workletRegistered && this.soundTouchNodeCtor) {
      workletNode = new this.soundTouchNodeCtor({
        context: this.ctx,
        outputChannelCount: 2,
      });
      workletNode.playbackRate.value = effectiveSpeed;
      workletNode.pitch.value = 1.0;
      workletNode.pitchSemitones.value = clampPitch(this.params.pitchSemitones);
      source.connect(workletNode);
      workletNode.connect(branchGain);
    } else {
      source.connect(branchGain);
    }
    branchGain.connect(this.chain.input);

    const branch: ActiveBranch = { source, branchGain, workletNode };
    this.activeBranch = branch;
    this.anchorSourceTime = safeOffset;
    this.anchorContextTime = now;
    this.activeSpeed = effectiveSpeed;

    source.onended = () => {
      if (this.activeBranch === branch) {
        this.cleanupBranch(branch);
        this.activeBranch = null;
        if (!this.loop && this.isPlaying) {
          this.isPlaying = false;
          this.pausedSourceTime = this.getDuration();
          this.onEndedCallback?.();
        }
      } else if (this.fadingBranches.has(branch)) {
        this.fadingBranches.delete(branch);
        this.cleanupBranch(branch);
      }
    };

    source.start(0, safeOffset);
  }

  private crossfadeToBranch(sourceOffset: number, rampSeconds: number): void {
    if (!this.ctx || !this.chain || !this.buffer) {
      return;
    }
    const now = getSafeContextTime(this.ctx);
    const oldBranch = this.activeBranch;

    if (oldBranch) {
      this.activeBranch = null;
      this.fadingBranches.add(oldBranch);

      rampAudioParam(oldBranch.branchGain.gain, 0, now, rampSeconds);

      try {
        oldBranch.source.stop(now + rampSeconds + 0.001);
      } catch {
        this.fadingBranches.delete(oldBranch);
        this.cleanupBranch(oldBranch);
      }
    }

    this.startBranchAt(sourceOffset, rampSeconds);
  }

  private stopAllBranchesImmediate(): void {
    if (this.activeBranch) {
      this.stopAndCleanupBranch(this.activeBranch);
      this.activeBranch = null;
    }
    for (const branch of this.fadingBranches) {
      this.stopAndCleanupBranch(branch);
    }
    this.fadingBranches.clear();
  }

  private stopAndCleanupBranch(branch: ActiveBranch): void {
    branch.source.onended = null;
    try {
      branch.source.stop();
    } catch {
      // Ignore stop errors if source has not started or already stopped.
    }
    this.cleanupBranch(branch);
  }

  private cleanupBranch(branch: ActiveBranch): void {
    try {
      branch.source.disconnect();
      branch.workletNode?.disconnect();
      branch.branchGain.disconnect();
    } catch {
      // Ignore disconnect errors on already-disconnected nodes.
    }
  }

  private ensureFrequencyBuffer(size: number): Uint8Array<ArrayBuffer> {
    if (!this.frequencyBuffer || this.frequencyBuffer.length !== size) {
      this.frequencyBuffer = new Uint8Array(new ArrayBuffer(size));
    }
    return this.frequencyBuffer;
  }

  private ensureTimeDomainBuffer(size: number): Uint8Array<ArrayBuffer> {
    if (!this.timeDomainBuffer || this.timeDomainBuffer.length !== size) {
      this.timeDomainBuffer = new Uint8Array(new ArrayBuffer(size));
    }
    return this.timeDomainBuffer;
  }
}

let singletonAudioEngine: HybridAudioEngine | null = null;

/** Lazy singleton accessor shared across `audioStore`, `editorStore`, and `VisualizerCanvas`. */
export function getAudioEngine(): HybridAudioEngine {
  if (!singletonAudioEngine) {
    singletonAudioEngine = new HybridAudioEngine();
  }
  return singletonAudioEngine;
}
