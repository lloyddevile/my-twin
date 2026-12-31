# MyTwin untuk Kali Linux di ThinkPad T490

[Pratinjau desktop](docs/mytwin-desktop.png) · [Jendela sempit](docs/mytwin-compact.png) · [Mode dan jadwal](docs/mytwin-modes.png)

MyTwin menjawab pesan WhatsApp teks secara otomatis dengan Qwen lokal saat mode Sibuk atau Gaming diaktifkan. Setiap balasan diberi label `[Asisten AI]`.

Balasan otomatis mati saat aplikasi dibuka. Mode sibuk hanya berlaku untuk nomor pengirim yang dipilih. Baileys merupakan konektor WhatsApp tidak resmi.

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

1. Buka **WhatsApp**, masukkan nomor pengirim yang diizinkan, lalu mulai dan pindai QR jika diminta. MyTwin menyimpan sesi dan akan menyambung kembali saat dibuka lagi.
2. Pilih mode **Sibuk** atau **Gaming**.
3. AI langsung mengambil alih. Pesan teks baru dari nomor itu masuk antrean, diproses Qwen, lalu dikirim otomatis dengan jeda antrean 2–30 detik ditambah waktu pemrosesan model.
4. Tekan **Ambil alih** untuk menghentikan balasan otomatis dan membalas sendiri.

Media dan pesan lama dilewati. Pesan mendesak mengembalikan kendali ke pemilik. Setelah koneksi sementara pulih, mode aktif berlaku kembali. Pesan yang dikirim dari perangkat pemilik menghentikan antrean agar tidak terjadi balasan ganda. Jika pengiriman tidak terkonfirmasi, periksa WhatsApp sebelum membalas lagi. MyTwin tidak mencoba ulang secara otomatis.

Tombol **Uji jawaban** menjalankan model lokal dengan contoh yang ditulis di dialog. Hasil uji tidak dikirim ke WhatsApp.

## Mode, gaya, dan privasi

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
