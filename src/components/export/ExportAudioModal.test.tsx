// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as audioExporter from '../../export/audioExporter';
import { useAudioStore } from '../../stores/audioStore';
import { useEditorStore } from '../../stores/editorStore';
import { useUiStore } from '../../stores/uiStore';
import { ExportAudioModal } from './ExportAudioModal';

describe('ExportAudioModal', () => {
  beforeEach(() => {
    useEditorStore.getState().resetAll();
    useUiStore.setState({
      activeRoute: 'editor',
      projectId: 'proj-123',
      projectName: 'Untitled Project',
      isExportModalOpen: false,
      exportOverride: null,
      toasts: [],
    });
    useAudioStore.setState({
      buffer: {
        sampleRate: 44100,
        length: 44100,
        duration: 120,
        numberOfChannels: 2,
        getChannelData: () => new Float32Array(44100),
      } as unknown as AudioBuffer,
      fileName: 'Starlight.mp3',
      duration: 120,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });

  it('stays hidden when closed and exposes default MP3 settings when opened', () => {
    render(<ExportAudioModal />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => {
      useUiStore.getState().setExportModalOpen(true);
    });

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Output Filename')).toHaveValue('Starlight [Nightcore].mp3');
    expect(screen.getByRole('checkbox', { name: /Save to My Library/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /192 kbps/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: /44100 Hz/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('updates extension when toggling WAV and submits configured export options', async () => {
    const exportSpy = vi
      .spyOn(audioExporter, 'exportAudioProject')
      .mockResolvedValue({
        blob: new Blob(['ok'], { type: 'audio/wav' }),
        sizeBytes: 2048,
        savedToLibrary: false,
        saveOutcome: 'download',
      });

    act(() => {
      useUiStore.getState().setExportModalOpen(true);
    });
    render(<ExportAudioModal />);

    fireEvent.click(screen.getByRole('button', { name: /wav/i }));
    expect(screen.getByLabelText('Output Filename')).toHaveValue('Starlight [Nightcore].wav');
    expect(screen.queryByRole('button', { name: /192 kbps/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /48000 Hz/i }));
    fireEvent.change(screen.getByLabelText('Output Filename'), {
      target: { value: 'Custom Mix [Nightcore].wav' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Save to My Library/i }));

    fireEvent.click(screen.getByRole('button', { name: /Export & Download/i }));

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          format: 'wav',
          sampleRate: 48000,
          fileName: 'Custom Mix [Nightcore].wav',
          saveToDisk: true,
          saveMode: 'download',
          saveToLibrary: false,
          projectId: 'proj-123',
        }),
      );
    });

    await waitFor(() => {
      expect(useUiStore.getState().isExportModalOpen).toBe(false);
    });
    expect(useUiStore.getState().toasts.some((t) => t.variant === 'success')).toBe(true);
  });

  it('submits selected MP3 bitrate when exporting MP3 and hides Save As... when showSaveFilePicker is absent', async () => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');
    const exportSpy = vi
      .spyOn(audioExporter, 'exportAudioProject')
      .mockResolvedValue({
        blob: new Blob(['mp3'], { type: 'audio/mpeg' }),
        sizeBytes: 4096,
        savedToLibrary: true,
        saveOutcome: 'download',
      });

    act(() => {
      useUiStore.getState().setExportModalOpen(true);
    });
    render(<ExportAudioModal />);

    expect(screen.queryByRole('button', { name: /Save As\.\.\./i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /320 kbps/i }));
    fireEvent.click(screen.getByRole('button', { name: /Export & Download/i }));

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          format: 'mp3',
          bitrateKbps: 320,
          sampleRate: 44100,
          saveMode: 'download',
          saveToLibrary: true,
        }),
      );
    });
  });

  it('shows Save As... when showSaveFilePicker is supported, acquires handle before rendering, and aborts early on cancel', async () => {
    const fakeHandle = { createWritable: vi.fn() };
    const pickerSpy = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'))
      .mockResolvedValueOnce(fakeHandle);

    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: pickerSpy,
    });

    const exportSpy = vi
      .spyOn(audioExporter, 'exportAudioProject')
      .mockResolvedValue({
        blob: new Blob(['mp3'], { type: 'audio/mpeg' }),
        sizeBytes: 4096,
        savedToLibrary: true,
        saveOutcome: 'picker',
      });

    act(() => {
      useUiStore.getState().setExportModalOpen(true);
    });
    render(<ExportAudioModal />);

    const saveAsButton = screen.getByRole('button', { name: /Save As\.\.\./i });
    expect(saveAsButton).toBeInTheDocument();

    // First click cancels the picker -> must abort BEFORE rendering/exporting.
    fireEvent.click(saveAsButton);
    await waitFor(() => {
      expect(pickerSpy).toHaveBeenCalledTimes(1);
    });
    expect(exportSpy).not.toHaveBeenCalled();
    expect(useUiStore.getState().isExportModalOpen).toBe(true);

    // Second click picks a handle -> passes fileHandle and saveMode: 'picker'.
    fireEvent.click(saveAsButton);
    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          saveMode: 'picker',
          fileHandle: fakeHandle,
          saveToLibrary: true,
        }),
      );
    });
    await waitFor(() => {
      expect(useUiStore.getState().isExportModalOpen).toBe(false);
    });
  });

  it('selects FLAC format, hides MP3 bitrate controls, updates extension and estimated size, and submits format flac', async () => {
    const exportSpy = vi
      .spyOn(audioExporter, 'exportAudioProject')
      .mockResolvedValue({
        blob: new Blob(['fLaC'], { type: 'audio/flac' }),
        sizeBytes: 1024,
        savedToLibrary: true,
        saveOutcome: 'download',
      });

    act(() => {
      useUiStore.getState().setExportModalOpen(true);
    });
    render(<ExportAudioModal />);

    fireEvent.click(screen.getByRole('button', { name: /flac/i }));
    expect(screen.getByLabelText('Output Filename')).toHaveValue('Starlight [Nightcore].flac');
    expect(screen.queryByRole('button', { name: /192 kbps/i })).not.toBeInTheDocument();
    expect(screen.getByText(/RFC 9639/i)).toBeInTheDocument();
    // 120s @ 44100 Hz WAV = 44 + 120 * 44100 * 4 = 21,168,044 bytes; FLAC est ~55% = 11.10 MB
    expect(screen.getByText('11.10 MB')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Export & Download/i }));

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          format: 'flac',
          sampleRate: 44100,
          fileName: 'Starlight [Nightcore].flac',
          bypassEditorDsp: false,
        }),
      );
    });
  });

  it('renders Direct Tool Export badge and submits exportOverride buffer with bypassEditorDsp', async () => {
    const overrideBuffer = {
      sampleRate: 48000,
      length: 48000 * 10,
      duration: 10,
      numberOfChannels: 2,
      getChannelData: () => new Float32Array(48000),
    } as unknown as AudioBuffer;

    const exportSpy = vi
      .spyOn(audioExporter, 'exportAudioProject')
      .mockResolvedValue({
        blob: new Blob(['fLaC'], { type: 'audio/flac' }),
        sizeBytes: 4096,
        savedToLibrary: true,
        saveOutcome: 'download',
      });

    act(() => {
      useUiStore.getState().openExportModalWithOverride({
        buffer: overrideBuffer,
        title: 'Trimmed Intro',
        bypassEditorDsp: true,
      });
    });
    render(<ExportAudioModal />);

    expect(screen.getByText('Direct Tool Export')).toBeInTheDocument();
    expect(screen.getByLabelText('Output Filename')).toHaveValue('Trimmed Intro.mp3');

    fireEvent.click(screen.getByRole('button', { name: /flac/i }));
    expect(screen.getByLabelText('Output Filename')).toHaveValue('Trimmed Intro.flac');
    fireEvent.click(screen.getByRole('button', { name: /Export & Download/i }));

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          buffer: overrideBuffer,
          format: 'flac',
          fileName: 'Trimmed Intro.flac',
          bypassEditorDsp: true,
        }),
      );
    });
    await waitFor(() => {
      expect(useUiStore.getState().isExportModalOpen).toBe(false);
      expect(useUiStore.getState().exportOverride).toBeNull();
    });
  });
});
