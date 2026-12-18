declare module 'soundtouchjs' {
  export interface AudioSource {
    extract(target: Float32Array, numFrames?: number, position?: number): number;
  }

  export class FifoSampleBuffer {
    readonly frameCount: number;
    readonly position: number;
    readonly vector: Float32Array;
    clear(): void;
    put(numFrames: number): void;
    putSamples(samples: Float32Array, position?: number, numFrames?: number): void;
    putBuffer(buffer: FifoSampleBuffer, position?: number, numFrames?: number): void;
    receive(numFrames?: number): void;
    receiveSamples(output: Float32Array, numFrames?: number): void;
    extract(output: Float32Array, position?: number, numFrames?: number): void;
  }

  export abstract class AbstractFifoSamplePipe {
    constructor(createBuffers?: boolean);
    inputBuffer: FifoSampleBuffer;
    outputBuffer: FifoSampleBuffer;
    clear(): void;
    abstract process(): void;
  }

  export class RateTransposer extends AbstractFifoSamplePipe {
    rate: number;
    process(): void;
  }

  export class Stretch extends AbstractFifoSamplePipe {
    tempo: number;
    process(): void;
  }

  export class FilterSupport {
    constructor(pipe: AbstractFifoSamplePipe | SoundTouch);
    readonly pipe: AbstractFifoSamplePipe | SoundTouch;
    readonly inputBuffer: FifoSampleBuffer;
    readonly outputBuffer: FifoSampleBuffer;
    fillOutputBuffer(numFrames?: number): void;
    clear(): void;
  }

  export class SimpleFilter extends FilterSupport {
    constructor(
      sourceSound: AudioSource,
      pipe: AbstractFifoSamplePipe | SoundTouch,
      callback?: () => void
    );
    position: number;
    sourcePosition: number;
    extract(target: Float32Array, numFrames?: number): number;
    onEnd(): void;
    clear(): void;
  }

  export class SoundTouch {
    rate: number;
    rateChange: number;
    tempo: number;
    tempoChange: number;
    pitch: number;
    pitchOctaves: number;
    pitchSemitones: number;
    readonly inputBuffer: FifoSampleBuffer;
    readonly outputBuffer: FifoSampleBuffer;
    clear(): void;
    clone(): SoundTouch;
    process(): void;
  }

  export class WebAudioBufferSource implements AudioSource {
    constructor(buffer: AudioBuffer);
    readonly buffer: AudioBuffer;
    readonly dualChannel: boolean;
    position: number;
    extract(target: Float32Array, numFrames?: number, position?: number): number;
  }

  export function getWebAudioNode(
    context: BaseAudioContext,
    filter: SimpleFilter,
    sourcePositionCallback?: (sourcePosition: number) => void,
    bufferSize?: number
  ): ScriptProcessorNode;

  export class PitchShifter {
    constructor(
      context: BaseAudioContext,
      buffer: AudioBuffer,
      bufferSize?: number,
      onEnd?: () => void
    );
    readonly node: ScriptProcessorNode;
    readonly formattedDuration: string;
    readonly formattedTimePlayed: string;
    percentagePlayed: number;
    pitch: number;
    pitchSemitones: number;
    rate: number;
    tempo: number;
    connect(toNode: AudioNode): void;
    disconnect(): void;
    on(eventName: string, cb: (detail: unknown) => void): void;
    off(eventName?: string | null): void;
  }
}
