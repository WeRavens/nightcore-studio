import { detectBpmFromPcm } from './bpmDetector';

export interface BpmWorkerRequest {
  monoSamples: Float32Array;
  sampleRate: number;
}

export interface BpmWorkerResponse {
  bpm: number | null;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<BpmWorkerRequest>) => void) | null;
  postMessage: (message: BpmWorkerResponse) => void;
}

/** Handle a BPM worker payload directly (usable in both Worker scope and tests). */
export function processBpmWorkerRequest(request: BpmWorkerRequest): BpmWorkerResponse {
  const bpm = detectBpmFromPcm(request.monoSamples, request.sampleRate);
  return { bpm };
}

if (typeof window === 'undefined' && typeof self !== 'undefined') {
  const workerSelf = self as unknown as WorkerScope;
  workerSelf.onmessage = (event: MessageEvent<BpmWorkerRequest>) => {
    workerSelf.postMessage(processBpmWorkerRequest(event.data));
  };
}
