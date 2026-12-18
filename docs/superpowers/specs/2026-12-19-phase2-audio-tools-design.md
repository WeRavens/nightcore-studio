# Desain Sistem: NIGHTCORE STUDIO Fase 2 — MVP 6 (Advanced Audio Tools & Ekspor FLAC)

**Tanggal:** 2026-12-19  
**Nama Produk:** NIGHTCORE STUDIO — *An Audio Transformation Studio*  
**Ukuran Proyek:** Proyek Penuh — Fase 2 (MVP 6)  
**Target Deployment:** Static Web App + PWA Offline (`https://nightcore.weravens.com/`)

---

## 1. Ringkasan & Tujuan Fase 2 (Intent & Scope)

Fase 2 mengaktifkan menu **Audio Tools** di sidebar (melepas badge `Soon`) menjadi ruang kerja utilitas audio profesional yang berjalan **100% lokal di browser**, serta menghadirkan dukungan **Ekspor FLAC (16-bit Lossless)** di *Export Studio* maupun *Batch Nightcore*.

Empat kapabilitas inti pada Fase 2:
1. **Trim & Fade Studio:** Pemotongan lagu non-destruktif berbasis waveform dengan *Fade In / Fade Out* (`0–10 detik`), preview bagian terpilih, *Apply to Editor* (disertai *Restore Original*), serta ekspor langsung.
2. **Loudness Normalizer (LUFS):** Pengukuran *Integrated LUFS* (ITU-R BS.1770-4 K-weighted) dan *Sample Peak dBFS*, serta normalisasi aman menuju target loudness dengan soft-limiter true-peak ceiling `-1.0 dBFS`.
3. **Batch Nightcore Processor (ZIP):** Pemrosesan banyak file audio secara berurutan dengan preset pilihan + opsi *Auto Nightcore BPM* per lagu, progress & pembatalan aman (*Cancel*), isolasi error per lagu, dan unduhan bundel `.zip`.
4. **Ekspor FLAC Lossless:** Encoder 16-bit stereo FLAC standar RFC 9639 di Web Worker untuk *Export Studio* (`MP3` / `WAV` / `FLAC`) dan *Batch Nightcore*, termasuk pemutaran & penyimpanan `.flac` di *My Library*.

---

## 2. Tujuan, Non-Tujuan, Anti-Tujuan & Kendala

### Goals
- Seluruh utilitas di **Audio Tools** beroperasi penuh secara lokal tanpa unggah file ke server.
- Operasi **Trim & Fade** dan **Loudness Normalizer** bersifat non-destruktif pada lagu yang sedang dimuat: pengguna selalu dapat menekan **Restore Original** untuk kembali ke audio sumber asli.
- **Ekspor FLAC** menghasilkan bitstream RFC 9639 valid yang dapat diputar di browser modern, VLC, dan FFmpeg, dengan ukuran file ~35–45% lebih hemat dari WAV tanpa kehilangan data (*bit-exact lossless*).
- **Batch Nightcore** memproses antrean secara sekuensial agar RAM browser tetap aman, mengisolasi kegagalan decode pada satu file agar tidak menggagalkan file lain, dan membungkus hasil ke `.zip` memakai `fflate`.

### Non-Goals (Di Luar Fase 2)
- Tidak menyertakan *AI Stem Separation* (ONNX/WebGPU), *Formant Preservation*, atau *Key/Camelot Detection* agar ukuran bundle tetap sangat ringan dan kompatibel di semua perangkat.
- Tidak memakai `ffmpeg.wasm` atau `libflacjs` (Emscripten WASM), sehingga tidak membutuhkan header `COOP`/`COEP` dan tetap kompatibel penuh dengan PWA offline.

### Anti-Goals
- UI membeku saat encode FLAC atau memproses batch 10+ lagu.
- Satu file rusak/tidak didukung menghentikan seluruh antrean batch.
- Trim/Normalize menimpa audio asli secara permanen tanpa opsi *Restore Original*.
- Warna dominan ungu (tetap ketat Deep Black `#050811`, Dark Navy `#0B1222`, Elevated `#111B30`, Electric Blue `#2563EB`/`#3B82F6`, Cyan `#06B6D4`/`#22D3EE`).

### Constraints
- 100% client-side, tanpa backend, tanpa header `COOP`/`COEP`.
- Kompatibel dengan Workbox PWA offline (`vite-plugin-pwa`) dan unit test Vitest (jsdom + Node).

---

## 3. Pendekatan Teknis yang Dipertimbangkan (Approaches)

| Pendekatan | Ringkasan | Trade-off | Status |
| :--- | :--- | :--- | :--- |
| **1. Pure TypeScript DSP + FLAC Worker (RFC 9639) + `fflate`** | Encoder FLAC 16-bit stereo (Fixed LPC order 0–4 + Rice coding + CRC-8/16 + MD5) ditulis murni dalam TypeScript di Web Worker; `fflate` (~8 kB ESM) untuk bundel `.zip`. | Tambahan bundle sangat kecil (~15 kB), 100% lossless standar FLAC, bebas masalah loader WASM di Vite ES Worker & PWA cache, mudah diuji. Rasio kompresi ~5–8% lebih besar dari level-8 C `libFLAC`. | **DIPILIH** |
| **2. `libflacjs` (Emscripten WASM) + `jszip`** | Memakai port Emscripten WASM dari `libFLAC` dan `jszip`. | Mendukung level kompresi C `libFLAC` 0–8, tetapi menambah +300–500 kB aset WASM dan wrapper CJS rentan error path di Vite ES Worker + Service Worker PWA. | Ditolak |

---

## 4. Spesifikasi Teknis Mendetail

### 4.1 Perubahan Tipe, Store & Navigasi Inti
- **`src/types/studio.ts`:**
  - `AudioExportFormat = 'mp3' | 'wav' | 'flac'`
  - `LibraryItemRecord.format`: `'mp3' | 'wav' | 'flac' | 'mp4' | 'webm'`
- **`src/stores/audioStore.ts` (`[Usulan Arsitek]`):**
  - Tambahkan `originalBuffer: AudioBuffer | null` dan `isBufferModified: boolean`.
  - Saat `loadAudioFile`, `loadDemoTrack`, atau `loadProjectAudio` berhasil, `originalBuffer` diset sama dengan `buffer` awal dan `isBufferModified = false`.
  - Tambahkan `replaceActiveBuffer(newBuffer: AudioBuffer)`: mengganti `buffer` aktif di store dan `HybridAudioEngine`, mereset `currentTime` ke `0`, menghitung ulang `peaks` & `duration`, meng-encode ulang `audioBlob` ke WAV (`encodeWav16Bit`) agar tombol **Save** di header selalu menyimpan audio yang sinkron dengan `duration` & `originalBpm` terbaru (tidak perlu migrasi skema Dexie v2), menandai `isBufferModified = true`, serta menjalankan ulang deteksi BPM.
  - Tambahkan `restoreOriginalBuffer()`: mengembalikan `buffer` ke `originalBuffer` (selama sesi aktif), mereset `isBufferModified = false`, dan memperbarui engine/peaks/BPM.
- **`src/components/layout/Sidebar.tsx`:**
  - Lepas `badge: 'Soon'` pada item navigasi `Audio Tools` (dan perbarui test di `src/views/views.test.tsx`).

### 4.1.1 Jalur DSP vs. Raw Buffer untuk Audio Tools (`[Usulan Arsitek]`)
- **Trim & Fade** dan **Loudness Normalizer** beroperasi pada **raw `audioStore.buffer`** (alat persiapan/mastering sumber).
- **Preview Selection (Trim & Fade)** memutar klip hasil potong secara langsung melalui `AudioBufferSourceNode` bersih (melewati rantai efek Editor) agar pengguna mendengar potongan aslinya.
- **Export Trimmed** dan **Export Normalized** membuka `ExportAudioModal` dalam mode `bypassEditorDsp: true` (dengan `overrideBuffer` dan `overrideTitle`) sehingga file ekspor mempertahankan potongan tepat dan target `-14 / -11 / -9 LUFS` + ceiling `-1.0 dBFS` secara akurat tanpa diubah ulang oleh EQ/Limiter Editor.
- **Apply to Editor** memanggil `replaceActiveBuffer(newBuffer)` agar hasil trim/normalisasi menjadi sumber aktif di *Nightcore Editor*.

### 4.2 Ekspor FLAC Lossless (`src/export/flacEncoder.ts` & `src/export/flacWorker.ts`)
- **Normalisasi Input:** Menggunakan `resolveStereoChannels` & `floatSampleToInt16` (sama dengan `wavEncoder.ts`): input mono otomatis diduplikasi ke L/R, nilai `NaN`/`±Infinity` di-clamp ke `0`, dan dikonversi ke PCM 16-bit signed integer.
- **Struktur Bitstream RFC 9639:**
  - Magic header 4-byte `fLaC`.
  - `STREAMINFO` metadata block 34-byte (`lastBlock = true`, `minBlockSize = maxBlockSize = 4096`, `sampleRate` `44100` atau `48000 Hz`, `channels = 2`, `bitsPerSample = 16`, `totalSamples` tepat, dan **MD5 16-byte** dari PCM 16-bit little-endian interleaved).
  - Stream frame berurutan (`blockSize = 4096` atau sisa sample pada frame terakhir): sync code `0x3FFE`, fixed blocksize strategy, UTF-8 coded frame number, CRC-8 (`0x07`) header, pemilihan subframe terbaik per channel (`CONSTANT`, `FIXED` LPC order 0–4 dengan Rice coding optimal, atau `VERBATIM` fallback), padding nol hingga byte boundary, dan CRC-16 (`0x8005`) footer.
- **Worker & Integrasi:**
  - `encodeFlacPcm(channels, sampleRate, onProgress?)` dijalankan di `flacWorker.ts` dengan *transferable buffers* (fallback sinkron saat `Worker` tidak tersedia di Vitest) dan menghasilkan `Blob` bertipe `audio/flac`.
  - `src/export/audioExporter.ts`: dukung format `'flac'` di `ensureExportExtension` dan `exportAudioProject`.
  - `src/components/export/ExportAudioModal.tsx`: tambahkan opsi format ketiga **FLAC — Lossless 16-bit**; sembunyikan pemilih bitrate MP3 ketika `FLAC` atau `WAV` dipilih.
  - `src/views/LibraryView.tsx`: pastikan item berformat `'flac'` dapat diputar inline (`<audio>`), diunduh ulang, dan difilter di kategori Audio.

### 4.3 Trim & Fade Studio (`src/audio/trimFade.ts`)
- **Signature:** `applyTrimAndFade(channels: Float32Array[], sampleRate: number, options: TrimFadeOptions): [Float32Array, Float32Array]`
  - `TrimFadeOptions`: `{ startSec: number; endSec: number; fadeInSec: number; fadeOutSec: number; fadeCurve: 'cosine' | 'linear' }`.
- **Aturan & Validasi:**
  - `0 <= startSec < endSec <= duration`, durasi minimum hasil potong `0.1 detik`.
  - `fadeInSec` dan `fadeOutSec` berada pada rentang `0–10 detik`. Jika `fadeInSec + fadeOutSec > trimmedDuration`, keduanya diskalakan proporsional agar kurva fade tidak saling bertabrakan.
  - Kurva `'cosine'` memakai half-cosine smooth (`0.5 * (1 - cos(pi * t))`); `'linear'` memakai ramp linear `t`.
- **Antarmuka Tab Trim & Fade (`TrimFadePanel.tsx`):**
  - Waveform preview lagu aktif dengan highlight area terpilih, kontrol Start & End (slider + input detik), preset cepat (*Full*, *First 30s*, *Middle 15s*), kontrol Fade In & Fade Out + pemilih kurva (*Cosine* / *Linear*), tombol **Preview Selection**, **Apply to Editor**, **Restore Original** (muncul saat `isBufferModified`), dan **Export Trimmed** (membuka modal ekspor dengan buffer hasil trim).

### 4.4 Loudness Normalizer (`src/audio/loudness.ts`)
- **Pengukuran (`measureLoudness(channels, sampleRate)`):**
  - Mengimplementasikan **ITU-R BS.1770-4**: 2-stage K-weighting biquad filter (stage 1 high-shelf + stage 2 RLB high-pass) yang dihitung koefisiennya untuk `sampleRate` target (`44100` / `48000 Hz`, dengan fallback bilinear transform generik untuk sample rate lain).
  - Gating blok `400 ms` dengan overlap `75%` (`100 ms` hop): absolute gate `-70 LKFS`, kemudian relative gate `-10 LU` di bawah rata-rata energi lolos absolute gate. Audio hening mengembalikan `integratedLufs: null`.
  - Mengembalikan `{ integratedLufs: number | null, samplePeakDbfs: number, rmsDbfs: number }`.
- **Normalisasi (`normalizeAudioLoudness(channels, sampleRate, options)`):**
  - `options`: `{ targetLufs: number; ceilingDbfs?: number }` (default `ceilingDbfs = -1.0`).
  - Gain linier dihitung dari `targetLufs - integratedLufs` dan di-clamp aman pada `[-24 dB, +24 dB]`, lalu melewati **sample-domain soft-knee peak limiter** pada `ceilingDbfs` (`-1.0 dBFS`, menjamin `afterPeakDbfs <= -1.0 dBFS`) agar cepat, deterministik di main thread, dan bebas *clipping* (`[Usulan Arsitek: sample-domain limiter dipilih alih-alih 4× oversampled true-peak FIR demi responsivitas instan di browser]`).
  - Mengembalikan `{ channels: [Float32Array, Float32Array], appliedGainDb: number, beforeLufs: number | null, afterPeakDbfs: number }`.
- **Antarmuka Tab Loudness Normalizer (`LoudnessPanel.tsx`):**
  - Menampilkan kartu meter *Integrated LUFS*, *Sample Peak dBFS*, dan *Estimated Gain Delta*.
  - 3 tombol target cepat: **YouTube / Spotify (`-14 LUFS`)**, **Nightcore Punch (`-11 LUFS`)**, **Club (`-9 LUFS`)**, plus slider custom (`-20` s.d. `-6 LUFS`).
  - Tombol **Apply to Editor**, **Restore Original**, dan **Export Normalized**.

### 4.5 Batch Nightcore Processor (`src/export/batchProcessor.ts`)
- **Antrean Sekuensial (`processBatchQueue(options)`):**
  - Menerima daftar item `{ id, file, name }`, parameter preset/editor, opsi `autoBpm: boolean`, `format: 'mp3' | 'wav' | 'flac'`, `sampleRate`, `bitrateKbps`, `signal?: AbortSignal`, dan `onItemUpdate`.
  - Diproses satu per satu secara sekuensial untuk menjaga pemakaian memori browser tetap terkendali:
    1. Decode file via `AudioContext.decodeAudioData`.
    2. Jika `autoBpm` aktif, hitung BPM mono (`detectBpmFromPcm`) dan pakai `recommendNightcoreSpeed(bpm)` pada mode Linked (`pitch = speedToPitch(speed)`).
    3. Render offline via `renderTransformedAudio` → encode ke `mp3` / `wav` / `flac`.
    4. Jika file gagal di-decode/encode, catat `status: 'error'` dengan pesan jelas dan lanjutkan ke file berikutnya.
    5. Cek `signal?.aborted` antar langkah dan hentikan bersih tanpa menyisakan item setengah jadi.
- **Bundel ZIP & Persistensi (`buildBatchZipBlob(completedItems)`):**
  - Memakai `fflate` (`zipSync`, compression level `0` *store* agar sangat cepat untuk audio) dengan deduplikasi nama file otomatis (`song [Nightcore] (2).mp3`) dan menghasilkan `Blob('application/zip')`.
  - `[Usulan Arsitek]` Hasil Batch Nightcore bersifat **unduhan langsung & bundel ZIP** (tidak otomatis memenuhi kuota IndexedDB *My Library* dengan puluhan file sekaligus), dan state antrean + `AbortController` disimpan di **`useBatchStore` (Zustand)** agar proses batch tetap berjalan aman di latar belakang meski pengguna berpindah ke tab *Nightcore Editor* atau *My Library*.
- **Antarmuka Tab Batch Nightcore (`BatchProcessorPanel.tsx`):**
  - Multi-file dropzone + daftar antrean (hapus item / bersihkan antrean).
  - Pemilih preset (*Current Editor Settings*, 7 preset bawaan, atau custom preset), toggle **Auto Nightcore BPM per track**, format (`MP3` / `WAV` / `FLAC`), bitrate (saat MP3), sample rate (`44100` / `48000 Hz`).
  - Tombol **Start Batch** / **Cancel**, progress keseluruhan + badge status per file (*Pending*, *Processing*, *Done*, *Error*), tombol **Download All (.zip)**, serta tombol unduh per file.

---

## 5. Yang Diserahkan ke Builder

- Pemecahan sub-komponen tab di `src/components/tools/` (`TrimFadePanel.tsx`, `LoudnessPanel.tsx`, `BatchProcessorPanel.tsx`) dan helper MD5/CRC-8/CRC-16/BitWriter internal di `src/export/flacEncoder.ts`.
- Penamaan test unit & integrasi di Vitest (mencakup verifikasi bitstream RFC 9639 FLAC, gating ITU-R BS.1770-4 LUFS, proporsional fade clamping, deduplikasi nama file ZIP, dan alur UI Audio Tools).
