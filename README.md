# MyTwin

Asisten WhatsApp pribadi berbahasa Indonesia untuk satu pemilik. Jalankan sebagai aplikasi desktop Linux dengan Tauri atau sebagai server privat dengan PWA. Keduanya memakai layanan Node.js, Baileys, SQLite dan worker Rust yang sama. **Mulai dengan mode Tersedia** agar kamu bisa memeriksa izin dan simulasi sebelum mengaktifkan pengiriman langsung.

[Panduan tujuh tahap, pengujian dan pemulihan](docs/implementasi-mytwin.md) · [Server dan HTTPS privat](deploy/README.md) · [Android](android/README.md) · [Spesifikasi](docs/master-prompt-mytwin.md)

## Paket server Linux siap dijalankan

Bila kamu menerima `MyTwin-server-linux-x86_64.tar.gz`, gunakan Linux x86-64 dengan glibc dan Node.js 24. Paket sudah berisi worker Rust dan modul produksi. Siapkan Ollama dan model `qwen2.5:1.5b` di mesinmu jika ingin menggunakan AI lokal. Ekstrak ke direktori baru dan jalankan dengan akun biasa.

```bash
tar -xzf MyTwin-server-linux-x86_64.tar.gz
cd MyTwin
./deploy/start-server.sh
```

Buka [MyTwin lokal](http://127.0.0.1:8787/) dan buat kata sandi awal. Paket ini khusus server. Untuk Tauri, pembuatan APK dan rangkaian pengujian lengkap, gunakan arsip sumber. Dari repositori Git lengkap, `python3 deploy/package-linux.py /lokasi/baru/MyTwin-server-linux-x86_64.tar.gz` membangun paket dari revisi HEAD dengan Rust, npm, Git dan Python 3. Gunakan nama keluaran yang belum ada.

## Mulai di browser lokal dari kode sumber

Gunakan akun Linux biasa, Rust stable 1.89+, Node.js 22.13+ dengan `node:sqlite`, npm dan Ollama. Pengujian integrasi memakai Node.js 24. Jalankan Ollama di `127.0.0.1:11434`. Jika belum aktif, jalankan `OLLAMA_NO_CLOUD=1 ollama serve` di terminal terpisah. Dari akar proyek jalankan perintah berikut.

```bash
npm ci --prefix desktop/whatsapp --ignore-scripts
cargo build --release --locked
ollama pull qwen2.5:1.5b
node desktop/whatsapp/web.js
```

Buka [MyTwin lokal](http://127.0.0.1:8787/) di komputer itu. Buat kata sandi minimal 12 karakter. Di **Pengaturan** pilih **Hanya gunakan Ollama lokal** jika seluruh percakapan dan simulasi harus tetap di mesin server. Pastikan model tersedia di **Sistem**. Instalasi baru dapat berjalan tanpa kunci cloud. Pemuatan pertama model pada CPU bisa memakan waktu lebih dari satu menit.

## Coba tanpa akun WhatsApp

1. Biarkan koneksi terputus. Buka menu **WhatsApp** dan tambahkan dua kontak uji fiktif dalam format 8–15 digit dengan kode negara. Kolom nomor akun khusus untuk penautan.
2. Pilih kontak kedua, buka **Gaya balas**, pilih hubungan, nama tampilan, sapaan dan bahasa. Simpan. Tinjau **Memori** sebelum memakai data nyata.
3. Pilih **MyTwin Brain → + Fakta**. Isi misalnya “Hobi favoritnya menggambar”, kategori Kesukaan, jenis Tetap dan status Aktif. Centang hanya kontak kedua. Simpan.
4. Buka **Simulasi** dan tanyakan “Hobi favoritnya apa?”. Pilih koreksi, ubah jawabannya, bandingkan sebelum dan sesudah, lalu simpan di **Pusat latihan**. Ulangi untuk kedua kontak dan periksa perbedaannya. Simulasi tidak mengirim ke WhatsApp. Bila semua penyedia gagal, pratinjau berbasis aturan diberi label tersendiri.
5. Hapus kontak fiktif sebelum menautkan akun. Untuk pemakaian nyata, buka **WhatsApp → Akun saya**, pindai QR atau minta kode tautan. Tambahkan hanya kontak yang diizinkan. Baileys merupakan konektor tidak resmi. Periksa ketentuan WhatsApp dan persetujuan kontak.

## Saat meninggalkan HP

**Sibuk, Gaming, Kuliah, Coding, Rapat dan Perjalanan** langsung membalas teks dari kontak yang diizinkan ketika WhatsApp terhubung. Tersedia, Fokus dan Tidur membiarkan kamu membalas sendiri. Otomatis mengikuti jadwal pada zona pemilik, awalnya Asia/Makassar. Pilihan manual diutamakan. Jeda penggabungan per kontak dapat diatur 2, 5, 10 atau 30 detik. Waktu inferensi dan jaringan terpisah.

Balasan dikirim tanpa persetujuan draf dan berakhir dengan satu ✦. Gunakan **Inbox → Ambil alih chat** atau **Ambil alih semua chat** untuk membatalkan pekerjaan yang belum mulai dikirim. Balas langsung di WhatsApp. Balasan manual yang terdeteksi juga menjeda asisten. Pengiriman yang sudah dimulai tidak bisa ditarik melalui tombol ini. Pesan tanpa tanda terima tidak dikirim ulang secara otomatis.

Periksa **Ringkasan harian** untuk angka pesan unik, balasan yang diakui server, masalah, agenda dan tindak lanjut. Buka sumber bila masih tersedia. **Agenda & tugas** menampilkan undangan dan perkiraan konflik. Konfirmasi dan pengingat hanya mengubah catatan untuk pemilik.

## Data dan model

- Gemini → Groq → Ollama. Penyedia tanpa kunci dilewati. Mode lokal hanya menggunakan Ollama. Saat cloud diaktifkan, isi pesan dan konteks terpilih dapat dikirim ke penyedia terkait. Gunakan **Pengaturan** atau berkas privat `providers.env` berizin 0600. Periksa [contoh variabel](deploy/providers.env.example). Kunci dari lingkungan dikelola di server.
- Profil dan riwayat dipisahkan menurut sesi akun dan kontak. Memori kontak baru aktif 90 hari dengan pilihan 1, 7, 30 atau 90 hari. Pilihan lama dipertahankan. Matikan untuk menghentikan penyimpanan isi baru dan penggunaan riwayat, fakta serta contoh. Hapus data lama melalui Memori. Tinjau juga fakta, koreksi, catatan yang disimpan sendiri dan cadangan.
- Riwayat awal dari WhatsApp bergantung pada sinkronisasi perangkat. Hingga 100 pesan dapat diminta. Riwayat tidak memicu balasan. Ringkasan AI untuk memori memerlukan tinjauan pemilik. Contoh latihan memengaruhi konteks tanpa mengubah bobot model. Sasak dan bahasa campuran mengikuti contoh yang ada.
- Simpan data server di `~/.mytwin-server/` dan sesi desktop di `~/.config/mytwin/whatsapp-auth/`. Profil lama `owner.local.json` dimigrasi sebagai usulan privat. Data SQLite, kunci dan sesi memerlukan perlindungan berkas dan disk. Jangan memasukkannya ke Git atau log. Cadangkan sebelum migrasi.
- Aplikasi harus tetap berjalan agar otomasi, pengingat dan penerimaan pesan berfungsi. Keluar dari browser hanya mengakhiri sesi browser. Layanan dapat memulihkan mode aktif setelah restart.

## Desktop Linux dan media opsional

Di Debian atau Kali, siapkan paket sistem dengan administrator. Jalankan aplikasi sebagai pengguna biasa.

```bash
sudo apt install build-essential curl pkg-config libssl-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libgtk-3-dev
chmod +x ./start-mytwin.sh
./start-mytwin.sh
```

Launcher memeriksa Ollama, model lokal dan dependensi Node. Jika launcher yang menjalankan Ollama, ia akan menghentikannya saat ditutup. Pada mesin dengan RAM terbatas, siapkan layanan dan dependensi terlebih dahulu lalu jalankan `cargo run -j 1 --locked --manifest-path desktop/Cargo.toml`.

Untuk suara, foto dan video, pasang `ffmpeg cmake python3-venv speech-dispatcher speech-dispatcher-espeak-ng libnotify-bin` lalu jalankan `./setup-media.sh`. Klik media untuk analisis lokal dengan Whisper atau model visual. Batasnya 16 MB dan dua menit. Periksa hasilnya. Media tidak dijawab otomatis.

Latihan peran dua giliran di **Uji jawaban** tetap tersedia. Adaptasi dari [Kang & Sung (2024)](https://hdl.handle.net/10125/73600) hlm. 5–6 dan 13–14 dan [Qingsheng](https://github.com/tomwong001/qingsheng-skill).

## Uji regresi

Pasang dependensi Node termasuk dependensi pengembangan dan Chromium. `CHROMIUM` dapat menunjuk ke executable lain. Tes WebKit memerlukan `python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1 xvfb xauth` dan pustaka desktop.

```bash
cargo test --locked
TZ=UTC npm test --prefix desktop/whatsapp
CHROMIUM=/usr/bin/chromium npm run test:ui --prefix desktop/whatsapp
cargo test --locked --manifest-path desktop/Cargo.toml -j 2
xvfb-run -a python3 desktop/tests/ui.py
```

Soket WhatsApp dan data kontak dalam tes bersifat sintetis. Simulasi manual dengan layanan model nyata dijelaskan di [panduan implementasi](docs/implementasi-mytwin.md).
