# NIGHTCORE STUDIO Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build NIGHTCORE STUDIO v1 (MVP 1–5) — a 100% client-side, local-first Nightcore audio transformation studio and music video maker web app for Nightcore Enthusiasts.

**Architecture:** React 19 + TypeScript + Vite + Tailwind CSS SPA with Zustand state stores, Dexie IndexedDB local storage (metadata separated from binary Blobs), a hybrid Web Audio engine (native `playbackRate` varispeed when Linked + `@soundtouchjs/audio-worklet` / offline `soundtouchjs` when Unlinked, with identical live/offline DSP chain), a shared 5-mode Canvas `VisualizerRenderer`, Web Worker MP3 encoding (`@breezystack/lamejs`), and WebCodecs + `mp4-muxer` faster-than-realtime `.mp4` video export (with `MediaRecorder` `.webm` fallback).

**Tech Stack:** React 19, TypeScript, Vite, Tailwind CSS, Zustand (`5.1.x`), Dexie (`4.4.x`), `lucide-react`, `soundtouchjs` (`0.3.x`), `@soundtouchjs/audio-worklet` (`2.1.x`), `@breezystack/lamejs` (`1.2.x`), `mp4-muxer` (`5.2.x`), Vitest + jsdom + Testing Library + `fake-indexeddb`.

**Spec:** `docs/superpowers/specs/2026-12-18-nightcore-studio-design.md`

---

## Global Constraints

- 100% client-side processing in modern browsers (Chrome, Edge, Safari 16.4+, Firefox); zero backend server, zero auth/cloud, zero copyrighted audio files in repo.
- Must deploy as a standard static SPA without requiring `COOP`/`COEP` (`SharedArrayBuffer`) headers.
- Visual palette strictly Deep Black `#050811`, Dark Navy `#0B1222`, Elevated `#111B30`, Border `rgba(56, 189, 248, 0.14)`, Primary Electric Blue `#2563EB`/`#3B82F6`, Accent Cyan `#06B6D4`/`#22D3EE`, Text `#F1F5F9`/`#94A3B8` — **no dominant purple**.
- Typography: `Space Grotesk` (display/brand), `Inter` (UI), `JetBrains Mono` (BPM, speed, pitch, Hz, dB, timecodes).
- Audio limits: Speed `0.50×–2.00×` (step `0.01×`), Pitch `-12.0–+12.0 st` (step `0.1`), Volume `0%–150%`, Bass `lowshelf @ 100 Hz` (`-12..+12 dB`), Treble `highshelf @ 6000 Hz` (`-12..+12 dB`), 5-Band EQ (`60, 250, 1000, 4000, 12000 Hz`, `-12..+12 dB` + bypass), Reverb (`0%–100%`, decay `1.5s–3.8s`), Soft Limiter (`threshold -1.5 dB`, `knee 6`, `ratio 12`, `attack 0.003s`, `release 0.15s`), `AnalyserNode(fftSize 2048, smoothing 0.8)`.
- Storage: Dexie IndexedDB with 4 tables (`projects`, `libraryItems`, `customPresets`, `mediaBlobs`) separating metadata from binary Blobs, showing `navigator.storage.estimate()`, and gracefully handling `QuotaExceededError`.
- Non-goals excluded from v1: FLAC export, MVP 6 Advanced Audio Tools implementation (menu shows Coming Soon preview only), URL ripping, Tauri/Capacitor native wrappers.

## Review Focus

1. **Mono (1-channel) audio input files** fed into SoundTouch offline processing, WAV/MP3 encoders, and offline FFT must cleanly duplicate channel 0 to stereo L/R without throwing or producing a silent right channel *(tested in Tasks 4 & 8)*.
2. **A/B toggle and seek clamping at extreme speeds (`0.50×` and `2.00×`)** near track start/end must clamp `sourceTimeSeconds` to `[0, duration]` without negative times, NaN playheads, or sync drift *(tested in Tasks 2 & 5)*.
3. **BPM detection on silent, very short (`< 2s`), or ambient/non-rhythmic audio** must return `null` cleanly without `NaN`/`Infinity` or out-of-range speed recommendations *(tested in Tasks 2 & 4)*.
4. **IndexedDB `QuotaExceededError` and missing/orphaned `mediaBlobs`** must surface typed, recoverable errors without unhandled promise rejections or corrupted state *(tested in Task 3)*.
5. **WebCodecs unsupported codec config or mid-render Cancel in Video Maker** must cleanly fall back to `MediaRecorder` `.webm` or abort cleanly closing encoders/frames without leaking resources or writing partial corrupt items to Library *(tested in Task 9)*.

---

## File Structure

- Root: `index.html`, `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `.gitignore`
- Entry & Styles: `src/index.css`, `src/main.tsx`, `src/App.tsx`
- Types: `src/types/studio.ts`, `src/types/soundtouchjs.d.ts`
- Audio & DSP (`src/audio/`): `math.ts`, `presets.ts`, `bpmDetector.ts`, `bpmWorker.ts`, `reverbIr.ts`, `demoTrackGenerator.ts`, `waveformPeaks.ts`, `fft.ts`, `soundtouchOffline.ts`, `audioChain.ts`, `hybridAudioEngine.ts`, `offlineRenderer.ts`
- Storage (`src/storage/`): `db.ts`, `studioStorage.ts`, `fileSaveAdapter.ts`
- Stores (`src/stores/`): `audioStore.ts`, `editorStore.ts`, `visualizerStore.ts`, `videoMakerStore.ts`, `libraryStore.ts`, `uiStore.ts`
- Visualizer (`src/visualizer/`, `src/components/visualizer/`): `visualizerRenderer.ts`, `VisualizerCanvas.tsx`, `WaveformTimeline.tsx`
- Export (`src/export/`, `src/components/export/`): `wavEncoder.ts`, `mp3Worker.ts`, `mp3Encoder.ts`, `audioExporter.ts`, `videoCapabilities.ts`, `videoExporter.ts`, `ExportAudioModal.tsx`
- UI Layout & Views (`src/components/`, `src/views/`):
  - `src/components/layout/`: `StudioShell.tsx`, `Sidebar.tsx`, `TopHeader.tsx`
  - `src/components/editor/`: `PresetStrip.tsx`, `CoreTransformDeck.tsx`, `ToneAndEqDeck.tsx`
  - `src/components/video/`: `VideoSettingsPanel.tsx`
  - `src/components/common/`: `ToastContainer.tsx`, `ErrorBoundary.tsx`
  - `src/views/`: `DashboardView.tsx`, `EditorView.tsx`, `VideoMakerView.tsx`, `ProjectsView.tsx`, `LibraryView.tsx`, `PresetsView.tsx`, `AudioToolsView.tsx`

---

### Task 1: Project Scaffold, Theme Tokens, Canonical Types & Vitest Setup

**Files:**
- Create: `.gitignore`, `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `src/index.css`, `src/types/soundtouchjs.d.ts`, `src/types/studio.ts`
- Test: `src/types/studio.test.ts`

**Interfaces:**
- Consumes: None
- Produces:
  - `src/types/studio.ts`: `NavRoute`, `VisualizerMode`, `VisualizerColorScheme`, `VideoAspectRatio`, `VideoResolution`, `VideoFps`, `AudioExportFormat`, `SampleRateOption`, `Mp3BitrateOption`, `EditorParams`, `VisualizerConfig`, `VideoConfig`, `PresetDefinition`, `ProjectRecord`, `LibraryItemRecord`, `CustomPresetRecord`, `MediaBlobRecord`, `DEFAULT_EQ_FREQUENCIES`

- [ ] **Step 1: Initialize git and scaffold config files**
  Create `.gitignore` (`node_modules`, `dist`, `.DS_Store`), `package.json` with dependencies (`react`, `react-dom`, `zustand`, `dexie`, `lucide-react`, `soundtouchjs`, `@soundtouchjs/audio-worklet`, `@breezystack/lamejs`, `mp4-muxer`) and devDependencies (`vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `typescript`, `@types/react`, `@types/react-dom`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/jest-dom`, `fake-indexeddb`), `tsconfig.json`, `vite.config.ts`, and `vitest.config.ts` (`environment: 'jsdom'`, `setupFiles` if needed). Run `git init` and `npm install`.

- [ ] **Step 2: Create `index.html` and `src/index.css` with exact theme tokens**
  Load `Space Grotesk`, `Inter`, and `JetBrains Mono` in `index.html` (`title: NIGHTCORE STUDIO — An Audio Transformation Studio`). Define CSS custom properties in `src/index.css` (`--bg-deep: #050811`, `--bg-navy: #0B1222`, `--bg-elevated: #111B30`, `--border-subtle: rgba(56, 189, 248, 0.14)`, `--primary-blue: #2563EB`, `--primary-blue-bright: #3B82F6`, `--accent-cyan: #06B6D4`, `--accent-cyan-bright: #22D3EE`, `--text-primary: #F1F5F9`, `--text-secondary: #94A3B8`) with zero purple hex values.

- [ ] **Step 3: Write the failing test `src/types/studio.test.ts`**
```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_EQ_FREQUENCIES } from './studio';

describe('studio canonical types and theme', () => {
  it('defines exact 5-band EQ center frequencies', () => {
    expect(DEFAULT_EQ_FREQUENCIES).toEqual([60, 250, 1000, 4000, 12000]);
  });

  it('uses Deep Black / Dark Navy / Electric Blue / Cyan without purple', () => {
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).toContain('#050811');
    expect(css).toContain('#0B1222');
    expect(css).toContain('#2563EB');
    expect(css).toContain('#06B6D4');
    expect(css.toLowerCase()).not.toMatch(/#(a855f7|9333ea|7e22ce|8b5cf6)/);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**
  Run: `npx vitest run src/types/studio.test.ts`
  Expected: FAIL with module `./studio` not found.

- [ ] **Step 5: Implement `src/types/soundtouchjs.d.ts` and `src/types/studio.ts`**
  Define all canonical domain interfaces and `export const DEFAULT_EQ_FREQUENCIES = [60, 250, 1000, 4000, 12000] as const;`. Include `EditorParams` (`linked: boolean`, `speed: number`, `pitchSemitones: number`, `volume: number`, `bassDb: number`, `trebleDb: number`, `reverbMix: number`, `reverbDecay: number`, `eqEnabled: boolean`, `eqBands: [number, number, number, number, number]`, `activePresetId: string | null`), `VisualizerConfig`, `VideoConfig`, `ProjectRecord`, `LibraryItemRecord`, `CustomPresetRecord`, and `MediaBlobRecord`.

- [ ] **Step 6: Run test and build check**
  Run: `npx vitest run src/types/studio.test.ts` and `npx tsc --noEmit`
  Expected: PASS and zero TypeScript errors.

- [ ] **Step 7: Commit**
  Run: `git add . && git commit -m "chore: scaffold Nightcore Studio with theme tokens and canonical types"`

---

### Task 2: Varispeed Math, Smart BPM Recommendation & 7 Built-in Presets

**Files:**
- Create: `src/audio/math.ts`, `src/audio/presets.ts`
- Test: `src/audio/math.test.ts`, `src/audio/presets.test.ts`

**Interfaces:**
- Consumes: `src/types/studio.ts` (`EditorParams`, `PresetDefinition`)
- Produces:
  - `src/audio/math.ts`: `clampSpeed(speed: number): number`, `clampPitch(pitch: number): number`, `speedToPitch(speed: number): number`, `pitchToSpeed(pitch: number): number`, `clampSourceTime(timeSeconds: number, durationSeconds: number): number`, `computeTransformedDuration(durationSeconds: number, speed: number): number`, `computeTransformedBpm(originalBpm: number | null, speed: number): number | null`, `recommendNightcoreSpeed(originalBpm: number | null): number`, `formatTimecode(seconds: number): string`
  - `src/audio/presets.ts`: `DEFAULT_EDITOR_PARAMS: EditorParams`, `BUILTIN_PRESETS: PresetDefinition[]`, `getPresetById(id: string): PresetDefinition | undefined`

- [ ] **Step 1: Write failing tests `src/audio/math.test.ts` and `src/audio/presets.test.ts`**
```ts
// math.test.ts assertions:
// - clampSpeed clamps to [0.5, 2.0] and rounds to 2 decimals; NaN -> 1.0
// - clampPitch clamps to [-12, 12] and rounds to 1 decimal; NaN -> 0
// - speedToPitch(1.25) is closeTo(3.863, 2); pitchToSpeed(3.863) is closeTo(1.25, 2)
// - clampSourceTime(-2, 120) === 0; clampSourceTime(150, 120) === 120; clampSourceTime(NaN, 120) === 0
// - computeTransformedDuration(100, 1.25) === 80
// - computeTransformedBpm(128, 1.25) === 160; computeTransformedBpm(null, 1.25) === null
// - recommendNightcoreSpeed(132) -> 165/132 = 1.25; recommendNightcoreSpeed(null) -> 1.25;
//   recommendNightcoreSpeed(60) clamped to 1.35; recommendNightcoreSpeed(180) clamped to 1.15
// - formatTimecode(0) === '00:00'; formatTimecode(125.9) === '02:05'; formatTimecode(NaN) === '00:00'

// presets.test.ts assertions:
// - BUILTIN_PRESETS has length 7 with exact IDs/names: Classic Nightcore, Anime Nightcore,
//   Hyper Speed, Vocal Boost, Dreamy Nightcore, Slowed + Reverb, Ultra Speed
// - Vocal Boost has linked: false, speed: 1.2, pitchSemitones: 4.0, eqBands: [-2, -1, 4, 4, 2]
// - Slowed + Reverb has linked: true, speed: 0.82, reverbMix: 55, reverbDecay: 3.8
```

- [ ] **Step 2: Run tests to verify they fail**
  Run: `npx vitest run src/audio/math.test.ts src/audio/presets.test.ts`
  Expected: FAIL with missing modules.

- [ ] **Step 3: Implement `src/audio/math.ts` and `src/audio/presets.ts`**
  Implement pure clamping/conversion formulas (`12 * Math.log2(speed)`, `Math.pow(2, pitch / 12)`), target Nightcore BPM midpoint `165` clamped to `[1.15, 1.35]`, and all 7 exact spec presets + `DEFAULT_EDITOR_PARAMS`.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `npx vitest run src/audio/math.test.ts src/audio/presets.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/audio/math.ts src/audio/presets.ts src/audio/math.test.ts src/audio/presets.test.ts && git commit -m "feat: add varispeed math, BPM recommendation, and 7 built-in presets"`

---

### Task 3: IndexedDB Local Persistence (Dexie) & File Save Adapter

**Files:**
- Create: `src/storage/db.ts`, `src/storage/studioStorage.ts`, `src/storage/fileSaveAdapter.ts`
- Test: `src/storage/studioStorage.test.ts`

**Interfaces:**
- Consumes: `src/types/studio.ts`
- Produces:
  - `src/storage/db.ts`: `NightcoreStudioDB`, `db`
  - `src/storage/studioStorage.ts`: `StorageQuotaError`, `MissingMediaBlobError`, `saveProject(...)`, `listProjects()`, `loadProjectWithBlobs(id)`, `deleteProject(id)`, `saveLibraryItem(...)`, `listLibraryItems()`, `loadLibraryBlob(blobId)`, `deleteLibraryItem(id)`, `saveCustomPreset(...)`, `listCustomPresets()`, `deleteCustomPreset(id)`, `getStorageUsage(): Promise<{ usedBytes: number; quotaBytes: number }>`
  - `src/storage/fileSaveAdapter.ts`: `saveBlobToDisk(blob: Blob, suggestedName: string, mimeType: string): Promise<'picker' | 'download' | 'cancelled'>`

- [ ] **Step 1: Write failing test `src/storage/studioStorage.test.ts`**
```ts
import 'fake-indexeddb/auto';
// Assertions:
// 1. saveProject stores metadata in `projects` and audio/artwork Blobs in `mediaBlobs`; listProjects returns metadata without blobs
// 2. deleteProject removes project row and its unreferenced audioBlobId/artworkBlobId from `mediaBlobs`
// 3. loadProjectWithBlobs throws MissingMediaBlobError if referenced mediaBlob row was deleted (Review Focus #4)
// 4. saveProject / saveLibraryItem wraps DOMException('QuotaExceededError') into StorageQuotaError (Review Focus #4)
// 5. saveLibraryItem / listLibraryItems / deleteLibraryItem and customPresets CRUD work cleanly
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/storage/studioStorage.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `db.ts`, `studioStorage.ts`, and `fileSaveAdapter.ts`**
  Define Dexie v1 schema (`projects`, `libraryItems`, `customPresets`, `mediaBlobs`). Wrap Dexie transactions cleanly, map `QuotaExceededError` to `StorageQuotaError`, check missing blobs with `MissingMediaBlobError`, and implement `saveBlobToDisk` using `window.showSaveFilePicker` when available with `<a download>` fallback (returning `'cancelled'` on `AbortError`).

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run src/storage/studioStorage.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/storage/ && git commit -m "feat: add Dexie IndexedDB local storage and file save adapter"`

---

### Task 4: Pure DSP Modules — BPM Detector & Worker, Reverb IR, Demo Track Synth, Waveform Peaks, Radix-2 FFT & Offline SoundTouch

**Files:**
- Create: `src/audio/bpmDetector.ts`, `src/audio/bpmWorker.ts`, `src/audio/reverbIr.ts`, `src/audio/demoTrackGenerator.ts`, `src/audio/waveformPeaks.ts`, `src/audio/fft.ts`, `src/audio/soundtouchOffline.ts`
- Test: `src/audio/bpmDetector.test.ts`, `src/audio/fft.test.ts`, `src/audio/waveformPeaks.test.ts`, `src/audio/soundtouchOffline.test.ts`

**Interfaces:**
- Consumes: `soundtouchjs`
- Produces:
  - `src/audio/bpmDetector.ts`: `detectBpmFromPcm(monoSamples: Float32Array, sampleRate: number): number | null`
  - `src/audio/reverbIr.ts`: `generateStereoReverbIR(ctx: BaseAudioContext, decaySeconds: number): AudioBuffer`
  - `src/audio/demoTrackGenerator.ts`: `generateDemoTrackBuffer(sampleRate?: number): Promise<AudioBuffer>`
  - `src/audio/waveformPeaks.ts`: `extractWaveformPeaks(channels: Float32Array[], barCount: number): Float32Array`
  - `src/audio/fft.ts`: `computeFrameSpectrumAndWave(left: Float32Array, right: Float32Array, sampleRate: number, frameTimeSec: number, fftSize?: number): { frequencyData: Uint8Array; timeDomainData: Uint8Array }`
  - `src/audio/soundtouchOffline.ts`: `processWithSoundTouchOffline(channels: Float32Array[], sampleRate: number, tempo: number, pitchSemitones: number): [Float32Array, Float32Array]`

- [ ] **Step 1: Write failing tests for BPM, FFT, Waveform Peaks, and Offline SoundTouch**
```ts
// bpmDetector.test.ts:
// - synthetic 128 BPM impulse train (10s @ 44100 Hz) -> returns BPM within [126, 130]
// - silent Float32Array(44100 * 5) -> returns null (Review Focus #3)
// - short Float32Array(44100 * 1) -> returns null (Review Focus #3)
// - constant DC Float32Array(44100 * 4).fill(0.5) -> returns null (Review Focus #3)

// fft.test.ts:
// - 440 Hz sine wave -> frequencyData peak bin matches ~440 Hz bin, timeDomainData in [0..255]
// - mono input (same channel passed as L/R) -> returns valid Uint8Array(1024) & Uint8Array(2048)

// waveformPeaks.test.ts:
// - returns Float32Array of exact barCount length with values in [0, 1]

// soundtouchOffline.test.ts:
// - mono [Float32Array] at tempo=1.25, pitchSemitones=0 -> returns stereo [L, R] where L & R match, length ~ 0.8x, zero NaNs (Review Focus #1)
```

- [ ] **Step 2: Run tests to verify they fail**
  Run: `npx vitest run src/audio/bpmDetector.test.ts src/audio/fft.test.ts src/audio/waveformPeaks.test.ts src/audio/soundtouchOffline.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement all 7 DSP modules**
  - `bpmDetector.ts`: energy flux / onset envelope in ~10ms frames + autocorrelation across 60–200 BPM; return `null` if duration `< 2s` or energy variance near zero.
  - `bpmWorker.ts`: Web Worker wrapper accepting `{ monoSamples, sampleRate }` and posting `{ bpm }`.
  - `reverbIr.ts`: stereo exponentially decaying filtered noise Impulse Response (`decaySeconds` clamped `[0.4, 5.0]`).
  - `demoTrackGenerator.ts`: `OfflineAudioContext(2, 24 * sampleRate, sampleRate)` synthesizing a 128 BPM anime/EDM chord progression + kick/snare/hat + bassline + synth lead.
  - `waveformPeaks.ts`: max-abs downsampling across all channels.
  - `fft.ts`: iterative Cooley-Tukey radix-2 FFT with Hann window producing `Uint8Array(fftSize / 2)` dB-mapped `[0..255]` and `Uint8Array(fftSize)` time-domain `[0..255]`.
  - `soundtouchOffline.ts`: `SoundTouch` + `SimpleFilter` pulling interleaved stereo frames; duplicates mono channel 0 to L & R.

- [ ] **Step 4: Run tests to verify they pass**
  Run: `npx vitest run src/audio/bpmDetector.test.ts src/audio/fft.test.ts src/audio/waveformPeaks.test.ts src/audio/soundtouchOffline.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/audio/ && git commit -m "feat: add pure DSP modules (BPM, FFT, Reverb IR, Demo Synth, Peaks, Offline SoundTouch)"`

---

### Task 5: Shared Signal Chain, Hybrid Real-Time Audio Engine & Offline Renderer

**Files:**
- Create: `src/audio/audioChain.ts`, `src/audio/hybridAudioEngine.ts`, `src/audio/offlineRenderer.ts`
- Test: `src/audio/hybridAudioEngine.test.ts`

**Interfaces:**
- Consumes: `src/types/studio.ts`, `src/audio/math.ts`, `src/audio/reverbIr.ts`, `src/audio/soundtouchOffline.ts`, `@soundtouchjs/audio-worklet`
- Produces:
  - `src/audio/audioChain.ts`: `AudioEffectChain`, `createEffectChain(ctx: BaseAudioContext, includeAnalyser?: boolean): AudioEffectChain`, `applyParamsToChain(chain: AudioEffectChain, params: EditorParams, isOriginalBypass: boolean, currentTime?: number): void`
  - `src/audio/hybridAudioEngine.ts`: `HybridAudioEngine` (`loadBuffer`, `play`, `pause`, `seek`, `setLoop`, `updateParams`, `setABMode`, `getSourceTimeSeconds`, `getFrequencyData`, `getTimeDomainData`, `dispose`)
  - `src/audio/offlineRenderer.ts`: `computeOfflineRenderLength(durationSec: number, speed: number, reverbMix: number, reverbDecay: number, sampleRate: number): number`, `renderTransformedAudio(buffer: AudioBuffer, params: EditorParams, sampleRate: number): Promise<AudioBuffer>`

- [ ] **Step 1: Write failing test `src/audio/hybridAudioEngine.test.ts`**
  Mock Web Audio API nodes to assert:
  1. `createEffectChain` configures Bass `lowshelf @ 100Hz`, Treble `highshelf @ 6000Hz`, 5 peaking EQ filters `[60, 250, 1000, 4000, 12000]`, Soft Limiter (`threshold: -1.5`, `knee: 6`, `ratio: 12`, `attack: 0.003`, `release: 0.15`), and `AnalyserNode(fftSize: 2048, smoothingTimeConstant: 0.8)`.
  2. `applyParamsToChain(..., isOriginalBypass: true)` zeroes Bass/Treble/EQ/ReverbWet while keeping Dry at 1.
  3. `HybridAudioEngine` tracks canonical `sourceTimeSeconds` at `0.50×` and `2.00×`, clamps seeks to `[0, duration]`, and ramps gain over `15ms` on `setABMode` without NaN/negative time (Review Focus #2).
  4. `computeOfflineRenderLength` includes reverb tail only when `reverbMix > 0`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/audio/hybridAudioEngine.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `audioChain.ts`, `hybridAudioEngine.ts`, and `offlineRenderer.ts`**
  Ensure `HybridAudioEngine` registers `@soundtouchjs/audio-worklet/processor` lazily when switching to Unlinked mode, and `offlineRenderer.ts` runs `processWithSoundTouchOffline` before `OfflineAudioContext` when `params.linked === false`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run src/audio/hybridAudioEngine.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/audio/audioChain.ts src/audio/hybridAudioEngine.ts src/audio/offlineRenderer.ts src/audio/hybridAudioEngine.test.ts && git commit -m "feat: add shared audio chain, hybrid real-time engine, and offline renderer"`

---

### Task 6: Zustand Studio Stores

**Files:**
- Create: `src/stores/audioStore.ts`, `src/stores/editorStore.ts`, `src/stores/visualizerStore.ts`, `src/stores/videoMakerStore.ts`, `src/stores/libraryStore.ts`, `src/stores/uiStore.ts`
- Test: `src/stores/stores.test.ts`

**Interfaces:**
- Consumes: `src/types/studio.ts`, `src/audio/math.ts`, `src/audio/presets.ts`, `src/storage/studioStorage.ts`, `src/audio/hybridAudioEngine.ts`
- Produces:
  - `useAudioStore`: `buffer`, `fileName`, `duration`, `originalBpm`, `isBpmDetecting`, `isPlaying`, `isLooping`, `currentTime`, `peaks`, `loadAudioFile`, `loadDemoTrack`, `togglePlay`, `seek`, `setLoop`
  - `useEditorStore`: `params`, `abMode` (`'A' | 'B'`), `setSpeed`, `setPitch`, `toggleLink`, `setVolume`, `setBass`, `setTreble`, `setReverbMix`, `setReverbDecay`, `setEqBand`, `toggleEqBypass`, `resetEq`, `applyPreset`, `setABMode`, `toggleABMode`, `resetAll`
  - `useVisualizerStore`: `config` (`mode`, `colorScheme`, `artworkUrl`, `artworkBlob`, `dimPercent`, `blurPx`, `beatZoom`), setters
  - `useVideoMakerStore`: `config` (`aspectRatio`, `resolution`, `fps`, `title`, `subtitle`, `textPosition`), `isRendering`, `renderProgress`, `setConfig`
  - `useLibraryStore`: `projects`, `libraryItems`, `customPresets`, `storageUsage`, `refreshAll`, `saveCurrentProject`, `openProject`, `deleteProject`, `deleteLibraryItem`, `saveCustomPreset`, `deleteCustomPreset`
  - `useUiStore`: `activeRoute`, `projectId`, `projectName`, `isExportModalOpen`, `toasts`, `setRoute`, `setProjectName`, `addToast`, `dismissToast`

- [ ] **Step 1: Write failing test `src/stores/stores.test.ts`**
```ts
import 'fake-indexeddb/auto';
// Assertions:
// - Linked setSpeed(1.25) updates pitchSemitones to ~3.86; setPitch(0) updates speed to 1.0
// - toggleLink() switches linked: false and keeps speed/pitch independent
// - applyPreset('vocal-boost') sets linked: false, speed: 1.2, pitchSemitones: 4.0
// - toggleABMode() flips 'B' <-> 'A'
// - useLibraryStore.getState().refreshAll() loads saved projects/presets from IndexedDB
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/stores/stores.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement all 6 Zustand stores**
  Wire `editorStore` updates directly to `HybridAudioEngine` singleton (safely guarded in non-browser/test environments where `AudioContext` is absent).

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run src/stores/stores.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/stores/ && git commit -m "feat: add Zustand stores for audio, editor, visualizer, video maker, library, and UI"`

---

### Task 7: Shared 5-Mode `VisualizerRenderer` & Interactive `WaveformTimeline`

**Files:**
- Create: `src/visualizer/visualizerRenderer.ts`, `src/components/visualizer/VisualizerCanvas.tsx`, `src/components/visualizer/WaveformTimeline.tsx`
- Test: `src/visualizer/visualizerRenderer.test.ts`

**Interfaces:**
- Consumes: `src/types/studio.ts`, `src/audio/math.ts`, `src/stores/audioStore.ts`, `src/stores/editorStore.ts`, `src/stores/visualizerStore.ts`
- Produces:
  - `src/visualizer/visualizerRenderer.ts`: `VisualizerRenderer` with `renderFrame(ctx: CanvasRenderingContext2D, input: VisualizerFrameInput): void`
  - `src/components/visualizer/VisualizerCanvas.tsx`, `src/components/visualizer/WaveformTimeline.tsx`

- [ ] **Step 1: Write failing test `src/visualizer/visualizerRenderer.test.ts`**
```ts
// Using a lightweight mocked CanvasRenderingContext2D:
// - renders all 5 modes ('spectrum', 'bars', 'circular', 'beat', 'waveform')
//   across all 3 color schemes ('electric-blue', 'cyan-ice', 'dual-glow') without throwing
// - handles zeroed frequencyData/timeDomainData and max-255 data cleanly
// - renders optional title/subtitle overlay at 'top' and 'bottom'
// - uses only Deep Black / Navy / Electric Blue / Cyan colors (no purple hex)
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/visualizer/visualizerRenderer.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `VisualizerRenderer`, `VisualizerCanvas`, and `WaveformTimeline`**
  - `VisualizerRenderer`: draws deep navy/black backdrop or cover art (with blur, dim, and bass-driven `beatZoom` scale), then draws the selected visualizer mode, plus optional title/subtitle.
  - `VisualizerCanvas`: 60fps `requestAnimationFrame` loop pulling live FFT/time-domain data from `HybridAudioEngine`.
  - `WaveformTimeline`: canvas/SVG peak bars with pointer click & drag scrubbing, `JetBrains Mono` elapsed & transformed total duration (`duration / speed`), and transport buttons (`Play/Pause`, `Loop`, `-5s`, `+5s`).

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run src/visualizer/visualizerRenderer.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/visualizer/ src/components/visualizer/ && git commit -m "feat: add shared 5-mode VisualizerRenderer and interactive WaveformTimeline"`

---

### Task 8: Audio Export Pipeline (WAV & MP3 Worker) & `ExportAudioModal`

**Files:**
- Create: `src/export/wavEncoder.ts`, `src/export/mp3Worker.ts`, `src/export/mp3Encoder.ts`, `src/export/audioExporter.ts`, `src/components/export/ExportAudioModal.tsx`
- Test: `src/export/wavEncoder.test.ts`, `src/export/mp3Encoder.test.ts`

**Interfaces:**
- Consumes: `src/audio/offlineRenderer.ts`, `src/storage/studioStorage.ts`, `src/storage/fileSaveAdapter.ts`, `@breezystack/lamejs`
- Produces:
  - `src/export/wavEncoder.ts`: `encodeWav16Bit(channels: Float32Array[], sampleRate: number): Blob`
  - `src/export/mp3Encoder.ts`: `encodeMp3Pcm(channels: Float32Array[], sampleRate: number, bitrateKbps: Mp3BitrateOption, onProgress?: (p: number) => void): Promise<Blob>`
  - `src/export/audioExporter.ts`: `exportAudioProject(options: AudioExportOptions): Promise<{ blob: Blob; sizeBytes: number; savedToLibrary: boolean }>`
  - `src/components/export/ExportAudioModal.tsx`

- [ ] **Step 1: Write failing tests `src/export/wavEncoder.test.ts` and `src/export/mp3Encoder.test.ts`**
```ts
// wavEncoder.test.ts:
// - 44100 Hz stereo 1000 samples -> Blob size === 44 + 1000 * 4; header bytes 'RIFF' & 'WAVE'
// - mono input [Float32Array(500)] duplicates channel 0 to stereo (44 + 500 * 4 bytes, non-zero R channel) (Review Focus #1)

// mp3Encoder.test.ts:
// - encodes stereo 44100 Hz sine wave at 192 kbps into non-empty audio/mpeg Blob
// - encodes mono input cleanly without throwing (Review Focus #1)
```

- [ ] **Step 2: Run tests to verify they fail**
  Run: `npx vitest run src/export/wavEncoder.test.ts src/export/mp3Encoder.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement WAV encoder, MP3 Web Worker + encoder, `audioExporter.ts`, and `ExportAudioModal.tsx`**
  Ensure `mp3Encoder.ts` uses `mp3Worker.ts` in browser environments (with synchronous `@breezystack/lamejs` fallback when `Worker` is unavailable in unit tests). `ExportAudioModal` exposes format (`MP3`/`WAV`), bitrate (`128/192/256/320`), sample rate (`44100/48000`), editable filename (`<Name> [Nightcore].<ext>`), Save As / Download trigger, and `"Save to My Library"` checkbox (checked by default).

- [ ] **Step 4: Run tests to verify they pass**
  Run: `npx vitest run src/export/wavEncoder.test.ts src/export/mp3Encoder.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/export/ src/components/export/ && git commit -m "feat: add WAV and Worker MP3 audio export pipeline and ExportAudioModal"`

---

### Task 9: Music Video Maker Export Pipeline (WebCodecs + `mp4-muxer` & `MediaRecorder` Fallback)

**Files:**
- Create: `src/export/videoCapabilities.ts`, `src/export/videoExporter.ts`
- Test: `src/export/videoExporter.test.ts`

**Interfaces:**
- Consumes: `src/audio/offlineRenderer.ts`, `src/audio/fft.ts`, `src/visualizer/visualizerRenderer.ts`, `mp4-muxer`
- Produces:
  - `src/export/videoCapabilities.ts`: `VideoExportStrategy` (`'webcodecs-mp4' | 'mediarecorder-webm' | 'unsupported'`), `getVideoDimensions(aspect: VideoAspectRatio, resolution: VideoResolution): { width: number; height: number }`, `detectVideoExportStrategy(width: number, height: number, fps: VideoFps, sampleRate: number): Promise<VideoExportStrategy>`
  - `src/export/videoExporter.ts`: `VideoExportCancelledError`, `exportMusicVideo(options: VideoExportOptions): Promise<{ blob: Blob; format: 'mp4' | 'webm'; width: number; height: number }>`

- [ ] **Step 1: Write failing test `src/export/videoExporter.test.ts`**
```ts
// Assertions:
// - getVideoDimensions('16:9', '720p') -> { width: 1280, height: 720 }; ('9:16', '1080p') -> { width: 1080, height: 1920 }
// - detectVideoExportStrategy returns 'mediarecorder-webm' when VideoEncoder is undefined and MediaRecorder exists (Review Focus #5)
// - exportMusicVideo aborts cleanly with VideoExportCancelledError when AbortSignal is aborted mid-render, closing encoders without returning a partial blob (Review Focus #5)
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/export/videoExporter.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `videoCapabilities.ts` and `videoExporter.ts`**
  - WebCodecs path: render offline audio PCM → loop frames `0..totalFrames-1` computing deterministic FFT/waveform via `computeFrameSpectrumAndWave` → draw frame with `VisualizerRenderer` → `VideoFrame` + `VideoEncoder` (H.264 `avc1.42001f` / `avc1.4d002a`) + `AudioData` + `AudioEncoder` (AAC `mp4a.40.2`) → `mp4-muxer` `ArrayBufferTarget` → `Blob('video/mp4')`. Check `signal?.aborted` each frame and always close `VideoFrame`/`AudioData`/`VideoEncoder`/`AudioEncoder` in `finally`.
  - Fallback path: `canvas.captureStream(fps)` + `MediaStreamAudioDestinationNode` via `MediaRecorder` (`video/webm`).

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run src/export/videoExporter.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/export/videoCapabilities.ts src/export/videoExporter.ts src/export/videoExporter.test.ts && git commit -m "feat: add WebCodecs MP4 and MediaRecorder WebM video export pipeline"`

---

### Task 10: Studio Shell & Dashboard, My Projects, My Library, Presets, and Audio Tools (Soon) Views

**Files:**
- Create: `src/components/layout/StudioShell.tsx`, `src/components/layout/Sidebar.tsx`, `src/components/layout/TopHeader.tsx`, `src/views/DashboardView.tsx`, `src/views/ProjectsView.tsx`, `src/views/LibraryView.tsx`, `src/views/PresetsView.tsx`, `src/views/AudioToolsView.tsx`
- Test: `src/views/views.test.tsx`

**Interfaces:**
- Consumes: `src/stores/*`, `src/audio/presets.ts`, `src/storage/fileSaveAdapter.ts`
- Produces: Layout shell + 5 non-editor views (`DashboardView`, `ProjectsView`, `LibraryView`, `PresetsView`, `AudioToolsView`)

- [ ] **Step 1: Write failing test `src/views/views.test.tsx`**
```tsx
// Assertions using @testing-library/react:
// - Sidebar renders all 7 navigation items including 'Audio Tools' with 'Soon' badge
// - DashboardView renders 'Create Nightcore' dropzone and 'Try Demo Track' button
// - PresetsView renders all 7 built-in preset cards (Classic Nightcore .. Ultra Speed)
// - TopHeader renders editable project name, BPM badge, A/B Comparison toggle, Save, and Export buttons
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/views/views.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement `StudioShell`, `Sidebar`, `TopHeader`, and the 5 views**
  Use Deep Black `#050811` / Dark Navy `#0B1222` / Elevated `#111B30` surfaces, Electric Blue & Cyan accents, storage usage meter in Sidebar footer, and clean empty states in Projects & Library.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run src/views/views.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/components/layout/ src/views/ && git commit -m "feat: add StudioShell, Sidebar, TopHeader, and Dashboard/Projects/Library/Presets/AudioTools views"`

---

### Task 11: Nightcore Editor View & Music Video Maker View

**Files:**
- Create: `src/components/editor/PresetStrip.tsx`, `src/components/editor/CoreTransformDeck.tsx`, `src/components/editor/ToneAndEqDeck.tsx`, `src/views/EditorView.tsx`, `src/components/video/VideoSettingsPanel.tsx`, `src/views/VideoMakerView.tsx`
- Test: `src/views/editorAndVideo.test.tsx`

**Interfaces:**
- Consumes: `src/stores/*`, `src/components/visualizer/VisualizerCanvas.tsx`, `src/components/visualizer/WaveformTimeline.tsx`, `src/export/videoExporter.ts`
- Produces: `EditorView`, `VideoMakerView`

- [ ] **Step 1: Write failing test `src/views/editorAndVideo.test.tsx`**
```tsx
// Assertions using @testing-library/react:
// - EditorView renders all 5 visualizer mode buttons, PresetStrip, Speed/Pitch sliders + Link toggle,
//   Auto Nightcore BPM button, Volume/Bass/Treble/Reverb controls, and 5-band EQ with Bypass toggle
// - VideoMakerView renders 16:9 and 9:16 aspect ratio buttons, 720p/1080p, 30/60fps,
//   title/subtitle inputs, and 'Render Video' button
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run src/views/editorAndVideo.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement Editor components, `EditorView`, `VideoSettingsPanel`, and `VideoMakerView`**
  Include keyboard shortcuts (`Space` Play/Pause, `B` A/B toggle, `L` Loop) guarded against `INPUT`/`TEXTAREA` focus, plus live aspect-ratio preview stage in `VideoMakerView` using `VisualizerCanvas` and cancelable progress bar during video rendering.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run src/views/editorAndVideo.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/components/editor/ src/components/video/ src/views/EditorView.tsx src/views/VideoMakerView.tsx src/views/editorAndVideo.test.tsx && git commit -m "feat: add Nightcore Editor and Music Video Maker views"`

---

### Task 12: App Assembly, Error Boundaries, Toasts & Full End-to-End Verification

**Files:**
- Create: `src/components/common/ToastContainer.tsx`, `src/components/common/ErrorBoundary.tsx`, `src/App.tsx`, `src/main.tsx`

**Interfaces:**
- Consumes: All views, stores, `ExportAudioModal`, `StudioShell`
- Produces: Complete runnable NIGHTCORE STUDIO v1 SPA

- [ ] **Step 1: Implement `ToastContainer.tsx`, `ErrorBoundary.tsx`, `src/App.tsx`, and `src/main.tsx`**
  Initialize `useLibraryStore.getState().refreshAll()` on mount, route across all 7 sidebar views inside `StudioShell`, render `ExportAudioModal` when open, and wrap app in `ErrorBoundary`.

- [ ] **Step 2: Run full test suite, typecheck, and production build**
  Run: `npx vitest run`, `npx tsc --noEmit`, `npm run build`
  Expected: All unit/component tests PASS, zero TypeScript errors, clean `dist/` static build.

- [ ] **Step 3: Live browser verification**
  Start `npm run dev` and verify in browser:
  1. Dashboard loads in Deep Black/Dark Navy + Electric Blue/Cyan (no purple dominant).
  2. Click **Try Demo Track** → Editor opens, BPM badge appears, Play plays audio smoothly.
  3. Switch presets (*Classic Nightcore*, *Vocal Boost* unlinks Speed/Pitch, *Slowed + Reverb*), toggle **A/B Comparison**, cycle all 5 visualizer modes.
  4. Save project → reload page → project persists in **My Projects**.
  5. Export WAV & MP3 → downloads cleanly and appears in **My Library**.
  6. Open **Video Maker** → switch 16:9 / 9:16 → render short video → downloads `.mp4` (or `.webm` fallback) and saves to **My Library**.

- [ ] **Step 4: Commit**
  Run: `git add src/ && git commit -m "feat: assemble Nightcore Studio v1 app with error boundary and toasts"`
