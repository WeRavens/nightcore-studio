# Desain Ringkas: Fase 1 — Quick Wins Produksi (PWA Offline & CI/CD)

**Tanggal:** 2026-12-18  
**Ukuran Pekerjaan:** Perubahan kecil *(short design)*  
**Target:** `https://nightcore.weravens.com/`

## Tujuan & Ruang Lingkup
1. **PWA Offline Penuh:** Mengaktifkan Service Worker via `vite-plugin-pwa` (Workbox `generateSW`, mode `registerType: 'prompt'`) agar seluruh aset studio (HTML, CSS, JS chunks, AudioWorklet/Web Workers, ikon, dan font) di-cache lokal dan dapat di-install serta dijalankan 100% offline.
2. **Banner Pembaruan Non-Intrusif (`PwaUpdateBanner`):** Ketika versi baru tersedia, tampilkan banner *"New version of NIGHTCORE STUDIO is ready"* dengan tombol **Update & Reload** dan **Later** agar sesi editing audio atau render video tidak terputus mendadak.
3. **CI/CD GitHub Actions (`.github/workflows/ci-deploy.yml`):** Menjalankan `npm ci`, `npx vitest run`, `npx tsc --noEmit`, dan `npm run build` di setiap PR/push, serta otomatis deploy ke Cloudflare Pages `nightcore-studio` pada push ke `main` ketika `CLOUDFLARE_API_TOKEN` tersedia di GitHub Secrets.
4. **Web Analytics:** Cloudflare Web Analytics sudah aktif otomatis (`auto_install: true`) pada zona `weravens.com`, sehingga tidak perlu menyuntikkan skrip beacon manual ke `index.html`.

## Pendekatan yang Dipilih vs. Alternatif
- **Dipilih:** `vite-plugin-pwa` (`registerType: 'prompt'`, `manifest: false` memakai `public/manifest.webmanifest` yang sudah ada) + GitHub Actions `cloudflare/wrangler-action@v3`.
- **Ditolak:** Service Worker manual (rawan cache basi saat hash aset berubah) dan `registerType: 'autoUpdate'` (berisiko me-reload tab saat pengguna merender MP4/MP3).
