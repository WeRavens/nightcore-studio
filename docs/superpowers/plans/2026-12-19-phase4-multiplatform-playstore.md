# Phase 4 Implementation Plan: Multi-Platform (Tauri v2 Desktop & Google Play Store Android `.aab`)

**Spec:** `docs/superpowers/specs/2026-12-19-phase4-multiplatform-playstore-design.md`

- [ ] **Task 1:** Capacitor 9 & Tauri v2 deps, `package.json` `1.0.0` + scripts, `.gitignore`, `src/platform/nativeBridge.ts` (chunked `writeFile` + `appendFile` Capacitor bridge & Tauri dialog+fs bridge), `saveExportedBlob` across exporters, `buildPresetShareUrl` native origin override, `src/platform/mobileLifecycle.ts`, Android 15 `viewport-fit=cover` + safe-area CSS, `public/privacy.html` + Sidebar link, and unit tests.
- [ ] **Task 2:** `capacitor.config.ts`, `android/` scaffold (`minSdk 26`, `compileSdk`/`targetSdk 36`), release signing via env/`keystore.properties`, ProGuard rules, AndroidManifest permission audit, adaptive launcher icons, Play Store marketing assets (`store-assets/`), and `docs/PLAY_STORE_RELEASE_GUIDE.md`.
- [ ] **Task 3:** `src-tauri/` desktop wrapper (`tauri.conf.json`, `Cargo.toml`, `build.rs`, `src/lib.rs`, `src/main.rs`, minimal `capabilities/default.json`, desktop icons), `cargo check` verification, Node 24 bump in `ci-deploy.yml`, and `.github/workflows/release-multiplatform.yml`.
- [ ] **Step 4:** Whole-branch review (`pro`), fix any findings, merge PR to `main`, deploy updated Web/Privacy Policy to `https://nightcore.weravens.com/`, and run live QA.
