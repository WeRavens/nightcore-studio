// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAudioStore } from '../../stores/audioStore';
import { useEditorStore } from '../../stores/editorStore';
import { useUiStore } from '../../stores/uiStore';
import { useVisualizerStore } from '../../stores/visualizerStore';
import { TheaterVisualizerModal } from './TheaterVisualizerModal';

describe('TheaterVisualizerModal', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    useEditorStore.getState().resetAll();
    useEditorStore.getState().setSpeed(1.25);
    useVisualizerStore.getState().resetConfig();
    useUiStore.setState({
      activeRoute: 'editor',
      projectName: 'Nightcore Anthem',
      isExportModalOpen: false,
      isShortcutsModalOpen: false,
      isTheaterMode: true,
      isMobileMenuOpen: false,
    });
    useAudioStore.setState({
      buffer: null,
      fileName: 'Starlight.mp3',
      originalBpm: 120,
      isPlaying: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders stage controls, switches visualizer mode & particle effect, and toggles A/B', () => {
    render(<TheaterVisualizerModal />);

    expect(screen.getByRole('dialog', { name: /theater visualizer mode/i })).toBeInTheDocument();
    expect(screen.getByText('Starlight.mp3')).toBeInTheDocument();
    expect(screen.getByText(/150 BPM/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^circular$/i }));
    expect(useVisualizerStore.getState().config.mode).toBe('circular');

    const rainBtn = screen.getByRole('button', { name: /^rain$/i });
    fireEvent.click(rainBtn);
    expect(rainBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /toggle a\/b comparison/i }));
    expect(useEditorStore.getState().abMode).toBe('A');
  });

  it('closes on Escape and F keys even when Fullscreen API is unavailable', () => {
    render(<TheaterVisualizerModal />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useUiStore.getState().isTheaterMode).toBe(false);

    act(() => {
      useUiStore.getState().setTheaterMode(true);
    });
    fireEvent.keyDown(window, { key: 'f' });
    expect(useUiStore.getState().isTheaterMode).toBe(false);
  });

  it('auto-hides HUD while playing and reveals it again on mouse move', () => {
    vi.useFakeTimers();
    useAudioStore.setState({ isPlaying: true });

    render(<TheaterVisualizerModal />);
    const topHud = screen.getByTestId('theater-hud-top');
    expect(topHud.className).toContain('opacity-100');

    act(() => {
      vi.advanceTimersByTime(3100);
    });
    expect(topHud.className).toContain('opacity-0');

    fireEvent.mouseMove(screen.getByRole('dialog', { name: /theater visualizer mode/i }));
    expect(topHud.className).toContain('opacity-100');

    vi.useRealTimers();
  });
});
