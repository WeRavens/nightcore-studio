// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoreTransformDeck } from '../components/editor/CoreTransformDeck';
import { useAudioStore } from '../stores/audioStore';
import { useEditorStore } from '../stores/editorStore';
import { clampManualBpm, computeTapTempoBpm } from './tapTempo';

describe('tapTempo & BPM controls', () => {
  beforeEach(() => {
    useEditorStore.getState().resetAll();
    useAudioStore.setState({
      originalBpm: 120,
      originalDetectedBpm: 120,
      isBpmDetecting: false,
      isBpmManual: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('computes BPM from steady taps, resets on >2.5s gap, and clamps bounds', () => {
    expect(computeTapTempoBpm([])).toBeNull();
    expect(computeTapTempoBpm([1000])).toBeNull();
    expect(computeTapTempoBpm([0, 500, 1000, 1500])).toBe(120);
    // Gap of 4000ms resets sequence to the last 2 taps (400ms apart -> 150 BPM)
    expect(computeTapTempoBpm([0, 500, 4500, 4900])).toBe(150);
    expect(clampManualBpm(10)).toBe(40);
    expect(clampManualBpm(400)).toBe(240);
  });

  it('supports ÷2, ×2, Tap, and Reset in CoreTransformDeck', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);

    render(<CoreTransformDeck />);

    fireEvent.click(screen.getByRole('button', { name: /halve bpm/i }));
    expect(useAudioStore.getState().originalBpm).toBe(60);
    expect(useAudioStore.getState().isBpmManual).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /double bpm/i }));
    expect(useAudioStore.getState().originalBpm).toBe(120);

    fireEvent.click(screen.getByRole('button', { name: /reset detected bpm/i }));
    expect(useAudioStore.getState().isBpmManual).toBe(false);
    expect(useAudioStore.getState().originalBpm).toBe(120);

    const tapBtn = screen.getByRole('button', { name: /tap tempo/i });
    fireEvent.click(tapBtn);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.click(tapBtn);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.click(tapBtn);
    expect(useAudioStore.getState().originalBpm).toBe(150);
    expect(useAudioStore.getState().isBpmManual).toBe(true);
  });
});
