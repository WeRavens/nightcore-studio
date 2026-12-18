import { registerSW } from 'virtual:pwa-register';

export interface PwaRegistrationCallbacks {
  onNeedRefresh?: () => void;
  onOfflineReady?: () => void;
}

export type PwaUpdateFn = (reloadPage?: boolean) => Promise<void>;
export type PwaRegistrar = (callbacks: PwaRegistrationCallbacks) => PwaUpdateFn;

/**
 * Registers the Workbox service worker in prompt mode when supported by the browser.
 */
export const registerPwa: PwaRegistrar = (callbacks) => {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return async () => {};
  }

  return registerSW({
    immediate: true,
    onNeedRefresh: callbacks.onNeedRefresh,
    onOfflineReady: callbacks.onOfflineReady,
  });
};
