# Desain Sistem: NIGHTCORE STUDIO Fase 4 — Multi-Platform (Tauri v2 Desktop & Google Play Store Android `.aab`)

**Tanggal:** 2026-12-19  
**Nama Produk:** NIGHTCORE STUDIO — *An Audio Transformation Studio*  
**Identifier / Package Name:** `com.weravens.nightcorestudio`  
**Ukuran Proyek:** Proyek Penuh — Fase 4 (Multi-Platform & Play Store Readiness)  
**Web / PWA Produksi:** `https://nightcore.weravens.com/`

---

## 1. Ringkasan & Visi Fase 4

Fase 4 membawa seluruh fitur **NIGHTCORE STUDIO** (Editor real-time, 7 Preset + Shareable Preset URL, 5-Mode Visualizer, Audio Tools MVP 6, FLAC/MP3/WAV Worker, Video Maker Pro dengan lirik `.lrc`/`.srt` & efek partikel) dari web PWA menjadi aplikasi native siap distribusi untuk:
1. **Android siap unggah Google Play Store (`.aab`):** Dibungkus secara offline penuh menggunakan **Capacitor 9** agar tidak bergantung pada koneksi internet maupun browser Chrome eksternal, dengan *native file/share bridge* untuk ekspor audio/video/ZIP, kepatuhan Android 15 edge-to-edge, `targetSdk >= 35`, Kebijakan Privasi live, aset Play Store, dan konfigurasi *signed release bundle*.
2. **Desktop Windows & Linux:** Dibungkus ringan menggunakan **Tauri v2** (`src-tauri/`) dengan dialog simpan file native.

Seluruh platform tetap berbagi **satu codebase React + TypeScript + Vite**.

---

## 2. Identitas & Target Rilis

| Atribut | Nilai |
| :--- | :--- |
| **App Name** | `NIGHTCORE STUDIO` |
| **Package / Bundle ID** | `com.weravens.nightcorestudio` |
| **Initial Version** | `1.0.0` (`package.json` dinaikkan ke `1.0.0`; `versionCode = 1`, override via env `ANDROID_VERSION_CODE` / `ANDROID_VERSION_NAME`) |
| **Android Output** | Signed Android App Bundle (`.aab` via `bundleRelease`) |
| **Android SDK** | `minSdk = 26` (Android 8.0+, default Capacitor 9), `compileSdk = 37` / `targetSdk = 37` (default Capacitor 9 — memenuhi syarat Google Play Store per Agustus 2026) |
| **Node.js Toolchain** | Node.js `24` (syarat Capacitor 9; lokal sudah `v24.15.0`) |
| **Desktop Output** | Windows (`.msi` / `.exe`, unsigned untuk v1) & Linux (`.AppImage` / `.deb`) via Tauri v2 |
| **Privacy Policy URL** | `https://nightcore.weravens.com/privacy.html` (kontak resmi: `WeRavens` / `dev.weravens@gmail.com`) |

---

## 3. Goals, Non-Goals, Anti-Goals & Constraints

### Goals
- **Native File Save Bridge:** Ekspor MP3, WAV, FLAC, MP4, WebM, dan Batch ZIP bekerja mulus di Android (via Capacitor Filesystem + Share Sheet tanpa izin `WRITE_EXTERNAL_STORAGE`) maupun di Tauri Desktop (via native Save Dialog + FS write).
- **Kepatuhan Google Play Store Lengkap:**
  - Format `.aab` release signing (membaca kredensial dari env var atau `android/keystore.properties` yang di-ignore Git).
  - Zero dangerous permissions (tanpa `WRITE_EXTERNAL_STORAGE`, `READ_EXTERNAL_STORAGE`, `CAMERA`, atau `RECORD_AUDIO`).
  - Halaman Kebijakan Privasi resmi di `public/privacy.html` dan tautan langsung di footer aplikasi.
  - Safe-area inset untuk Android 15 edge-to-edge & status bar gelap `#050811`.
  - Penanganan tombol *Back* Android (menutup modal → kembali ke Dashboard → keluar aplikasi).
  - Adaptive launcher icons (`mipmap-*`), aset Play Store (`store-assets/play-store-icon-512.png` & `store-assets/feature-graphic-1024x500.png`), serta panduan upload Play Console (`docs/PLAY_STORE_RELEASE_GUIDE.md`).
- **Tauri v2 Desktop:** Konfigurasi `src-tauri/` dengan izin minimal (`core:default`, `dialog:allow-save`, `fs:allow-write-file`) dan ikon desktop.
- **CI Multi-Platform:** Workflow GitHub Actions (`.github/workflows/release-multiplatform.yml`) untuk membuild artifak Android `.aab`/`.apk` (JDK 21 + Android SDK), Windows `.msi`/`.exe`, dan Linux `.AppImage`/`.deb`.

### Non-Goals (Fase 4)
- Tidak menyertakan build iOS/macOS App Store.
- Tidak menyimpan keystore, password, atau kredensial signing di repositori Git.
- Tidak menyematkan binary native FFmpeg C/Rust (tetap memakai mesin Web Audio + WebCodecs + Pure-TS FLAC/MP3/WAV agar ukuran installer tetap kecil; di runtime seperti Linux WebKit2GTK atau Android WebView lama yang tidak mendukung WebCodecs/MediaRecorder, *Video Maker* menampilkan status `'unsupported'` yang sudah ada dengan rapi).
- Tidak memakai foreground service/wake lock latar belakang di Fase 4 (pemutaran & render berjalan saat aplikasi di *foreground* sehingga tidak memerlukan izin `FOREGROUND_SERVICE` tambahan di Play Console).
- Tidak menambahkan Android App Links / incoming `?preset=` deep-linking di Fase 4 (`buildPresetShareUrl` di native selalu menghasilkan tautan web `https://nightcore.weravens.com/?preset=...`).

### Anti-Goals
- Aplikasi Android ditolak Play Store karena izin penyimpanan lama, `targetSdk < 35`, atau tidak adanya halaman Kebijakan Privasi.
- Tombol Export gagal diam-diam di Android WebView karena hanya memanggil `<a download="blob:...">`.
- Regresi pada versi Web/PWA (`https://nightcore.weravens.com/`) atau test suite Vitest (jsdom).

### Constraints
- Seluruh plugin native (`@capacitor/*`, `@tauri-apps/*`) harus di-load via dynamic import yang aman terhadap browser web dan lingkungan test jsdom.
- Keystore dan file hasil build native (`*.jks`, `*.keystore`, `android/keystore.properties`, `android/app/build/`, `src-tauri/target/`) wajib di-ignore di `.gitignore`.

---

## 4. Pendekatan yang Dipertimbangkan (Approaches)

| Pendekatan | Ringkasan | Trade-off | Status |
| :--- | :--- | :--- | :--- |
| **1. Tauri v2 (Desktop) + Capacitor 9 (Android `.aab` Offline)** | Aset `dist/` dibundel langsung ke dalam `.aab` Android dan installer Tauri Desktop; ekspor file memakai plugin native (`@capacitor/filesystem` + `@capacitor/share`, `@tauri-apps/plugin-dialog` + `@tauri-apps/plugin-fs`). | Aplikasi Android 100% offline mandiri (paling aman untuk review Play Store), ekspor file native mulus tanpa izin penyimpanan berbahaya, satu codebase UI. | **DIPILIH** |
| **2. Tauri v2 + TWA / Bubblewrap** | Android hanya membungkus URL `https://nightcore.weravens.com` melalui Chrome layar penuh. | Ukuran `.aab` sangat kecil (~1 MB), tetapi bergantung Chrome default di perangkat pengguna, integrasi ekspor file terbatas, dan wajib menyinkronkan SHA-256 Play App Signing ke `assetlinks.json`. | Ditolak |

---

## 5. Spesifikasi Teknis Mendetail

### 5.1 Platform Detection & Native File Save Bridge
- **`src/platform/nativeBridge.ts`:**
  - `isTauriRuntime(): boolean` — memeriksa `typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window`.
  - `isCapacitorNative(): boolean` — memeriksa keberadaan `window.Capacitor?.isNativePlatform?.() === true` secara aman.
  - `blobToBase64Chunked(blob: Blob): Promise<string>` — konversi `ArrayBuffer` ke Base64 dalam potongan *chunk* kelipatan 3 byte (`32766` byte/chunk) agar file audio/video besar (10–50+ MB) tidak memicu *Maximum call stack size exceeded*.
  - `saveWithTauri(blob, suggestedName, mimeType): Promise<'picker' | 'cancelled'>` — dynamic import `@tauri-apps/plugin-dialog` (`save`) dan `@tauri-apps/plugin-fs` (`writeFile`).
  - `saveWithCapacitor(blob, suggestedName, mimeType): Promise<'download' | 'cancelled'>` — dynamic import `@capacitor/filesystem` + `@capacitor/share`: menulis file ke `Directory.Cache` secara **bertahap (chunked)** menggunakan `Filesystem.writeFile` untuk chunk pertama lalu `Filesystem.appendFile` untuk chunk berikutnya (masing-masing potongan kelipatan 3 byte ~768 KB agar string Base64 di bridge Java tetap ringan dan bebas OOM pada file WAV/FLAC/MP4 besar!), lalu memanggil `Share.share({ title: suggestedName, url: uri, dialogTitle: 'Save or Share Export' })`.
- **`src/storage/fileSaveAdapter.ts`:**
  - Mengekspor `saveExportedBlob(blob, suggestedName, mimeType): Promise<'picker' | 'download' | 'cancelled'>` yang mengarahkan secara async ke: `saveWithTauri` (Tauri), `saveWithCapacitor` (Capacitor), atau `downloadBlob` (Web `<a download>`).
  - `audioExporter.ts`, `VideoMakerView.tsx`, dan `batchStore.ts` (`downloadAllZip` & `downloadSingleItem`) memanggil `saveExportedBlob` agar status sukses/batal/error di native akurat.
  - `downloadBlob` tetap dipertahankan untuk kompatibilitas backward dengan caller Web/test lama.
- **`src/audio/presetShare.ts`:**
  - Pada runtime native (`isTauriRuntime()` atau `isCapacitorNative()`), `buildPresetShareUrl` selalu menggunakan origin produksi `https://nightcore.weravens.com/` agar tautan yang dibagikan tidak pernah berisi `localhost`.

### 5.2 Ergonomi Mobile Android & Lifecycle
- **`index.html`:** Tambah `viewport-fit=cover` pada meta viewport.
- **`src/index.css`:** Tambah utility & safe-area padding (`padding-top: env(safe-area-inset-top)`, `padding-bottom: env(safe-area-inset-bottom)`) untuk layar notch dan gesture bar Android 15 edge-to-edge.
- **`src/platform/mobileLifecycle.ts`:**
  - `initMobileLifecycle()`: dipanggil sekali pada mount di `App.tsx`; jika `isCapacitorNative()`:
    - Mengatur status bar gelap `#050811` (`Style.Dark`) melalui `@capacitor/status-bar`.
    - Mendaftarkan handler tombol *Back* Android melalui `@capacitor/app`:
      1. Jika `useUiStore.getState().isExportModalOpen` → tutup modal ekspor.
      2. Jika `activeRoute !== 'dashboard'` → navigasi ke `'dashboard'`.
      3. Jika sudah di `'dashboard'` → panggil `App.exitApp()`.
  - Mengembalikan fungsi cleanup untuk melepas listener saat unmount.

### 5.3 Kepatuhan Google Play Store
- **`public/privacy.html`:** Halaman Kebijakan Privasi resmi (`WeRavens`, kontak: `dev.weravens@gmail.com`) yang menjelaskan bahwa seluruh pemrosesan audio/video berjalan 100% lokal di perangkat, tidak ada akun pengguna, tidak ada unggah audio ke server, dan data proyek disimpan lokal (IndexedDB / app storage).
- **Tautan Privacy Policy di UI:** Tambahkan tautan halus `Privacy Policy` di footer `Sidebar.tsx` (di Web membuka `/privacy.html` tab baru; di Capacitor/Tauri membuka `https://nightcore.weravens.com/privacy.html` melalui browser eksternal / window baru agar pengguna tidak terjebak di halaman statis).
- **`capacitor.config.ts`:**
  - `appId: 'com.weravens.nightcorestudio'`
  - `appName: 'NIGHTCORE STUDIO'`
  - `webDir: 'dist'`
  - `android: { backgroundColor: '#050811', allowMixedContent: false }`
- **Proyek `android/` (via `npx cap add android`):**
  - `android/app/build.gradle`: `compileSdk` / `targetSdk >= 35`, `minSdk >= 24`, `versionCode`/`versionName` dinamis dari Gradle property atau env `ANDROID_VERSION_CODE`/`ANDROID_VERSION_NAME`, `signingConfigs.release` membaca dari env var atau git-ignored `android/keystore.properties` (fallback aman tanpa crash saat debug/unsigned CI check), `minifyEnabled true` + `shrinkResources true` dengan aturan ProGuard aman Capacitor.
  - `android/app/src/main/AndroidManifest.xml`: zero dangerous permissions (tanpa `WRITE_EXTERNAL_STORAGE`/`READ_EXTERNAL_STORAGE`/`CAMERA`/`RECORD_AUDIO`), `FileProvider` terkonfigurasi untuk berbagi file ekspor dari cache.
  - Adaptive launcher icons (`res/mipmap-*`) dan splash screen `#050811`.
- **Aset Play Store (`store-assets/`):**
  - `store-assets/play-store-icon-512.png` (`512×512` PNG).
  - `store-assets/feature-graphic-1024x500.png` (`1024×500` PNG — Deep Black/Dark Navy + Electric Blue/Cyan, tanpa ungu).
- **Dokumentasi Rilis (`docs/PLAY_STORE_RELEASE_GUIDE.md`):**
  - Panduan membuat upload keystore (`keytool`), mengisi `android/keystore.properties` & GitHub Secrets, menjalankan `npm run android:bundle`, mengisi form *Data Safety* Play Console (No data collected / No data shared), URL Privacy Policy `https://nightcore.weravens.com/privacy.html`, serta checklist pengujian *Internal Testing Track* sebelum rilis produksi.

### 5.4 Desktop Tauri v2 (`src-tauri/`)
- **`src-tauri/tauri.conf.json`:** `productName: "NIGHTCORE STUDIO"`, `version: "1.0.0"`, `identifier: "com.weravens.nightcorestudio"`, `build.frontendDist: "../dist"`, `build.devUrl: "http://localhost:5173"`, `beforeDevCommand: "npm run dev"`, `beforeBuildCommand: "npm run build"`, window `1280×800` (min `900×640`).
- **`src-tauri/Cargo.toml`, `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/build.rs`:** Mendaftarkan `tauri-plugin-dialog` dan `tauri-plugin-fs`.
- **`src-tauri/capabilities/default.json`:** Izin minimal (`core:default`, `dialog:allow-save`, `fs:allow-write-file`).
- **`src-tauri/icons/`:** Ikon desktop (`icon.ico`, `icon.png`, `32x32.png`, `128x128.png`).
- **Scripts `package.json`:**
  - `android:sync`: `npm run build && cap sync android`
  - `android:bundle`: `npm run build && cap sync android && cd android && ./gradlew bundleRelease`
  - `desktop:dev`: `tauri dev`
  - `desktop:build`: `tauri build`

### 5.5 CI Multi-Platform (`.github/workflows/release-multiplatform.yml`)
- Trigger: `push.tags: ['v*']` dan `workflow_dispatch`.
- **Job `build-android` (`ubuntu-latest`):** Node `24` + Temurin JDK 21 + Android SDK (`platforms;android-36`, `build-tools;36.0.0`) + `npm ci` + `npm run build` + `npx cap sync android` + `./gradlew bundleRelease` (signed otomatis jika secret `ANDROID_KEYSTORE_BASE64` tersedia, atau unsigned check jika belum diset) → upload artifact `.aab`.
- **Job `build-desktop-windows` (`windows-latest`):** Node `24` + Rust stable + `npm ci` + `npx tauri build` → upload `.msi` / `.exe`.
- **Job `build-desktop-linux` (`ubuntu-latest`):** Node `24` + Rust stable + dependensi system WebKit2GTK + `npm ci` + `npx tauri build` → upload `.AppImage` / `.deb`.

---

## 6. Yang Diserahkan ke Builder
- Penulisan detail ProGuard rules yang tepat untuk Capacitor 9 & plugin.
- Penyesuaian minor pada struktur `android/app/src/main/res/` adaptive icon XML (`ic_launcher.xml`, `ic_launcher_background.xml`, `ic_launcher_foreground.xml`).
- Verifikasi unit test Vitest untuk `nativeBridge.ts` (`blobToBase64Chunked`, platform detection) dan `mobileLifecycle.ts` (handler Back button) tanpa ketergantungan runtime native.
