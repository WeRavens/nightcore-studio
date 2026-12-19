import { lazy, Suspense, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { decodeShareablePreset } from './audio/presetShare';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { PwaUpdateBanner } from './components/common/PwaUpdateBanner';
import { SharedPresetBanner } from './components/common/SharedPresetBanner';
import { ToastContainer } from './components/common/ToastContainer';
import { StudioShell } from './components/layout/StudioShell';
import { initMobileLifecycle } from './platform/mobileLifecycle';
import { registerTrackEndedListener } from './stores/audioStore';
import { useDeviceMusicStore } from './stores/deviceMusicStore';
import { useEditorStore } from './stores/editorStore';
import { useLibraryStore } from './stores/libraryStore';
import { useUiStore } from './stores/uiStore';
import type { NavRoute } from './types/studio';
import { DashboardView } from './views/DashboardView';
import { EditorView } from './views/EditorView';

const DeviceMusicView = lazy(() =>
  import('./views/DeviceMusicView').then((m) => ({ default: m.DeviceMusicView })),
);
const VideoMakerView = lazy(() =>
  import('./views/VideoMakerView').then((m) => ({ default: m.VideoMakerView })),
);
const AudioToolsView = lazy(() =>
  import('./views/AudioToolsView').then((m) => ({ default: m.AudioToolsView })),
);
const ProjectsView = lazy(() =>
  import('./views/ProjectsView').then((m) => ({ default: m.ProjectsView })),
);
const LibraryView = lazy(() =>
  import('./views/LibraryView').then((m) => ({ default: m.LibraryView })),
);
const PresetsView = lazy(() =>
  import('./views/PresetsView').then((m) => ({ default: m.PresetsView })),
);
const ExportAudioModal = lazy(() =>
  import('./components/export/ExportAudioModal').then((m) => ({
    default: m.ExportAudioModal,
  })),
);
const KeyboardShortcutsModal = lazy(() =>
  import('./components/common/KeyboardShortcutsModal').then((m) => ({
    default: m.KeyboardShortcutsModal,
  })),
);
const TheaterVisualizerModal = lazy(() =>
  import('./components/visualizer/TheaterVisualizerModal').then((m) => ({
    default: m.TheaterVisualizerModal,
  })),
);

function ViewLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[320px] items-center justify-center rounded-2xl border border-[rgba(56,189,248,0.14)] bg-[#0B1222] p-8"
    >
      <div className="flex items-center gap-3 text-sm text-[#94A3B8]">
        <Loader2 className="h-5 w-5 animate-spin text-[#22D3EE]" />
        <span>Loading studio module…</span>
      </div>
    </div>
  );
}

function renderActiveView(route: NavRoute) {
  switch (route) {
    case 'dashboard':
      return <DashboardView />;
    case 'device-music':
      return <DeviceMusicView />;
    case 'editor':
      return <EditorView />;
    case 'video-maker':
      return <VideoMakerView />;
    case 'projects':
      return <ProjectsView />;
    case 'library':
      return <LibraryView />;
    case 'presets':
      return <PresetsView />;
    case 'audio-tools':
      return <AudioToolsView />;
  }
}

/**
 * Root NIGHTCORE STUDIO single-page application assembling navigation shell,
 * all 7 studio views, audio export modal, global toasts, and error boundary.
 */
export function App() {
  const activeRoute = useUiStore((state) => state.activeRoute);
  const isExportModalOpen = useUiStore((state) => state.isExportModalOpen);
  const isShortcutsModalOpen = useUiStore((state) => state.isShortcutsModalOpen);
  const isTheaterMode = useUiStore((state) => state.isTheaterMode);

  useEffect(() => initMobileLifecycle(), []);

  useEffect(() => {
    return registerTrackEndedListener(() => {
      const dm = useDeviceMusicStore.getState();
      if (dm.autoPlayNext && !dm.loadingTrackId && dm.activeTrackId && dm.tracks.length > 1) {
        void dm.playNextTrack();
      }
    });
  }, []);

  useEffect(() => {
    const rawPreset = new URLSearchParams(window.location.search).get('preset');
    if (rawPreset !== null) {
      const ui = useUiStore.getState();
      const decoded = decodeShareablePreset(rawPreset);
      if (decoded) {
        useEditorStore.getState().setParams({
          ...decoded.params,
          eqBands: [...decoded.params.eqBands] as [
            number,
            number,
            number,
            number,
            number,
          ],
          activePresetId: null,
        });
        ui.setSharedPresetBanner(decoded);
        ui.setRoute('editor');
        ui.addToast(`Loaded shared preset "${decoded.name}".`, 'success');
      } else {
        ui.addToast('Invalid or corrupted shared preset link.', 'warning');
      }

      const url = new URL(window.location.href);
      url.searchParams.delete('preset');
      const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', cleanUrl);
    }
  }, []);

  useEffect(() => {
    void useLibraryStore
      .getState()
      .refreshAll()
      .catch((error) => {
        console.error('Failed to hydrate IndexedDB studio library:', error);
        useUiStore
          .getState()
          .addToast(
            'Unable to load local IndexedDB storage. Projects may not persist in this browser context.',
            'warning',
          );
      });
  }, []);

  return (
    <ErrorBoundary>
      <StudioShell>
        <Suspense fallback={<ViewLoadingFallback />}>
          {renderActiveView(activeRoute)}
        </Suspense>
      </StudioShell>
      {isExportModalOpen && (
        <Suspense fallback={null}>
          <ExportAudioModal />
        </Suspense>
      )}
      {isTheaterMode && (
        <Suspense fallback={null}>
          <TheaterVisualizerModal />
        </Suspense>
      )}
      {isShortcutsModalOpen && (
        <Suspense fallback={null}>
          <KeyboardShortcutsModal />
        </Suspense>
      )}
      <SharedPresetBanner />
      <PwaUpdateBanner />
      <ToastContainer />
    </ErrorBoundary>
  );
}

export default App;
