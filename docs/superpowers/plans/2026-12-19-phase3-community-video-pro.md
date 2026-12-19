# Phase 3 Implementation Plan: Shareable Preset URL & Video Maker Pro

**Spec:** `docs/superpowers/specs/2026-12-19-phase3-community-video-pro-design.md`

- [x] **Task 1:** `ParticleEffect` & `LyricCue` types (`src/types/studio.ts`), `src/audio/presetShare.ts`, `uiStore.sharedPresetBanner`, `SharedPresetBanner.tsx`, `App.tsx` URL `?preset=` hydration, and Share buttons in `PresetStrip.tsx` & `PresetsView.tsx`.
- [x] **Task 2:** Synced `.lrc` & `.srt` parser + speed-aware lookup (`src/video/lyricsParser.ts`) with TDD tests.
- [x] **Task 3:** Deterministic particle layer (`src/visualizer/particleLayer.ts`), lyrics & particle rendering in `VisualizerRenderer`, `VisualizerCanvas`, and `videoExporter.ts`.
- [x] **Task 4:** Video Maker Pro UI (`videoMakerStore.ts`, `VideoSettingsPanel.tsx`, `VideoMakerView.tsx`) + tests.
- [ ] **Step 2:** Whole-branch review (`pro`), fix any findings, merge PR to `main`, deploy to Cloudflare Pages, and run live browser QA on `https://nightcore.weravens.com/`.
