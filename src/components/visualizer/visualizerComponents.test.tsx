// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as hybridAudioEngineModule from '../../audio/hybridAudioEngine';
import { useAudioStore } from '../../stores/audioStore';
import { useEditorStore } from '../../stores/editorStore';
import { useVisualizerStore } from '../../stores/visualizerStore';
import { VisualizerCanvas } from './VisualizerCanvas';
import { WaveformTimeline } from './WaveformTimeline';

describe('VisualizerCanvas & WaveformTimeline', () => {
  beforeEach(() => {
    useEditorStore.getState().resetAll();
    useVisualizerStore.getState().resetConfig();
    useAudioStore.setState({
      buffer: null,
      audioBlob: null,
      fileName: null,
      duration: 0,
      originalBpm: null,
      isBpmDetecting: false,
      isPlaying: false,
      isLooping: false,
      currentTime: 0,
      peaks: new Float32Array(0),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('VisualizerCanvas renders canvas and pulls live FFT & time-domain data on animation frames', () => {
    const freq = new Uint8Array(1024).fill(100);
    const wave = new Uint8Array(2048).fill(128);
    const mockEngine = {
      getFrequencyData: vi.fn(() => freq),
      getTimeDomainData: vi.fn(() => wave),
    } as unknown as hybridAudioEngineModule.HybridAudioEngine;
    vi.spyOn(hybridAudioEngineModule, 'getAudioEngine').mockReturnValue(mockEngine);

    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      rect: vi.fn(),
      roundRect: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
      setLineDash: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillStyle: '#000000',
      strokeStyle: '#000000',
      shadowColor: 'rgba(0,0,0,0)',
      filter: 'none',
      globalAlpha: 1,
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      shadowBlur: 0,
      font: '16px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);

    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      }),
    );
    const cancelSpy = vi.fn();
    vi.stubGlobal('cancelAnimationFrame', cancelSpy);

    const { unmount } = render(
      <VisualizerCanvas title="Demo Song" subtitle="1.25x" textPosition="bottom" />,
    );

    const canvas = screen.getByLabelText('Audio visualizer');
    expect(canvas).toBeInTheDocument();
    expect(rafCallbacks.length).toBeGreaterThanOrEqual(1);

    // Trigger one frame callback.
    rafCallbacks[0](16);
    expect(mockEngine.getFrequencyData).toHaveBeenCalled();
    expect(mockEngine.getTimeDomainData).toHaveBeenCalled();

    unmount();
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('WaveformTimeline displays transformed duration (duration / speed) and wires Play/Pause, Loop, -5s, +5s', () => {
    const mockEngine = {
      seek: vi.fn(),
      setLoop: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      updateParams: vi.fn(),
      setABMode: vi.fn(),
      setOnEnded: vi.fn(),
      getIsPlaying: vi.fn().mockReturnValue(false),
      getSourceTimeSeconds: vi.fn().mockReturnValue(0),
    } as unknown as hybridAudioEngineModule.HybridAudioEngine;
    vi.spyOn(hybridAudioEngineModule, 'getAudioEngine').mockReturnValue(mockEngine);

    const peaks = new Float32Array(200).fill(0.5);
    useAudioStore.setState({
      duration: 120,
      currentTime: 30,
      peaks,
      isPlaying: false,
      isLooping: false,
    });
    useEditorStore.getState().setSpeed(1.5); // 120 / 1.5 = 80s (01:20), 30 / 1.5 = 20s (00:20)

    render(<WaveformTimeline />);

    expect(screen.getByTestId('waveform-elapsed')).toHaveTextContent('00:20');
    expect(screen.getByTestId('waveform-total')).toHaveTextContent('01:20');

    // +5s in transformed time at 1.5x => +7.5s source time => 37.5s
    fireEvent.click(screen.getByRole('button', { name: 'Seek forward 5 seconds' }));
    expect(mockEngine.seek).toHaveBeenLastCalledWith(37.5);
    expect(useAudioStore.getState().currentTime).toBe(37.5);

    // -5s in transformed time at 1.5x => -7.5s source time => 30s
    fireEvent.click(screen.getByRole('button', { name: 'Seek back 5 seconds' }));
    expect(mockEngine.seek).toHaveBeenLastCalledWith(30);
    expect(useAudioStore.getState().currentTime).toBe(30);

    // Toggle loop
    const loopBtn = screen.getByRole('button', { name: 'Toggle loop' });
    expect(loopBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(loopBtn);
    expect(mockEngine.setLoop).toHaveBeenCalledWith(true);
    expect(loopBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('WaveformTimeline supports pointer click and drag scrubbing across peak bars', () => {
    const mockEngine = {
      seek: vi.fn(),
      setLoop: vi.fn(),
    } as unknown as hybridAudioEngineModule.HybridAudioEngine;
    vi.spyOn(hybridAudioEngineModule, 'getAudioEngine').mockReturnValue(mockEngine);

    // jsdom does not provide PointerEvent natively; stub a MouseEvent-backed PointerEvent so clientX/pointerId flow through.
    class MockPointerEvent extends MouseEvent {
      readonly pointerId: number;
      readonly pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
        this.pointerType = init.pointerType ?? 'mouse';
      }
    }
    vi.stubGlobal('PointerEvent', MockPointerEvent);

    useAudioStore.setState({
      duration: 100,
      currentTime: 0,
      peaks: new Float32Array(200).fill(0.4),
    });

    render(<WaveformTimeline />);

    const slider = screen.getByRole('slider', { name: 'Waveform timeline scrubber' });
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 400,
      bottom: 80,
      width: 400,
      height: 80,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Pointer down at 25% -> previews 00:25 without committing seek yet; move to 75% -> 00:75 -> release commits 75s.
    fireEvent.pointerDown(slider, { pointerId: 1, button: 0, pointerType: 'mouse', clientX: 100 });
    expect(screen.getByTestId('waveform-elapsed')).toHaveTextContent('00:25');

    fireEvent.pointerMove(slider, { pointerId: 1, pointerType: 'mouse', clientX: 300 });
    expect(screen.getByTestId('waveform-elapsed')).toHaveTextContent('01:15');

    fireEvent.pointerUp(slider, { pointerId: 1, pointerType: 'mouse', clientX: 300 });
    expect(mockEngine.seek).toHaveBeenCalledWith(75);
    expect(useAudioStore.getState().currentTime).toBe(75);
  });

  it('WaveformTimeline triggers Play/Pause togglePlay and disables controls when no track is loaded', () => {
    const togglePlaySpy = vi.fn().mockResolvedValue(undefined);
    useAudioStore.setState({
      buffer: null,
      duration: 0,
      peaks: new Float32Array(0),
      togglePlay: togglePlaySpy,
    });

    const { rerender } = render(<WaveformTimeline />);
    const playBtn = screen.getByRole('button', { name: 'Play' });
    expect(playBtn).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Seek back 5 seconds' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Seek forward 5 seconds' })).toBeDisabled();

    useAudioStore.setState({
      duration: 60,
      peaks: new Float32Array(200).fill(0.3),
    });
    rerender(<WaveformTimeline />);

    const enabledPlayBtn = screen.getByRole('button', { name: 'Play' });
    expect(enabledPlayBtn).toBeEnabled();
    fireEvent.click(enabledPlayBtn);
    expect(togglePlaySpy).toHaveBeenCalledTimes(1);
  });
});
