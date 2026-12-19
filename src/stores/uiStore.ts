import { create } from 'zustand';
import type { EditorParams, NavRoute } from '../types/studio';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  message: string;
  variant: ToastVariant;
  createdAt: number;
}

export interface ExportModalOverride {
  buffer: AudioBuffer;
  title: string;
  bypassEditorDsp: boolean;
}

export interface SharedPresetBannerData {
  name: string;
  params: Omit<EditorParams, 'activePresetId'>;
}

export interface UiState {
  activeRoute: NavRoute;
  projectId: string | null;
  projectName: string;
  isExportModalOpen: boolean;
  isMobileMenuOpen: boolean;
  isShortcutsModalOpen: boolean;
  isTheaterMode: boolean;
  exportOverride: ExportModalOverride | null;
  sharedPresetBanner: SharedPresetBannerData | null;
  toasts: ToastMessage[];
  setRoute: (route: NavRoute) => void;
  setProjectId: (projectId: string | null) => void;
  setProjectName: (projectName: string) => void;
  setExportModalOpen: (isOpen: boolean) => void;
  setMobileMenuOpen: (isOpen: boolean) => void;
  setShortcutsModalOpen: (isOpen: boolean) => void;
  setTheaterMode: (isOpen: boolean) => void;
  openExportModalWithOverride: (override: ExportModalOverride) => void;
  setSharedPresetBanner: (data: SharedPresetBannerData | null) => void;
  addToast: (message: string, variant?: ToastVariant) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

function createToastId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Global UI navigation, active project header metadata, modal state, and toast queue. */
export const useUiStore = create<UiState>()((set) => ({
  activeRoute: 'dashboard',
  projectId: null,
  projectName: 'Untitled Project',
  isExportModalOpen: false,
  isMobileMenuOpen: false,
  isShortcutsModalOpen: false,
  isTheaterMode: false,
  exportOverride: null,
  sharedPresetBanner: null,
  toasts: [],

  setRoute: (activeRoute) =>
    set((state) => ({
      activeRoute,
      isTheaterMode: activeRoute === 'editor' ? state.isTheaterMode : false,
    })),

  setProjectId: (projectId) => set({ projectId }),

  setProjectName: (projectName) => set({ projectName }),

  setExportModalOpen: (isExportModalOpen) =>
    set((state) => ({
      isExportModalOpen,
      exportOverride: isExportModalOpen ? state.exportOverride : null,
    })),

  setMobileMenuOpen: (isMobileMenuOpen) => set({ isMobileMenuOpen }),

  setShortcutsModalOpen: (isShortcutsModalOpen) => set({ isShortcutsModalOpen }),

  setTheaterMode: (isTheaterMode) => set({ isTheaterMode }),

  openExportModalWithOverride: (exportOverride) =>
    set({
      exportOverride,
      isExportModalOpen: true,
    }),

  setSharedPresetBanner: (sharedPresetBanner) => set({ sharedPresetBanner }),

  addToast: (message, variant = 'info') => {
    const id = createToastId();
    const toast: ToastMessage = {
      id,
      message,
      variant,
      createdAt: Date.now(),
    };
    set((state) => ({ toasts: [...state.toasts, toast] }));
    return id;
  },

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.id !== id),
    })),

  clearToasts: () => set({ toasts: [] }),
}));
