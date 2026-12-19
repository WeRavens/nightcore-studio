import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_EDITOR_PARAMS } from './presets';
import { applyParamsToChain, createEffectChain } from './audioChain';
import { decodeShareablePreset, encodeShareablePreset } from './presetShare';
import { useEditorStore } from '../stores/editorStore';

function createRichMockContext() {
  const makeGain = () => ({
    gain: { value: 1 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const makeBiquad = () => ({
    type: 'peaking',
    frequency: { value: 0 },
    Q: { value: 1 },
    gain: { value: 0 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  return {
    createGain: vi.fn(() => makeGain()),
    createBiquadFilter: vi.fn(() => makeBiquad()),
    createConvolver: vi.fn(() => ({ buffer: null, connect: vi.fn(), disconnect: vi.fn() })),
    createDynamicsCompressor: vi.fn(() => ({
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 1 },
      attack: { value: 0 },
      release: { value: 0 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createAnalyser: vi.fn(() => ({
      fftSize: 2048,
      smoothingTimeConstant: 0.8,
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
  } as unknown as BaseAudioContext;
}

describe('Pro Audio DSP: Mid/Side Stereo Widener & Vocal Formant Shaper', () => {
  it('computes Mid/Side gain matrix accurately and bypasses cleanly in A mode', () => {
    const ctx = createRichMockContext();
    const chain = createEffectChain(ctx, true);

    expect(chain.msLL).not.toBeNull();
    expect(chain.leftAnalyser).not.toBeNull();
    expect(chain.rightAnalyser).not.toBeNull();

    const gainNodes = (ctx.createGain as ReturnType<typeof vi.fn>).mock.results.map(
      (r) => r.value as { channelCount?: number; channelCountMode?: string; channelInterpretation?: string },
    );
    const upmixNodes = gainNodes.filter(
      (g) => g.channelCount === 2 && g.channelCountMode === 'explicit' && g.channelInterpretation === 'speakers',
    );
    expect(upmixNodes.length).toBeGreaterThanOrEqual(2);

    // Mono (0%) => L_out = 0.5*L + 0.5*R
    applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, stereoWidth: 0 }, false);
    expect(chain.msLL!.gain.value).toBeCloseTo(0.5, 4);
    expect(chain.msLR!.gain.value).toBeCloseTo(0.5, 4);

    // Stereo neutral (100%) => L_out = 1.0*L + 0.0*R
    applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, stereoWidth: 100 }, false);
    expect(chain.msLL!.gain.value).toBeCloseTo(1.0, 4);
    expect(chain.msLR!.gain.value).toBeCloseTo(0.0, 4);

    // Wide (200%) => L_out = 1.5*L - 0.5*R
    applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, stereoWidth: 200 }, false);
    expect(chain.msLL!.gain.value).toBeCloseTo(1.5, 4);
    expect(chain.msLR!.gain.value).toBeCloseTo(-0.5, 4);

    // Bypass => neutral 1.0 / 0.0
    applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, stereoWidth: 200 }, true);
    expect(chain.msLL!.gain.value).toBeCloseTo(1.0, 4);
    expect(chain.msLR!.gain.value).toBeCloseTo(0.0, 4);
  });

  it('shapes formant contour across -100, 0, +100 and zeroes on bypass', () => {
    const ctx = createRichMockContext();
    const chain = createEffectChain(ctx, false);

    applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, formantShift: 100 }, false);
    expect(chain.formantLow.gain.value).toBeCloseTo(-4.0, 3);
    expect(chain.formantMid.gain.value).toBeCloseTo(5.0, 3);
    expect(chain.formantHigh.gain.value).toBeCloseTo(3.5, 3);

    applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, formantShift: -100 }, false);
    expect(chain.formantLow.gain.value).toBeCloseTo(5.0, 3);
    expect(chain.formantMid.gain.value).toBeCloseTo(-5.0, 3);
    expect(chain.formantHigh.gain.value).toBeCloseTo(-3.0, 3);

    applyParamsToChain(chain, { ...DEFAULT_EDITOR_PARAMS, formantShift: 100 }, true);
    expect(chain.formantLow.gain.value).toBe(0);
    expect(chain.formantMid.gain.value).toBe(0);
    expect(chain.formantHigh.gain.value).toBe(0);
  });

  it('clamps store setters and round-trips optional sw/fs in presetShare', () => {
    useEditorStore.getState().resetAll();
    useEditorStore.getState().setStereoWidth(260);
    useEditorStore.getState().setFormantShift(-180);
    expect(useEditorStore.getState().params.stereoWidth).toBe(200);
    expect(useEditorStore.getState().params.formantShift).toBe(-100);

    const token = encodeShareablePreset('Wide Vocal', {
      ...DEFAULT_EDITOR_PARAMS,
      stereoWidth: 145,
      formantShift: 35,
    });
    const decoded = decodeShareablePreset(token);
    expect(decoded?.params.stereoWidth).toBe(145);
    expect(decoded?.params.formantShift).toBe(35);

    const legacyToken = encodeShareablePreset('Neutral', DEFAULT_EDITOR_PARAMS);
    const decodedLegacy = decodeShareablePreset(legacyToken);
    expect(decodedLegacy?.params.stereoWidth).toBeUndefined();
    expect(decodedLegacy?.params.formantShift).toBeUndefined();
  });
});
