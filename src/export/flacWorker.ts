import {
  encodeFlacToArrayBuffer,
  type FlacWorkerRequest,
  type FlacWorkerResponse,
} from './flacEncoder';

interface WorkerScope {
  onmessage: ((event: MessageEvent<FlacWorkerRequest>) => void) | null;
  postMessage: (message: FlacWorkerResponse, transfer?: Transferable[]) => void;
}

if (
  typeof window === 'undefined' &&
  typeof self !== 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function'
) {
  const workerSelf = self as unknown as WorkerScope;
  workerSelf.onmessage = (event: MessageEvent<FlacWorkerRequest>) => {
    try {
      const { left, right, sampleRate } = event.data;
      const channels = right ? [left, right] : [left];
      const buffer = encodeFlacToArrayBuffer(channels, sampleRate, (progress) => {
        if (progress < 1) {
          workerSelf.postMessage({ type: 'progress', progress });
        }
      });
      workerSelf.postMessage({ type: 'done', buffer }, [buffer]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'FLAC encoding failed in worker.';
      workerSelf.postMessage({ type: 'error', message });
    }
  };
}
