// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorView } from '../views/EditorView';
import { useEditorStore } from './editorStore';

describe('editorStore Undo / Redo history', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    useEditorStore.getState().resetAll();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('tracks discrete edits, supports undo/redo, and clears future on new edit', () => {
    const store = useEditorStore.getState();
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(false);

    store.applyPreset('classic-nightcore');
    expect(useEditorStore.getState().canUndo).toBe(true);
    expect(useEditorStore.getState().params.speed).toBe(1.25);

    store.applyPreset('anime-nightcore');
    const animeSpeed = useEditorStore.getState().params.speed;
    expect(useEditorStore.getState().past).toHaveLength(2);

    store.undo();
    expect(useEditorStore.getState().params.speed).toBe(1.25);
    expect(useEditorStore.getState().canRedo).toBe(true);

    store.redo();
    expect(useEditorStore.getState().params.speed).toBe(animeSpeed);

    store.undo();
    store.toggleLink();
    expect(useEditorStore.getState().canRedo).toBe(false);
  });

  it('coalesces rapid slider drags on the same actionKey into 1 undo step', () => {
    vi.useFakeTimers();
    const store = useEditorStore.getState();
    const initialSpeed = store.params.speed;

    store.setSpeed(1.1);
    vi.advanceTimersByTime(100);
    store.setSpeed(1.2);
    vi.advanceTimersByTime(100);
    store.setSpeed(1.3);

    expect(useEditorStore.getState().past).toHaveLength(1);
    expect(useEditorStore.getState().params.speed).toBe(1.3);

    store.undo();
    expect(useEditorStore.getState().params.speed).toBe(initialSpeed);
  });

  it('caps undo history at 50 entries', () => {
    vi.useFakeTimers();
    const store = useEditorStore.getState();
    for (let i = 0; i < 60; i++) {
      store.toggleLink();
    }
    expect(useEditorStore.getState().past).toHaveLength(50);
  });

  it('wires Ctrl+Z / Ctrl+Y shortcuts and Undo / Redo buttons in EditorView', () => {
    render(<EditorView />);

    const undoBtn = screen.getByRole('button', { name: /^undo$/i });
    const redoBtn = screen.getByRole('button', { name: /^redo$/i });
    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /classic nightcore/i }));
    expect(useEditorStore.getState().params.speed).toBe(1.25);
    expect(undoBtn).not.toBeDisabled();

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(useEditorStore.getState().params.speed).toBe(1.0);
    expect(redoBtn).not.toBeDisabled();

    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect(useEditorStore.getState().params.speed).toBe(1.25);
  });
});
