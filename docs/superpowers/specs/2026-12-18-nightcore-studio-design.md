# Desain Sistem: NIGHTCORE STUDIO (v1 — MVP 1–5)

**Tanggal:** 2026-12-18  
**Nama Produk:** NIGHTCORE STUDIO — *An Audio Transformation Studio*  
**Ukuran Proyek:** Proyek Penuh (mencakup MVP 1 hingga MVP 5 untuk rilis v1)  
**Target Deployment:** Static Web App (SPA) 100% lokal di browser (siap untuk `nightcore.weravens.com` / Cloudflare Pages, serta fondasi untuk Tauri Desktop & Capacitor Android di fase berikutnya)

---

## 1. Ringkasan & Visi Produk (Intent & The Why)

**NIGHTCORE STUDIO** adalah studio transformasi audio berbasis web yang dirancang khusus untuk **Nightcore Enthusiasts** — penggemar Nightcore, remixer hobi, dan kreator konten musik (YouTube, TikTok, Reels, Shorts).

Aplikasi ini tidak dibangun sebagai alat konverter cepat sekali pakai (upload → dropdown → download), melainkan sebagai **studio musik pribadi yang modern dan futuristik**. Seluruh pemrosesan audio, analisis BPM, visualisasi spektrum 60fps, penyimpanan proyek, hingga rendering video musik berjalan **100% lokal di browser pengguna**:
- **Privasi & Kecepatan:** Pengguna tidak perlu mengunggah lagu ke server; preview perubahan suara terdengar secara instan (*real-time*) tanpa harus mengekspor berkali-kali.
- **Biaya Operasional Rendah:** Berjalan penuh di sisi klien (*client-side*), sehingga dapat di-host sebagai static web app tanpa backend pemrosesan berat.
- **Pengalaman Utuh (MVP 1–5 di v1):** Mulai dari mengolah audio (Speed, Pitch, EQ, Bass, Treble, Reverb, Preset, A/B Comparison), memantau visualizer interaktif, menyimpan proyek/hasil di studio lokal, mengekspor WAV/MP3, hingga membuat video musik siap unggah.

---

## 2. Tujuan, Non-Tujuan, dan Anti-Tujuan

### Goals (Cakupan v1: MVP 1–5)
1. **Dashboard Studio Pribadi:** Navigasi studio yang mencakup *Create Nightcore*, *My Projects*, *My Library*, *Presets*, serta menu pratinjau *Audio Tools* (ditandai *Coming Soon* untuk fase v2).
2. **Nightcore Editor Real-Time:**
   - Pengaturan **Speed** (`0.50×`–`2.00×`) dan **Pitch** (`-12.0` s.d. `+12.0` semitones) dengan mode **Linked (Classic Varispeed) secara default** dan tombol **Unlink** untuk pengaturan independen.
   - Kontrol karakter suara: **Volume**, **Bass**, **Treble**, **Reverb** (wet/dry + decay), dan **5-Band Equalizer** (dengan tombol bypass).
   - **7 Preset Bawaan** (*Classic Nightcore*, *Anime Nightcore*, *Hyper Speed*, *Vocal Boost*, *Dreamy Nightcore*, *Slowed + Reverb*, *Ultra Speed*) serta dukungan membuat **Custom Preset**.
   - **Smart Beat Detection (BPM):** Deteksi BPM otomatis, tampilan BPM asli vs. hasil transformasi, dan tombol rekomendasi **"Auto Nightcore BPM"**.
   - **A/B Comparison:** Perbandingan instan *Original (A)* vs. *Nightcore (B)* pada posisi musik yang sama persis tanpa suara *click/pop*.
3. **Waveform & 5-Mode Audio Visualizer:**
   - Waveform timeline interaktif untuk *scrubbing* / *seeking*.
   - 5 mode visual 60fps: *Spectrum Analyzer*, *Frequency Bars*, *Circular Audio Visualizer*, *Beat Visualization*, dan *Audio Waveform*, lengkap dengan dukungan gambar background (anime/cover art).
4. **Export Studio (Audio):**
   - Ekspor lokal **WAV** (16-bit PCM) dan **MP3** (128–320 kbps), pilihan sample rate (`44100 Hz` / `48000 Hz`), nama file kustom, pemilihan lokasi penyimpanan (*Save As* bila didukung browser), dan opsi simpan ke *My Library*.
5. **Music Video Maker:**
   - Pembuat video musik lokal untuk rasio **16:9 (YouTube)** dan **9:16 (TikTok/Shorts/Reels)** dengan gambar background, efek *beat-reactive zoom*, visualizer overlay, teks judul/artis opsional, serta ekspor `.mp4` (WebCodecs) dengan fallback `.webm` (`MediaRecorder`).
6. **Penyimpanan Lokal (IndexedDB):** Proyek, file audio/artwork sumber, hasil ekspor di *My Library*, dan custom preset tersimpan persisten di browser.

### Non-Goals (Tidak Dibangun di v1)
- **Tanpa Backend / Akun / Cloud:** Tidak ada autentikasi, database server, atau sinkronisasi cloud.
- **Tanpa Download/Rip URL Eksternal:** Tidak ada pengunduh URL YouTube/Spotify; pengguna mengimpor file audio lokal miliknya sendiri (tersedia 1 *Demo Track* sintetis bawaan untuk mencoba studio langsung).
- **Tanpa Ekspor FLAC di v1:** Dipilih tidak disertakan di v1 agar bundle awal sangat ringan (sesuai Pendekatan 1); dapat ditambahkan di fase berikutnya dengan modul encoder terpisah.
- **Tanpa MVP 6 (Advanced Audio Tools):** Fitur seperti *stem separation* atau *batch processing* ditunda ke fase v2; di v1 hanya tampil sebagai item menu *Coming Soon*.
- **Tanpa Packaging Desktop/Mobile di v1:** Target rilis v1 adalah Web App (SPA). Namun, layer penyimpanan dan ekspor file diabstraksikan agar mudah dibungkus ke Tauri (Windows/Linux) atau Capacitor (Android) pada fase berikutnya.

### Anti-Goals
- Terlihat atau terasa seperti situs konverter audio generik (*upload → convert → download*).
- Terjadi *audio clipping* kasar saat preset/bass dinaikkan, atau hasil ekspor terdengar berbeda dari *live preview*.
- Antarmuka membeku (*UI freeze*) saat menganalisis BPM, meng-encode MP3, atau merender video.
- Skema warna dominan ungu (pengguna secara eksplisit meminta identitas **Deep Black / Dark Navy + Electric Blue + Cyan**).

---

## 3. Batasan & Kendala (Constraints)

1. **100% Client-Side:** Berjalan di browser modern (Chrome, Edge, Safari 16.4+, Firefox) tanpa dependensi server pemrosesan.
2. **Kompatibilitas Hosting Statis:** Tidak boleh mewajibkan header khusus server `Cross-Origin-Opener-Policy` (`COOP`) / `Cross-Origin-Embedder-Policy` (`COEP`) seperti yang dibutuhkan `SharedArrayBuffer`, sehingga aman di-deploy di layanan static hosting mana pun.
3. **Manajemen Kuota IndexedDB:** Penyimpanan lokal browser memiliki batas kuota. Metadata proyek/library harus dipisah dari binary `Blob` besar, aplikasi menampilkan estimasi pemakaian storage (`navigator.storage.estimate()`), dan menangani `QuotaExceededError` dengan pesan yang jelas.
4. **Bebas Aset Berhak Cipta:** Repositori tidak menyertakan file MP3 berhak cipta; track demo bawaan digenerate secara prosedural menggunakan Web Audio API (`OfflineAudioContext`).

---

## 4. Pendekatan Arsitektur yang Dipertimbangkan (Approaches)

Tiga pendekatan teknis dievaluasi sebelum memilih arsitektur final:

| Pendekatan | Ringkasan Teknis | Trade-off | Status |
| :--- | :--- | :--- | :--- |
| **1. React + TypeScript + Mesin Ekspor Ringan (Web Audio + WebCodecs)** | UI memakai React + TypeScript + Vite + Tailwind CSS + Dexie (IndexedDB). Audio live memakai Web Audio API (`playbackRate` untuk Linked, `AudioWorklet` SoundTouch untuk Unlinked). Ekspor audio via `OfflineAudioContext` + `@breezystack/lamejs`. Ekspor video via Canvas + WebCodecs (`VideoEncoder`/`AudioEncoder` + `mp4-muxer`) dengan fallback `MediaRecorder`. | Loading awal instan (tanpa unduh 30 MB WASM), ekspor video akselerasi hardware jauh lebih cepat dari real-time, arsitektur state bersih untuk tumbuh ke v2/Tauri/Android. Ekspor FLAC belum tersedia di hari pertama. | **DIPILIH** |
| **2. React + TypeScript + `ffmpeg.wasm` Terpusat** | Preview audio sama seperti Pendekatan 1, tetapi seluruh ekspor (WAV, MP3, FLAC, MP4) dijalankan melalui `ffmpeg.wasm`. | Mendukung FLAC sejak v1 dan format MP4 seragam di semua browser, tetapi unduhan awal berat (~25–30 MB), encoding video 1080p di WASM lambat, dan mode multi-thread membutuhkan header `COOP`/`COEP`. | Ditolak |
| **3. Vanilla TypeScript / HTML / CSS Murni + Mesin Ringan** | Tanpa framework UI; manipulasi DOM langsung dengan Vite + TypeScript + CSS murni. | Ukuran bundle terkecil, tetapi sinkronisasi state lintas 5 MVP (Dashboard, Proyek, Library, Preset, EQ, A/B, 5 Visualizer, Video Maker, Export) jauh lebih rawan bug dan sulit dirawat saat port ke desktop/mobile. | Ditolak |

**Alasan Pilihan:** **Pendekatan 1** paling tepat untuk *Nightcore Enthusiasts* di web karena aplikasi langsung responsif saat dibuka, kualitas audio *varispeed* sangat bersih, ekspor video cepat, dan struktur React + TypeScript siap dikembangkan ke MVP 6 maupun Tauri/Android.

---

## 5. Spesifikasi Fitur & Desain Teknis

### 5.1 Arsitektur State & Penyimpanan Lokal (`[Usulan Arsitek]`)
- **Frontend Stack:** React 19 + TypeScript + Vite + Tailwind CSS + Zustand (state management).
- **Store Terpisah:** `audioStore` (buffer audio, playback state, `sourceTimeSeconds`, BPM), `editorStore` (parameter efek, link mode, preset aktif, A/B mode), `visualizerStore` (mode visualizer, warna, background artwork, dim/blur), `videoMakerStore` (rasio aspek, resolusi, fps, teks overlay, status render), dan `libraryStore` (daftar proyek, hasil ekspor, custom preset, info kuota storage).
- **IndexedDB Schema (Dexie.js):**
  - `projects`: `{ id, name, sourceFileName, audioBlobId, artworkBlobId?, duration, originalBpm, params, visualizerConfig, videoConfig, createdAt, updatedAt }`
  - `libraryItems`: `{ id, projectId?, title, type: 'audio' | 'video', format: 'mp3' | 'wav' | 'mp4' | 'webm', blobId, sizeBytes, duration, sampleRate?, bitrate?, resolution?, createdAt }`
  - `customPresets`: `{ id, name, description, params, createdAt }`
  - `mediaBlobs`: `{ id, mimeType, blob, createdAt }` *(dipisahkan agar daftar proyek dan library dapat dimuat instan tanpa membaca Blob puluhan MB ke RAM)*

### 5.2 Mesin Audio Real-Time & Offline (Hybrid Audio Engine)

#### A. Input & Track Demo
- Mendukung drag-and-drop maupun file picker untuk format audio yang didukung decoder browser (`AudioContext.decodeAudioData`: MP3, WAV, OGG, M4A, FLAC).
- **[Usulan Arsitek] Demo Track Sintetis:** Tombol *"Try Demo Track"* di Dashboard dan Editor menghasilkan lagu instrumental upbeat ~128 BPM berdurasi ~24 detik secara prosedural via `OfflineAudioContext` (kick, snare, hi-hat, bassline, dan synth lead), sehingga pengguna baru bisa langsung menguji semua fitur tanpa menyiapkan file MP3 terlebih dahulu.

#### B. Speed & Pitch (Keputusan Pengguna: Linked Default + Unlink Toggle)
- **Rentang Kontrol:**
  - `Speed`: `0.50×` – `2.00×` (step `0.01×`, default `1.00×`)
  - `Pitch`: `-12.0` – `+12.0` semitones (step `0.1`, default `0.0`)
- **Mode Linked (Classic Varispeed — Default):**
  - Menggunakan `AudioBufferSourceNode.playbackRate.value = speed`.
  - Mengubah *Speed* otomatis memperbarui *Pitch*: $\text{pitch} = 12 \cdot \log_2(\text{speed})$.
  - Mengubah *Pitch* otomatis memperbarui *Speed*: $\text{speed} = 2^{\text{pitch} / 12}$.
  - Menghasilkan kualitas suara paling jernih tanpa artefak DSP, sesuai karakter asli Nightcore dan *Slowed + Reverb*.
- **Mode Unlinked (Independent):**
  - Menggunakan DSP time-stretch/pitch-shift berbasis **SoundTouch** di `AudioWorkletProcessor` (real-time) dengan parameter `tempo = speed` dan `pitchSemitones = pitch`.
  - Pada saat ekspor offline (`Export Studio` dan `Music Video Maker`), sinyal audio terlebih dahulu diproses oleh algoritma SoundTouch yang sama secara offline sebelum melewati rantai efek `OfflineAudioContext`, menjamin **hasil ekspor konsisten 100% dengan preview**.

#### C. Rantai Efek Audio (Signal Chain — Identik untuk Live & Offline)
`Source (Varispeed / SoundTouch)`  
→ `Bass` (`BiquadFilterNode`, `lowshelf` @ `100 Hz`, `-12` s.d. `+12 dB`)  
→ `Treble` (`BiquadFilterNode`, `highshelf` @ `6000 Hz`, `-12` s.d. `+12 dB`)  
→ `5-Band Equalizer` (`5 × BiquadFilterNode` `peaking` @ `60 Hz`, `250 Hz`, `1 kHz`, `4 kHz`, `12 kHz`, masing-masing `-12` s.d. `+12 dB`, dilengkapi tombol *EQ Bypass* & *Reset Flat*) `[Usulan Arsitek: 5-band dipilih agar ringkas di layar namun mencakup sub-bass hingga air-band]`  
→ `Reverb Wet/Dry Bus` (`ConvolverNode` dengan *Impulse Response* stereo prosedural, panjang decay `1.5s`–`3.8s`, mix `0%`–`100%`)  
→ `Master Volume` (`GainNode`, `0%`–`150%`)  
→ `Soft Limiter` (`DynamicsCompressorNode`: `threshold: -1.5 dB`, `knee: 6`, `ratio: 12`, `attack: 0.003s`, `release: 0.15s` untuk mencegah *clipping* saat Bass/Volume didorong tinggi) `[Usulan Arsitek]`  
→ `AnalyserNode` (`fftSize: 2048`, `smoothingTimeConstant: 0.8`)  
→ `Destination`

#### D. A/B Comparison
- Engine melacak posisi kanonik lagu sumber (`sourceTimeSeconds`, dari `0` hingga `buffer.duration`).
- Saat **Mode B (Nightcore — Aktif)**, `sourceTimeSeconds` maju sebesar `dt * speed`.
- Saat **Mode A (Original)**, seluruh efek di-bypass (Speed `1.00×`, Pitch `0`, Bass/Treble/EQ `0 dB`, Reverb `0%`) dan `sourceTimeSeconds` maju sebesar `dt * 1.0`.
- Perpindahan A ↔ B (lewat tombol header atau shortcut `B`) mempertahankan posisi `sourceTimeSeconds` yang sama persis dengan *crossfade/gain ramp* `15 ms` agar transisi halus tanpa bunyi *pop*.

#### E. Smart Beat Detection (BPM)
- Berjalan di **Web Worker** terpisah dari *main thread* menggunakan mono downmix dari `AudioBuffer` (low-pass filter → *onset energy envelope* → *autocorrelation* pada rentang `60–200 BPM`).
- Menampilkan **Original BPM** dan **Transformed BPM** (`Math.round(originalBpm * speed)`).
- Tombol **"Auto Nightcore BPM"** menghitung rekomendasi speed agar BPM hasil transformasi masuk ke rentang klasik Nightcore `155–175 BPM` (di-clamp aman pada `1.15×`–`1.35×`).

#### F. 7 Preset Bawaan (One-Click Presets)

| Preset | Mode | Speed | Pitch | Bass | Treble | Reverb (Decay) | 5-Band EQ (`60, 250, 1k, 4k, 12k`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Classic Nightcore** | Linked | `1.25×` | `+3.86 st` | `+3 dB` | `+2 dB` | `5%` (`1.5s`) | `[+1, 0, +1, +2, +1]` |
| **Anime Nightcore** | Linked | `1.30×` | `+4.54 st` | `+2 dB` | `+4 dB` | `8%` (`1.6s`) | `[+1, -1, +2, +3, +2]` |
| **Hyper Speed** | Linked | `1.45×` | `+6.43 st` | `+4 dB` | `+3 dB` | `0%` | `[+2, 0, +1, +2, +2]` |
| **Vocal Boost** | Unlinked | `1.20×` | `+4.00 st` | `-2 dB` | `+3 dB` | `10%` (`1.5s`) | `[-2, -1, +4, +4, +2]` |
| **Dreamy Nightcore** | Linked | `1.18×` | `+2.87 st` | `+1 dB` | `-1 dB` | `45%` (`3.2s`) | `[+1, +1, 0, -1, -1]` |
| **Slowed + Reverb** | Linked | `0.82×` | `-3.44 st` | `+4 dB` | `-2 dB` | `55%` (`3.8s`) | `[+3, +1, -1, -2, -2]` |
| **Ultra Speed** | Linked | `1.60×` | `+8.14 st` | `+5 dB` | `+4 dB` | `0%` | `[+3, 0, +1, +3, +3]` |

---

### 5.3 Waveform & 5-Mode Audio Visualizer (`VisualizerRenderer`)
Untuk menjamin tampilan live preview di Editor dan hasil ekspor video di Music Video Maker **identik**, keduanya memakai satu kelas/modul Canvas renderer bersama (`VisualizerRenderer`).

- **Waveform Timeline:** Pratinjau seluruh lagu (downsampled peak bars) di bagian bawah stage. Mendukung klik/drag untuk *seek*, menampilkan waktu saat ini dan total durasi *setelah transformasi speed* (`duration / speed`), serta kontrol transport (`Play/Pause [Space]`, `Loop`, `Skip -5s / +5s`).
- **5 Mode Visualizer:**
  1. **Spectrum Analyzer:** Kurva spektrum FFT mulus dengan isian gradasi Electric Blue → Cyan dan garis puncak bercahaya.
  2. **Frequency Bars:** Batang frekuensi vertikal sudut membulat dengan efek glow cyan dan *peak cap* jatuh halus.
  3. **Circular Audio Visualizer:** Spektrum radial melingkar di sekeliling lingkaran tengah (menampilkan cover art / anime artwork jika ada).
  4. **Beat Visualization:** Inti energi reaktif terhadap frekuensi bass (`20–150 Hz`) yang memicu gelombang cincin konsentris dan partikel cyan halus.
  5. **Audio Waveform:** Osiloskop garis neon *time-domain* real-time.
- **Latar Artwork:** Pengguna dapat mengunggah gambar anime/cover art dengan kontrol *Dim* (`0–80%`), *Blur* (`0–20px`), dan toggle *Beat-Reactive Zoom*.

---

### 5.4 Export Studio (WAV & MP3)
- **Rendering Audio Offline:** Menggunakan `OfflineAudioContext` untuk merender seluruh durasi transformasi (`Math.ceil((buffer.duration / speed) * sampleRate) + reverbTailSeconds`) lebih cepat dari real-time.
- **Format & Opsi:**
  - **WAV:** 16-bit PCM Stereo (`44100 Hz` atau `48000 Hz`).
  - **MP3:** Di-encode di **Web Worker** menggunakan `@breezystack/lamejs` dengan pilihan bitrate `128 / 192 / 256 / 320 kbps` dan sample rate `44100 Hz` atau `48000 Hz`.
- **Penamaan & Penyimpanan:**
  - Nama file default otomatis `<NamaProyek> [Nightcore].<ext>` (dapat diedit).
  - Lokasi penyimpanan: Tombol *"Save As..."* memanfaatkan File System Access API (`window.showSaveFilePicker`) pada browser berbasis Chromium agar pengguna bisa memilih folder tujuan secara langsung, dengan fallback otomatis ke unduhan browser standar (`<a download>`) pada browser lain.
  - Checkbox **"Simpan juga ke My Library"** (aktif secara default).

---

### 5.5 Music Video Maker (MVP 5)
- **Rasio Aspek & Resolusi `[Usulan Arsitek]`:**
  - **16:9 (YouTube):** `1280×720` *(default agar render cepat dan ukuran file efisien)* atau `1920×1080`.
  - **9:16 (TikTok / Shorts / Reels):** `720×1280` *(default)* atau `1080×1920`.
  - **FPS:** `30 fps` *(default)* atau `60 fps`.
- **Kustomisasi Visual:**
  - Gambar background (anime/artwork) + fallback gradien gelap biru elektrik bawaan.
  - Slider Background Dim & Blur, toggle Beat-Reactive Zoom.
  - Pilihan 1 dari 5 mode Visualizer + skema warna (*Electric Blue*, *Cyan Ice*, *Dual Glow*).
  - Teks overlay opsional: Judul Lagu, Subjudul/Artis, posisi Atas atau Bawah.
- **Pipeline Ekspor Video:**
  1. **Jalur Utama (WebCodecs + `mp4-muxer`):**
     - Render audio offline terlebih dahulu menjadi PCM stereo.
     - Untuk setiap frame (`i = 0 .. totalFrames - 1`), hitung spektrum frekuensi & waveform secara deterministik menggunakan fungsi radix-2 FFT lokal dari irisan PCM di timestamp frame tersebut, lalu gambar ke Canvas melalui `VisualizerRenderer`.
     - Encode frame video dengan `VideoEncoder` (H.264 / `avc1`) dan audio dengan `AudioEncoder` (AAC), lalu gabungkan dengan `mp4-muxer` menjadi file `.mp4` (*faster-than-realtime*, bebas lag tab, sinkronisasi audio-video presisi tinggi, mendukung tombol **Cancel** dan progress bar persentase + estimasi waktu).
  2. **Jalur Fallback (`MediaRecorder`):**
     - Jika `VideoEncoder.isConfigSupported` / `AudioEncoder.isConfigSupported` tidak tersedia untuk H.264/AAC di browser pengguna, aplikasi otomatis beralih ke `canvas.captureStream(fps)` + audio playback stream via `MediaRecorder` menghasilkan `.webm` (`vp9/vp8 + opus`), disertai pemberitahuan singkat kepada pengguna.

---

### 5.6 Desain Visual, Tipografi & Struktur Antarmuka
- **Identitas Warna (Tanpa Dominan Ungu):**
  - Background Utama (Deep Black): `#050811`
  - Surface / Sidebar (Dark Navy): `#0B1222`
  - Elevated Card / Control Panel: `#111B30`
  - Border Halus: `rgba(56, 189, 248, 0.14)`
  - Primary (Electric Blue): `#2563EB` / `#3B82F6`
  - Accent (Cyan): `#06B6D4` / `#22D3EE`
  - Teks Utama / Sekunder: `#F1F5F9` / `#94A3B8`
- **Tipografi:** `Space Grotesk` (heading/brand), `Inter` (UI/label), `JetBrains Mono` (angka BPM, speed `1.25×`, pitch `+3.86 st`, dB, waktu).
- **Layout Studio:**
  - **Left Studio Sidebar:** Logo *NIGHTCORE STUDIO*, navigasi *Dashboard*, *Nightcore Editor*, *Video Maker*, *My Projects*, *My Library*, *Presets*, dan *Audio Tools (Soon)*, plus indikator kapasitas storage lokal.
  - **Top Context Header:** Nama proyek (dapat diklik untuk ubah nama), badge *Original BPM → Nightcore BPM*, tombol **A/B Comparison** (`B`), tombol **Save Project**, dan tombol **Export**.
  - **Main Workspace:**
    - *Dashboard:* Hero *"Create Nightcore"* (dropzone audio + tombol *"Try Demo Track"*), grid Proyek Terbaru, Preset Populer, dan ringkasan Library.
    - *Nightcore Editor:* Kiri/Atas = Stage Visualizer (5 mode + pilihan background + Waveform Timeline + Transport Controls); Kanan/Bawah = Rack Kontrol (Preset Pills, Speed/Pitch + Link Toggle, Tone & Space: Volume/Bass/Treble/Reverb, 5-Band EQ, Smart BPM Action).
    - *Video Maker:* Preview Canvas sesuai rasio (16:9 / 9:16) di kiri/tengah, panel pengaturan video & tombol *Render Video* di kanan.
    - *My Projects & My Library:* Daftar kartu proyek/hasil ekspor dengan aksi buka kembali, putar preview, unduh ulang, atau hapus.

---

## 6. Yang Diserahkan ke Builder (What's Left to the Builder)

1. **Struktur Direktori Internal (`src/`):** Penamaan folder, komponen UI, custom hooks, serta pemilihan library ikon (disarankan `lucide-react`) dan implementasi radix-2 FFT ringan untuk analisis spektrum offline di Video Maker.
2. **Tuning DSP Detail:** Koefisien filter onset BPM (selama akurat pada rentang `60–200 BPM`) serta algoritma generasi *Impulse Response* stereo untuk Reverb (selama terdengar natural, bersih, dan bebas *clipping*).
3. **Micro-Interactions & Responsivitas:** Detail animasi transisi panel, layout drawer/tab pada layar tablet/mobile, dan keyboard shortcuts tambahan.
4. **Strategi Pengujian & Verifikasi:** Unit test (Vitest) untuk kalkulasi Varispeed (`speed ↔ pitch`), logika preset, deteksi BPM, dan CRUD IndexedDB; serta verifikasi end-to-end di browser nyata untuk pemutaran audio, toggle A/B, 5 mode visualizer, ekspor WAV/MP3, dan rendering video.
