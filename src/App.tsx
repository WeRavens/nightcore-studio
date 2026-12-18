import { useEffect } from 'react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { PwaUpdateBanner } from './components/common/PwaUpdateBanner';
import { ToastContainer } from './components/common/ToastContainer';
import { ExportAudioModal } from './components/export/ExportAudioModal';
import { StudioShell } from './components/layout/StudioShell';
import { useLibraryStore } from './stores/libraryStore';
import { useUiStore } from './stores/uiStore';
import type { NavRoute } from './types/studio';
import { AudioToolsView } from './views/AudioToolsView';
import { DashboardView } from './views/DashboardView';
import { EditorView } from './views/EditorView';
import { LibraryView } from './views/LibraryView';
import { PresetsView } from './views/PresetsView';
import { ProjectsView } from './views/ProjectsView';
import { VideoMakerView } from './views/VideoMakerView';

function renderActiveView(route: NavRoute) {
  switch (route) {
    case 'dashboard':
      return <DashboardView />;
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
      <StudioShell>{renderActiveView(activeRoute)}</StudioShell>
      {isExportModalOpen && <ExportAudioModal />}
      <PwaUpdateBanner />
      <ToastContainer />
    </ErrorBoundary>
  );
}

export default App;
