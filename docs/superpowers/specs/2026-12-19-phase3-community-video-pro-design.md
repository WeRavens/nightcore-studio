# Desain Sistem: NIGHTCORE STUDIO Fase 3 — Komunitas & Video Maker Pro

**Tanggal:** 2026-12-19  
**Target Deployment:** Static Web App + PWA (`https://nightcore.weravens.com/`)  
**Dependensi Baru:** 0 (murni TypeScript + Canvas 2D)

## 1. Tujuan & Ruang Lingkup
1. **Shareable Preset URL (`?preset=v1.<base64url>`):** Serialisasi preset ke payload JSON ringkas yang di-encode Base64URL tanpa padding, validasi & clamping ketat saat dimuat di `App.tsx`, tombol **Share Preset** di Editor & Presets, dan `SharedPresetBanner` dengan aksi 1-klik **Save to My Presets**.
2. **Synced Lyrics (`.lrc` & `.srt`):** Parser lokal mendukung multi-timestamp LRC, tag `[offset:]`, format SRT multi-baris + pembersihan tag HTML, penskalaan otomatis terhadap kecepatan Nightcore (`playbackTimeSec * speed + offsetSec`), dan slider offset manual `-5.0s..+5.0s`.
3. **Efek Partikel Deterministik (`rain`, `snow`, `sparks`):** Dihitung secara deterministik dari `timeSeconds` dan `bassEnergy` di Canvas 2D agar identik antara live preview Editor/Video Maker dan ekspor offline WebCodecs MP4 / MediaRecorder WebM.

## 2. Batasan
- 100% client-side, tanpa server, tanpa `Math.random()` saat menggambar partikel per frame.
- Palet warna ketat: Deep Black `#050811`, Dark Navy `#0B1222`, Elevated `#111B30`, Electric Blue `#2563EB`/`#3B82F6`, Cyan `#06B6D4`/`#22D3EE` (tanpa ungu).
