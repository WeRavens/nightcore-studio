// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as engineModule from '../../audio/hybridAudioEngine';
import { linearToDb } from '../../audio/hybridAudioEngine';
import { useAudioStore } from '../../stores/audioStore';
import { MasterOutputMeter } from './MasterOutputMeter';

describe('MasterOutputMeter & linearToDb', () => {
  beforeEach(() => {
    useAudioStore.setState({ isPlaying: false });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('converts linear amplitude accurately to dBFS with floor clamping', () => {
    expect(linearToDb(0)).toBe(-60);
    expect(linearToDb(-1)).toBe(-60);
    expect(linearToDb(1)).toBeCloseTo(0, 3);
    expect(linearToDb(0.5)).toBeCloseTo(-6.02, 1);
  });

  it('displays -∞ dB when idle and live Peak/RMS with CLIP badge when playing hot', () => {
    const { rerender } = render(<MasterOutputMeter />);
    expect(screen.getByRole('meter', { name: /master stereo output level/i })).toBeInTheDocument();
    expect(screen.getAllByText('-∞ dB')).toHaveLength(2);
    expect(screen.queryByTestId('meter-clip-badge')).not.toBeInTheDocument();

    const mockEngine = {
      getOutputLevels: vi.fn(() => ({
        leftPeakDb: -0.2,
        rightPeakDb: -3.4,
        rmsDb: -8.5,
        clipping: true,
      })),
    } as unknown as engineModule.HybridAudioEngine;
    vi.spyOn(engineModule, 'getAudioEngine').mockReturnValue(mockEngine);
    let called = false;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      if (!called) {
        called = true;
        cb(100);
      }
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    useAudioStore.setState({ isPlaying: true });
    rerender(<MasterOutputMeter />);

    expect(screen.getByTestId('meter-clip-badge')).toHaveTextContent('CLIP');
    expect(screen.getByText('-0.2 dB')).toBeInTheDocument();
    expect(screen.getByText('-8.5 dB')).toBeInTheDocument();

    vi.unstubAllGlobals();
  });
});
