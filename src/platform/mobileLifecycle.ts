import type { PluginListenerHandle } from '@capacitor/core';
import { useUiStore } from '../stores/uiStore';
import { isCapacitorNative } from './nativeBridge';

/**
 * Configures native Capacitor status bar styling and Android hardware back-button
 * navigation. Returns a cleanup function that safely cancels pending registration.
 */
export function initMobileLifecycle(): () => void {
  if (!isCapacitorNative()) {
    return () => {};
  }

  let disposed = false;
  let backButtonHandle: PluginListenerHandle | null = null;

  void import('@capacitor/status-bar')
    .then(async ({ StatusBar, Style }) => {
      if (disposed) {
        return;
      }
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.setBackgroundColor({ color: '#050811' });
    })
    .catch(() => {
      // Safe no-op on Android 15+ edge-to-edge or partial WebView environments.
    });

  void import('@capacitor/app')
    .then(async ({ App }) => {
      if (disposed) {
        return;
      }
      const handle = await App.addListener('backButton', () => {
        const ui = useUiStore.getState();
        if (ui.isExportModalOpen) {
          ui.setExportModalOpen(false);
        } else if (ui.isShortcutsModalOpen) {
          ui.setShortcutsModalOpen(false);
        } else if (ui.isTheaterMode) {
          ui.setTheaterMode(false);
        } else if (ui.isMobileMenuOpen) {
          ui.setMobileMenuOpen(false);
        } else if (ui.activeRoute !== 'dashboard') {
          ui.setRoute('dashboard');
        } else {
          void App.exitApp();
        }
      });

      if (disposed) {
        await handle.remove();
        return;
      }
      backButtonHandle = handle;
    })
    .catch(() => {
      // Safe no-op if the App plugin cannot bind in a non-standard host.
    });

  return () => {
    disposed = true;
    const handle = backButtonHandle;
    backButtonHandle = null;
    if (handle) {
      void handle.remove().catch(() => {});
    }
  };
}
