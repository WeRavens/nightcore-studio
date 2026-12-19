import {
  AudioWaveform,
  Disc3,
  Film,
  FolderOpen,
  HardDrive,
  Headphones,
  LayoutDashboard,
  Sliders,
  Sparkles,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { isCapacitorNative, isTauriRuntime, openExternalUrl } from '../../platform/nativeBridge';
import { useDeviceMusicStore } from '../../stores/deviceMusicStore';
import { useLibraryStore } from '../../stores/libraryStore';
import { useUiStore } from '../../stores/uiStore';
import type { NavRoute } from '../../types/studio';
import { formatBytes } from './studioFormatters';

export interface SidebarProps {
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
  className?: string;
}

interface NavItemConfig {
  route: NavRoute;
  label: string;
  icon: LucideIcon;
  badge?: string;
}

const NAV_ITEMS: ReadonlyArray<NavItemConfig> = [
  { route: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { route: 'device-music', label: 'Device Music', icon: Headphones },
  { route: 'editor', label: 'Nightcore Editor', icon: Sliders },
  { route: 'video-maker', label: 'Video Maker', icon: Film },
  { route: 'projects', label: 'My Projects', icon: FolderOpen },
  { route: 'library', label: 'My Library', icon: Disc3 },
  { route: 'presets', label: 'Presets', icon: Sparkles },
  { route: 'audio-tools', label: 'Audio Tools', icon: Wrench },
];

/**
 * Left studio navigation sidebar with brand identity, all 7 studio routes,
 * and an IndexedDB local storage capacity meter in the footer.
 */
export function Sidebar({
  isMobileOpen = false,
  onCloseMobile,
  className = '',
}: SidebarProps) {
  const activeRoute = useUiStore((state) => state.activeRoute);
  const setRoute = useUiStore((state) => state.setRoute);
  const storageUsage = useLibraryStore((state) => state.storageUsage);
  const projectsCount = useLibraryStore((state) => state.projects.length);
  const libraryCount = useLibraryStore((state) => state.libraryItems.length);
  const deviceTracksCount = useDeviceMusicStore((state) => state.tracks.length);

  const { usedBytes, quotaBytes } = storageUsage;
  const isNative = isTauriRuntime() || isCapacitorNative();
  const usagePercent =
    quotaBytes > 0
      ? Math.min(100, Math.max(0, Math.round((usedBytes / quotaBytes) * 100)))
      : 0;
  const isNearQuota = quotaBytes > 0 && usagePercent >= 85;

  const handleNavigate = (route: NavRoute) => {
    setRoute(route);
    onCloseMobile?.();
  };

  return (
    <>
      {isMobileOpen && (
        <div
          aria-hidden="true"
          onClick={onCloseMobile}
          className="fixed inset-0 z-30 bg-[#050811]/75 backdrop-blur-xs lg:hidden"
        />
      )}

      <aside
        aria-label="Studio sidebar"
        className={`safe-area-sidebar fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-[rgba(56,189,248,0.14)] bg-[#0B1222] text-[#F1F5F9] transition-transform duration-200 ease-out lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          isMobileOpen
            ? 'visible translate-x-0 shadow-[0_0_40px_rgba(5,8,17,0.85)]'
            : 'invisible -translate-x-full lg:visible'
        } ${className}`}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-[rgba(56,189,248,0.14)] px-5 py-4">
          <button
            type="button"
            onClick={() => handleNavigate('dashboard')}
            className="flex items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#06B6D4] text-[#F1F5F9] shadow-[0_0_20px_rgba(37,99,235,0.45)]">
              <AudioWaveform className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display truncate text-sm font-bold tracking-wider text-[#F1F5F9]">
                NIGHTCORE STUDIO
              </div>
              <div className="truncate text-[11px] text-[#94A3B8]">
                Audio Transformation
              </div>
            </div>
          </button>

          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#94A3B8] transition hover:border-[rgba(56,189,248,0.14)] hover:bg-[#111B30] hover:text-[#F1F5F9] lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav aria-label="Studio navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.route;
            const count =
              item.route === 'projects'
                ? projectsCount
                : item.route === 'library'
                  ? libraryCount
                  : item.route === 'device-music'
                    ? deviceTracksCount
                    : 0;

            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNavigate(item.route)}
                aria-current={isActive ? 'page' : undefined}
                className={`group flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE] ${
                  isActive
                    ? 'border-[#22D3EE]/40 bg-[#2563EB]/15 text-[#F1F5F9] shadow-[0_0_18px_rgba(37,99,235,0.2)]'
                    : 'border-transparent text-[#94A3B8] hover:border-[rgba(56,189,248,0.14)] hover:bg-[#111B30] hover:text-[#F1F5F9]'
                }`}
              >
                <span className="flex items-center gap-3 truncate">
                  <Icon
                    className={`h-4 w-4 shrink-0 transition ${
                      isActive
                        ? 'text-[#22D3EE]'
                        : 'text-[#94A3B8] group-hover:text-[#3B82F6]'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>

                {item.badge ? (
                  <span className="rounded-full border border-[#22D3EE]/35 bg-[#06B6D4]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#22D3EE]">
                    {item.badge}
                  </span>
                ) : count > 0 ? (
                  <span className="font-mono-tech rounded-md bg-[#111B30] px-1.5 py-0.5 text-[11px] text-[#94A3B8]">
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Footer Storage Capacity Meter */}
        <div className="border-t border-[rgba(56,189,248,0.14)] p-4">
          <div className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#111B30] p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-[#F1F5F9]">
                <HardDrive className="h-3.5 w-3.5 text-[#22D3EE]" />
                <span>Local Storage</span>
              </span>
              {quotaBytes > 0 && (
                <span
                  className={`font-mono-tech text-[11px] font-semibold ${
                    isNearQuota ? 'text-amber-300' : 'text-[#22D3EE]'
                  }`}
                >
                  {usagePercent}%
                </span>
              )}
            </div>

            <div
              role="progressbar"
              aria-label="Local storage usage"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={quotaBytes > 0 ? usagePercent : 0}
              className="h-1.5 w-full overflow-hidden rounded-full bg-[#050811]"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isNearQuota
                    ? 'bg-gradient-to-r from-amber-500 to-red-400'
                    : 'bg-gradient-to-r from-[#2563EB] to-[#22D3EE]'
                }`}
                style={{ width: `${quotaBytes > 0 ? Math.max(usagePercent, usedBytes > 0 ? 3 : 0) : 0}%` }}
              />
            </div>

            <div className="font-mono-tech mt-2 flex items-center justify-between text-[11px] text-[#94A3B8]">
              <span>{formatBytes(usedBytes)}</span>
              <span>{quotaBytes > 0 ? `of ${formatBytes(quotaBytes)}` : 'IndexedDB'}</span>
            </div>
          </div>

          <div className="mt-2.5 flex justify-center">
            <a
              href={isNative ? 'https://nightcore.weravens.com/privacy.html' : '/privacy.html'}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => {
                if (isTauriRuntime()) {
                  event.preventDefault();
                  void openExternalUrl('https://nightcore.weravens.com/privacy.html').catch(() => {
                    window.open(
                      'https://nightcore.weravens.com/privacy.html',
                      '_blank',
                      'noopener,noreferrer',
                    );
                  });
                }
              }}
              className="text-[11px] font-medium text-[#94A3B8] transition hover:text-[#22D3EE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]"
            >
              Privacy Policy
            </a>
          </div>
        </div>
      </aside>
    </>
  );
}
