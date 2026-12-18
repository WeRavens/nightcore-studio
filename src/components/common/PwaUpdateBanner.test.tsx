import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PwaUpdateBanner } from './PwaUpdateBanner';
import type { PwaRegistrar, PwaRegistrationCallbacks } from '../../pwa/registerPwa';
import { useUiStore } from '../../stores/uiStore';

describe('PwaUpdateBanner', () => {
  beforeEach(() => {
    useUiStore.getState().clearToasts();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders nothing initially when no update is pending', () => {
    const registrar: PwaRegistrar = () => async () => {};
    const { container } = render(<PwaUpdateBanner registrar={registrar} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows update banner on onNeedRefresh, triggers update on click, and hides on Later', async () => {
    let captured: PwaRegistrationCallbacks = {};
    const updateSpy = vi.fn(async () => {});
    const registrar: PwaRegistrar = (callbacks) => {
      captured = callbacks;
      return updateSpy;
    };

    render(<PwaUpdateBanner registrar={registrar} />);

    act(() => {
      captured.onNeedRefresh?.();
    });

    expect(
      screen.getByText(/New version of NIGHTCORE STUDIO is ready/i),
    ).toBeTruthy();

    const updateBtn = screen.getByRole('button', { name: /Update & Reload/i });
    await act(async () => {
      fireEvent.click(updateBtn);
    });
    expect(updateSpy).toHaveBeenCalledWith(true);

    const laterBtn = screen.getByRole('button', { name: /Later/i });
    fireEvent.click(laterBtn);
    expect(
      screen.queryByText(/New version of NIGHTCORE STUDIO is ready/i),
    ).toBeNull();
  });

  it('dispatches a studio toast when onOfflineReady fires', () => {
    let captured: PwaRegistrationCallbacks = {};
    const registrar: PwaRegistrar = (callbacks) => {
      captured = callbacks;
      return async () => {};
    };

    render(<PwaUpdateBanner registrar={registrar} />);

    act(() => {
      captured.onOfflineReady?.();
    });

    const toasts = useUiStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.message).toContain('NIGHTCORE STUDIO is ready to work offline.');
  });
});
