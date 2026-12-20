# Native Android Stage 1 Design Spec — NIGHTCORE STUDIO (`android-native/`)

- **Date:** 2026-12-20
- **Studio:** WeRavens (`https://nightcore.weravens.com/`)
- **Stack:** Kotlin + Jetpack Compose (Material 3) + AndroidX Media3 (ExoPlayer + `MediaSessionService`)
- **Application ID (debug side-by-side):** `com.weravens.nightcorestudio.native` (`versionName = 3.0.0-native`)

## Goals
1. Pure native Android app (zero WebView) delivering 60–120Hz UI/UX with Bottom Navigation, persistent Mini-Player, and swipe-up Full-Screen Now Playing sheet.
2. Instant device music discovery (`MediaStore.Audio` + single-file `OpenDocument` fallback) with Album Art thumbnails (`LruCache`).
3. Background playback with Lockscreen / Notification / Headset controls via Media3 `MediaSessionService`.
4. Real-time Speed & Pitch (`PlaybackParameters`), Link toggle, A/B Original bypass, 7 Nightcore presets, Hardware 5-band Equalizer + Bass Boost, and zero-permission PCM `SpectrumAudioProcessor` driving 3 live visualizer modes (`Spectrum`, `Circular`, `Waveform`).
5. Palette invariants: Deep Black `#050811`, Dark Navy `#0B1222`, Elevated `#111B30`, Electric Blue `#2563EB`/`#3B82F6`, Cyan `#06B6D4`/`#22D3EE`, Emerald `#10B981`, Amber `#F59E0B` — zero dominant purple.
