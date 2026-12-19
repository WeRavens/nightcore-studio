import { useEffect, type ReactNode } from 'react';
import { useUiStore } from '../../stores/uiStore';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';

export interface StudioShellProps {
  children: ReactNode;
  className?: string;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  const el = target as HTMLElement;
  const tag = el.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

/**
 * Primary NIGHTCORE STUDIO application frame combining the left navigation Sidebar,
 * sticky TopHeader context bar, and scrollable workspace main container.
 */
export function StudioShell({ children, className = '' }: StudioShellProps) {
  const isMobileMenuOpen = useUiStore((state) => state.isMobileMenuOpen);
  const setMobileMenuOpen = useUiStore((state) => state.setMobileMenuOpen);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const ui = useUiStore.getState();

      if (event.key === 'Escape') {
        if (ui.isMobileMenuOpen && !ui.isExportModalOpen && !ui.isShortcutsModalOpen && !ui.isTheaterMode) {
          setMobileMenuOpen(false);
        }
        return;
      }

      if (
        event.key === '?' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.repeat &&
        !ui.isExportModalOpen &&
        !isEditableTarget(event.target) &&
        !isEditableTarget(typeof document !== 'undefined' ? document.activeElement : null)
      ) {
        event.preventDefault();
        ui.setShortcutsModalOpen(!ui.isShortcutsModalOpen);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setMobileMenuOpen]);

  return (
    <div className={`flex min-h-screen bg-[#050811] text-[#F1F5F9] ${className}`}>
      <Sidebar
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopHeader onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
