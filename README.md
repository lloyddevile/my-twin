# MyTwin untuk Kali Linux di ThinkPad T490

**Versi server dan PWA:** lihat [panduan server](deploy/README.md). Jalankan tanpa Tauri dengan `node desktop/whatsapp/web.js` setelah membangun worker Rust dan memasang dependensi. Login hanya melalui loopback lokal atau domain HTTPS.

[Pratinjau desktop](docs/mytwin-desktop.png) · [Jendela sempit](docs/mytwin-compact.png) · [Mode dan jadwal](docs/mytwin-modes.png)

MyTwin menjawab pesan WhatsApp teks secara otomatis saat mode Sibuk atau Gaming diaktifkan. Worker mencoba provider berurutan **Gemini -> Grok/xAI -> Ollama lokal**; provider berikutnya dipakai bila provider sebelumnya gagal atau kuotanya habis. Setiap balasan diberi label `[Asisten AI]`.

Mode yang kamu pilih tersimpan lokal; Sibuk/Gaming tetap aktif saat koneksi WhatsApp pulih atau service server restart. Mode hanya kembali Tersedia jika kamu memilih Ambil alih, memutus sesi, atau memilih mode lain. Baileys merupakan konektor WhatsApp tidak resmi.

## Persiapan

Jalankan dari folder proyek dengan akun biasa. Gunakan Rust 1.89 atau lebih baru, Node.js 22.13 atau lebih baru dengan `node:sqlite`, npm, serta Ollama.

```bash
sudo apt update
sudo apt install build-essential curl pkg-config libssl-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libgtk-3-dev
chmod +x ./start-mytwin.sh
./start-mytwin.sh
```

Launcher memeriksa Ollama di `127.0.0.1:11434`, mengunduh `qwen2.5:1.5b` jika diperlukan, menyiapkan dependensi Node dan membuka Tauri. Saat ditutup, launcher menghentikan Ollama jika sebelumnya ia yang menjalankannya. Untuk perangkat dengan RAM terbatas, setelah dependensi disiapkan jalankan Ollama terpisah lalu gunakan `cargo run -j 1 --manifest-path desktop/Cargo.toml`.

## Balasan otomatis

1. Buka halaman **Kelola WhatsApp**. Tautkan akun MyTwin dengan QR atau pairing code, lalu tambahkan satu atau lebih nomor pada **Kontak yang dibalas AI**. Nomor pairing adalah akun WhatsApp milikmu; kontak AI adalah orang yang boleh menerima balasan.
2. Pilih mode **Sibuk** atau **Gaming**.
3. AI langsung mengambil alih. Pesan teks baru dari nomor itu masuk antrean, diproses Qwen, lalu dikirim otomatis dengan jeda antrean 2–30 detik ditambah waktu pemrosesan model.
4. Tekan **Ambil alih** untuk menghentikan balasan otomatis dan membalas sendiri.

Versi server mendukung beberapa nomor kontak AI sekaligus. Nomor akun untuk pairing QR/kode terpisah dari daftar kontak. Balasan teks dikirim otomatis tanpa persetujuan manual; status transport yang gagal tetap ditandai agar MyTwin tidak mengirim ulang dan membuat duplikat.

Media belum dianalisis untuk balasan otomatis. Pesan manual dari perangkat pemilik mengambil alih. Jika koneksi WhatsApp gagal saat mengirim, MyTwin mencoba sekali lagi dengan ID pesan yang sama; jika tetap gagal, statusnya ditandai tidak terkonfirmasi dan tidak dicoba lagi.

Tombol **Uji jawaban** menjalankan alur provider yang sama dengan contoh yang ditulis di dialog. Hasil uji tidak dikirim ke WhatsApp.

## Dashboard dan personalisasi

- **Dashboard** memperbarui status, antrean, durasi respons dan 50 pesan sesi terbaru dari kontak aktif setiap dua detik. **Ambil alih** menghentikan antrean dan inferensi, bukan pengiriman yang sudah dimulai. Balas manual di WhatsApp.
- **Kepribadian** mengedit profil pemilik bersama. **Gaya balas → Hubungan** mengatur nada tiap kontak tanpa membuka data pribadi tambahan.
- **Pusat latihan** menyimpan hingga 12 pasangan pesan dan koreksi per profil di SQLite. Mulai dari **Koreksi balasan** di Dashboard atau masukkan contoh sendiri. Menyimpan pesan yang sama mengganti jawabannya. Model memakai satu contoh yang paling mirip berdasarkan kata, bukan melatih ulang bobot. **Uji sebagai kontak** tidak memakai bagian pribadi atau riwayat. Koreksi terpisah dari riwayat, hapus lewat Pusat latihan.
- **Mode → Jadwal pintar**: simpan satu rentang aktivitas berdasarkan waktu lokal lalu pilih Jadwal pintar untuk sesi ini. Rentang melewati tengah malam mengikuti hari mulai. Fokus menjeda, Sibuk/Gaming mengizinkan balasan otomatis. Di luar rentang, kendali manual. Tidur lebih diutamakan. Setelah mengubah rentang atau aktivitas, aktifkan kembali Jadwal pintar.
- **Pengaturan → Kata penting tambahan** mencocokkan potongan teks tanpa membedakan huruf besar/kecil. Peringatan tetap muncul dalam aplikasi meski notifikasi desktop dimatikan. Pilih **Lihat pesan**, lalu **Ambil alih** untuk mengakui peringatan. AI tidak menyala kembali sampai mode dipilih lagi. Notifikasi desktop Linux memerlukan layanan notifikasi dan `notify-send` (paket `libnotify-bin`); tidak ada push ke HP.

## Mode, gaya, dan privasi

Untuk mencoba lima pesan fiktif tanpa menghubungkan WhatsApp, jalankan `cargo run --example obrolan` dari direktori utama saat Ollama aktif. Untuk membandingkan model lokal, tambahkan nama model, misalnya `cargo run --example obrolan -- qwen2.5:0.5b`. Perhatikan apakah balasan ikut merayakan kabar baik, menanggapi candaan, mendengarkan curhat, menghindari janji, dan menutup percakapan secara alami.

Nada santai dan hangat memakai contoh percakapan di dalam prompt, bukan pelatihan ulang model. Nada formal tidak memakai contoh santai.

Di **Uji jawaban → Latihan percakapan**, pilih rapat atau curhat. Latih dua giliran, ulangi, atau tukar peran. Petunjuk memakai kata kunci, bukan penilaian makna lengkap. **Coba pesan di Qwen** menguji satu pesan tanpa mengirimnya. Saat berperan sebagai asisten, pilih **Tinjau di Gaya balas** lalu simpan untuk mengganti satu contoh per profil. Kosongkan contoh dan simpan untuk menghapusnya.

Adaptasi: [Kang & Sung (2024)](https://hdl.handle.net/10125/73600), hlm. 5–6 dan 13–14 (latihan peran bertahap dan perbaikan respons), serta [Qingsheng](https://github.com/tomwong001/qingsheng-skill) (membaca konteks dan ritme percakapan). Tidak ada layanan eksternal baru untuk pemrosesan chat.

Profil opsional `owner.local.json` di akar proyek dibaca ulang setiap inferensi dan diabaikan Git. Jangan bagikan berkas ini. Identitas tersedia lintas kontak, sedangkan studi, jabatan, jam kuliah dan kegiatan malam dipilih berdasarkan topik. Bagian `private` hanya dimasukkan ke simulasi lokal, bukan ke prompt otomatis. Riwayat dan fakta per kontak merupakan sumber terpisah. Perbarui semester dan liburan secara manual.

- **Provider dan rahasia**: simpan kunci Gemini/Grok di `providers.env` terpisah dengan izin 600. Jangan menaruh kunci di `owner.local.json`, source code, atau commit.
- **Tersedia** untuk membalas sendiri. **Fokus** dan **Tidur** menjeda bantuan. Jadwal tidur mengikuti waktu lokal.
- **Gaya balas** mengatur nada, panjang, emoji, sapaan, preferensi, dan fakta yang boleh dipakai. Profil terpisah menurut nomor kontak.
- **Memori** aktif selama 90 hari untuk profil kontak baru. Profil lama mengikuti pengaturan tersimpan. Saat pesan teks baru pertama diterima, MyTwin meminta hingga 100 pesan sebelumnya dari WhatsApp. Ketersediaan bergantung pada sinkronisasi ponsel. AI memakai hingga delapan pesan terakhir dan lima contoh tulisan pemilik dari 100 entri sebelumnya, ditambah ringkasan tersimpan. Pesan lama tidak memicu balasan. Saat aktif, MyTwin menyimpan pesan teks, caption, dan balasan yang berhasil dikirim secara lokal.
- **Ringkasan AI** perlu diperiksa dan disetujui sebelum digunakan sebagai konteks. Hapus riwayat per kontak atau sekaligus dari halaman Memori.
- Data sesi berada di `~/.config/mytwin/whatsapp-auth/`. Jangan membagikan folder ini. Jangan masukkan rahasia ke profil.
- **Analitik** merangkum pesan sesi dan riwayat tersimpan. **Sistem** menampilkan CPU, RAM, model lokal, dan durasi respons.

Saat mengganti nomor, inbox dibersihkan dan sesi balasan otomatis dimatikan. Jika nomor kontak sama dengan akun WhatsApp yang login, masukkan nomor pengirim lain tanpa perlu memindai QR lagi.

## Suara, foto, dan video

Untuk instalasi baru, pasang alat media lalu jalankan skrip persiapan.

```bash
sudo apt install ffmpeg cmake python3-venv speech-dispatcher speech-dispatcher-espeak-ng libnotify-bin
./setup-media.sh
```

Klik kartu media untuk analisis lokal. Batas berkas 16 MB dan durasi dua menit. Whisper mentranskripsi suara, model visual mendeskripsikan foto dan cuplikan video. Media tidak dikirim otomatis. Hasil model dapat salah, jadi periksa sebelum menggunakannya.

## Tes

Tes layanan menggunakan koneksi WhatsApp tiruan dan memverifikasi antrean serta pengiriman otomatis tanpa mengirim ke kontak nyata.

```bash
node desktop/whatsapp/server.test.js
cargo test --locked
cargo test --locked --manifest-path desktop/Cargo.toml -j 2
sudo apt install python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1 xvfb xauth
xvfb-run -a python3 desktop/tests/ui.py
```

Tes tidak memverifikasi login atau pengiriman melalui jaringan WhatsApp.
