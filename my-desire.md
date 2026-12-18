Jika aku membuat aplikasi Nightcore Maker, aku tidak ingin sekadar membuat aplikasi yang menaikkan kecepatan dan pitch lagu. Aku ingin membuat sebuah aplikasi yang terasa seperti studio musik mini, khusus untuk membuat Nightcore, Speed Up, dan berbagai remix audio dengan mudah.

Bayanganku adalah aplikasi bernama NIGHTCORE STUDIO.
NIGHTCORE STUDIO
An Audio Transformation Studio

Konsep utama: Pengguna memasukkan lagu, memilih karakter suara yang diinginkan, mengatur kecepatan dan pitch, kemudian menghasilkan versi Nightcore mereka sendiri.

Aku membayangkan tampilannya seperti gabungan antara audio editor profesional dan music player modern.
1. Tampilan utama (Dashboard)
makebestmusic.com


Dashboard memiliki beberapa bagian:
- Create Nightcore — Membuat Nightcore dari lagu.
- My Projects — Menyimpan proyek yang sedang dikerjakan.
- My Library — Kumpulan audio hasil produksi.
- Presets — Pengaturan suara siap pakai.
- Audio Tools — Kumpulan alat manipulasi audio.
Aku ingin dashboard terasa seperti studio pribadi, bukan aplikasi konverter biasa.
2. Nightcore Editor
facelessdancer.com


Ini adalah fitur utama aplikasi.

Pengguna bisa mengatur:
Pengaturan	Fungsi
Speed	Mengatur kecepatan lagu
Pitch	Menaikkan atau menurunkan nada
Volume	Mengatur volume
Bass	Mengatur kekuatan bass
Treble	Mengatur frekuensi tinggi
Reverb	Memberikan efek gema
Equalizer	Mengatur karakter suara
Contoh preset:
- Classic Nightcore
- Anime Nightcore
- Hyper Speed
- Vocal Boost
- Dreamy Nightcore
- Slowed + Reverb
- Ultra Speed
Pengguna juga bisa mendengarkan hasil perubahan secara langsung tanpa harus mengekspor berkali-kali.
3. Audio Visualizer
musiccreator.ai


Ini salah satu fitur yang menurutku akan membuat aplikasi lebih menarik.

Visualizer dapat menampilkan:
- Spectrum Analyzer.
- Audio Waveform.
- Frequency Bars.
- Circular Audio Visualizer.
- Beat Visualization.
Bahkan nantinya pengguna bisa memasukkan gambar anime sebagai background visualizer untuk membuat video musik.
4. Export Studio
demixr.art


Setelah selesai mengedit, pengguna bisa mengekspor hasilnya.
- MP3
- WAV
- FLAC (jika implementasi mendukung)
Pengaturan tambahan:
- Audio bitrate.
- Sample rate.
- Nama file.
- Lokasi penyimpanan.
5. Fitur yang membuatnya berbeda
Aku ingin menambahkan beberapa fitur yang tidak selalu ditemukan dalam aplikasi Nightcore sederhana.


Smart Beat Detection

Mendeteksi BPM lagu secara otomatis dan memberikan rekomendasi kecepatan.




One-Click Presets

Mengubah karakter lagu hanya dengan memilih preset.




Music Video Maker

Membuat video sederhana dengan visualizer, cover art, dan audio.




A/B Comparison

Membandingkan audio original dengan hasil Nightcore secara langsung.



6. Teknologi yang akan aku gunakan
Mengingat targetnya adalah membuat aplikasi yang bisa dikembangkan dengan biaya rendah, aku akan mempertimbangkan:
Teknologi	Kegunaan
HTML, CSS, JavaScript	Antarmuka
Web Audio API	Manipulasi audio
AudioWorklet	Pemrosesan audio
FFmpeg	Encoding dan export
IndexedDB	Penyimpanan proyek lokal
Electron / Tauri	Versi desktop
Aku akan mengutamakan pemrosesan audio secara lokal agar pengguna tidak perlu mengunggah lagu ke server. Untuk fitur ekspor berkualitas tinggi, FFmpeg bisa menjadi bagian dari pipeline pemrosesan.
7. Gambaran desain keseluruhan


Arah desain yang aku pilih:
- Background: Deep Black / Dark Navy.
- Primary: Electric Blue.
- Accent: Cyan.
- Typography: Modern dan minimalis.
- Komponen: Rounded, clean, dan futuristic.
- Animasi: Halus, responsif, tidak berlebihan.
Tidak perlu dominan ungu. Aku lebih memilih identitas biru elektrik agar terasa seperti produk studio musik premium.
8. Tahapan pengembangan
Aku tidak akan langsung membuat semua fitur. Aku akan membangunnya bertahap.
Tahap	Fitur
MVP 1	Upload audio, Speed, Pitch, Preview
MVP 2	Presets, Bass, Treble, Equalizer
MVP 3	Waveform dan Audio Visualizer
MVP 4	Export MP3/WAV
MVP 5	Music Video Maker
MVP 6	Advanced Audio Tools
Target platform: Web App terlebih dahulu, kemudian Windows, Linux, dan Android.