// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StudioShell } from '../layout/StudioShell';
import { useUiStore } from '../../stores/uiStore';
import { KeyboardShortcutsModal } from './KeyboardShortcutsModal';

describe('KeyboardShortcutsModal', () => {
  beforeEach(() => {
    useUiStore.setState({
      activeRoute: 'editor',
      isExportModalOpen: false,
      isShortcutsModalOpen: false,
      isTheaterMode: false,
      isMobileMenuOpen: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('toggles via ? shortcut, ignores editable inputs, and closes on Escape', () => {
    render(
      <StudioShell>
        <input aria-label="Track title" />
        <KeyboardShortcutsModal />
      </StudioShell>,
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Typing ? inside an input must NOT open the modal
    const input = screen.getByLabelText('Track title');
    fireEvent.keyDown(input, { key: '?' });
    expect(useUiStore.getState().isShortcutsModalOpen).toBe(false);

    // Pressing ? outside an input opens the modal
    fireEvent.keyDown(window, { key: '?' });
    expect(useUiStore.getState().isShortcutsModalOpen).toBe(true);
    expect(screen.getByRole('dialog', { name: /keyboard shortcuts/i })).toBeInTheDocument();
    expect(screen.getByText('Play / Pause audio')).toBeInTheDocument();
    expect(screen.getByText('Toggle Theater / Fullscreen Visualizer')).toBeInTheDocument();

    // Pressing Escape closes the modal
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useUiStore.getState().isShortcutsModalOpen).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens from TopHeader Keyboard shortcuts button and closes on Done', () => {
    render(
      <StudioShell>
        <KeyboardShortcutsModal />
      </StudioShell>,
    );

    fireEvent.click(screen.getByRole('button', { name: /keyboard shortcuts/i }));
    expect(screen.getByRole('dialog', { name: /keyboard shortcuts/i })).toBeInTheDocument();

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /^done$/i }));
    });
    expect(useUiStore.getState().isShortcutsModalOpen).toBe(false);
  });
});
