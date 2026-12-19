import { useEffect, type ReactNode } from 'react';
import { useUiStore } from '../../stores/uiStore';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';

export interface StudioShellProps {
  children: ReactNode;
  className?: string;
}

/**
 * Primary NIGHTCORE STUDIO application frame combining the left navigation Sidebar,
 * sticky TopHeader context bar, and scrollable workspace main container.
 */
export function StudioShell({ children, className = '' }: StudioShellProps) {
  const isMobileMenuOpen = useUiStore((state) => state.isMobileMenuOpen);
  const setMobileMenuOpen = useUiStore((state) => state.setMobileMenuOpen);

  useEffect(() => {
    if (!isMobileMenuOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileMenuOpen, setMobileMenuOpen]);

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
