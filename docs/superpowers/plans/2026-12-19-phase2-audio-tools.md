# Phase 2 Implementation Plan: MVP 6 — Advanced Audio Tools & Lossless FLAC Export

**Spec:** `docs/superpowers/specs/2026-12-19-phase2-audio-tools-design.md`

- [ ] **Task 1:** Canonical `'flac'` types, `fflate` dependency, `uiStore.exportOverride`, non-destructive `audioStore` (`originalBuffer`, `isBufferModified`, `replaceActiveBuffer`, `restoreOriginalBuffer`), and remove `Soon` badge from `Audio Tools` in `Sidebar`.
- [ ] **Task 2:** Pure-TS RFC 9639 16-bit stereo FLAC encoder (`src/export/flacEncoder.ts` + `src/export/flacWorker.ts`), `audioExporter.ts` (`bypassEditorDsp` + `'flac'`), `ExportAudioModal.tsx` (FLAC option + override mode), and `LibraryView.tsx` (`'flac'` support).
- [ ] **Task 3:** Trim & Fade DSP (`src/audio/trimFade.ts`) & ITU-R BS.1770-4 Loudness Normalizer (`src/audio/loudness.ts`) with unit tests.
- [ ] **Task 4:** Batch Nightcore Processor (`src/export/batchProcessor.ts` with `fflate` ZIP bundler) & persistent `useBatchStore` (`src/stores/batchStore.ts`) with unit tests.
- [ ] **Task 5:** Full `AudioToolsView` workspace (`TrimFadePanel.tsx`, `LoudnessPanel.tsx`, `BatchProcessorPanel.tsx`, `AudioToolsView.tsx`) + `vite.config.ts` `fflate` chunking + `src/views/audioTools.test.tsx`.
- [ ] **Step 2:** Whole-branch review (`pro`), fix any findings, merge PR to `main`, deploy to Cloudflare Pages (`nightcore-studio`), and run live smoke test at `https://nightcore.weravens.com/`.
