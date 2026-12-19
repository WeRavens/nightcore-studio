import type { DetectedMusicalKey } from '../types/studio';
import { detectBpmFromPcm } from './bpmDetector';
import { detectMusicalKeyFromPcm } from './keyDetector';

export interface BpmWorkerRequest {
  monoSamples: Float32Array;
  sampleRate: number;
}

export interface BpmWorkerResponse {
  bpm: number | null;
  musicalKey: DetectedMusicalKey | null;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<BpmWorkerRequest>) => void) | null;
  postMessage: (message: BpmWorkerResponse) => void;
}

/** Handle a BPM & Key worker payload directly (usable in both Worker scope and tests). */
export function processBpmWorkerRequest(request: BpmWorkerRequest): BpmWorkerResponse {
  const bpm = detectBpmFromPcm(request.monoSamples, request.sampleRate);
  const musicalKey = detectMusicalKeyFromPcm(request.monoSamples, request.sampleRate);
  return { bpm, musicalKey };
}

if (typeof window === 'undefined' && typeof self !== 'undefined') {
  const workerSelf = self as unknown as WorkerScope;
  workerSelf.onmessage = (event: MessageEvent<BpmWorkerRequest>) => {
    workerSelf.postMessage(processBpmWorkerRequest(event.data));
  };
}
