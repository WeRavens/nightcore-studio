// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WaveformTimeline } from '../components/visualizer/WaveformTimeline';
import { useAudioStore } from '../stores/audioStore';
import { useEditorStore } from '../stores/editorStore';

describe('A-B Loop Region Markers', () => {
  beforeEach(() => {
    useEditorStore.getState().resetAll();
    useAudioStore.setState({
      buffer: null,
      duration: 120,
      currentTime: 20,
      isPlaying: false,
      isLooping: false,
      loopRegion: null,
      loopMarkerA: null,
      peaks: new Float32Array([0.4, 0.7, 0.5, 0.8]),
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('sets markers A and B, auto-orders reversed markers, enables loop, and clears cleanly', () => {
    render(<WaveformTimeline />);

    const setA = screen.getByRole('button', { name: /set loop point a/i });
    const setB = screen.getByRole('button', { name: /set loop point b/i });

    fireEvent.click(setA);
    expect(useAudioStore.getState().loopMarkerA).toBe(20);
    expect(useAudioStore.getState().loopRegion).toBeNull();
    expect(screen.getByTestId('waveform-marker-a')).toBeInTheDocument();

    act(() => {
      useAudioStore.setState({ currentTime: 45 });
    });
    fireEvent.click(setB);
    expect(useAudioStore.getState().loopRegion).toEqual({ startSec: 20, endSec: 45 });
    expect(useAudioStore.getState().isLooping).toBe(true);
    expect(screen.getByTestId('waveform-loop-region')).toBeInTheDocument();

    // Clear removes both markers
    fireEvent.click(screen.getByRole('button', { name: /clear a-b loop/i }));
    expect(useAudioStore.getState().loopRegion).toBeNull();
    expect(useAudioStore.getState().loopMarkerA).toBeNull();

    // Reversed order auto-swaps startSec / endSec
    act(() => {
      useAudioStore.getState().setLoopMarkerA(60);
      useAudioStore.getState().setLoopMarkerB(30);
    });
    expect(useAudioStore.getState().loopRegion).toEqual({ startSec: 30, endSec: 60 });
  });
});
