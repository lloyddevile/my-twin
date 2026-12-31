# MyTwin untuk Kali Linux di ThinkPad T490

[Pratinjau desktop](docs/mytwin-desktop.png) · [Jendela sempit](docs/mytwin-compact.png) · [Mode dan jadwal](docs/mytwin-modes.png) · [Simulasi Tauri](docs/mytwin-simulasi.png)

MyTwin membuat draf singkat dalam bahasa Indonesia dengan Ollama lokal. Untuk WhatsApp, pilih pesan dari satu kontak, periksa draf, lalu konfirmasikan pengiriman secara manual. Label `[Asisten AI]` ikut terkirim. Input yang diketik atau disunting di kolom pesan hanya untuk simulasi.

Gunakan contoh fiktif sampai kontak setuju pesannya diproses AI. Baileys adalah konektor tidak resmi dan penggunaannya dapat berisiko bagi akun.

## Persiapan

Jalankan dari folder proyek dengan akun biasa. Gunakan Rust 1.89 atau lebih baru untuk penguncian sesi, Node.js 22.13 atau lebih baru dengan modul bawaan `node:sqlite`, npm, serta [Ollama](https://ollama.com/download/linux). Rust tersedia melalui [rustup](https://rustup.rs). Internet diperlukan untuk instalasi, unduhan model dan koneksi WhatsApp.

```bash
sudo apt update
sudo apt install build-essential curl pkg-config libssl-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libgtk-3-dev
chmod +x ./start-mytwin.sh
./start-mytwin.sh
```

Launcher memeriksa Ollama di `127.0.0.1:11434`, mengunduh `qwen2.5:1.5b` jika diperlukan, menyiapkan dependensi Node dan membuka Tauri. Saat ditutup, launcher menghentikan Ollama jika sebelumnya ia yang menjalankannya. Untuk perangkat dengan RAM terbatas, setelah dependensi disiapkan jalankan Ollama terpisah lalu gunakan `cargo run -j 1 --manifest-path desktop/Cargo.toml`.

Jika beralih dari versi lama, tutup desktop dan layanan WhatsApp lama sebelum menggunakan sesi yang sama. Launcher baru tidak mematikan proses lain.

## Membalas pesan

Panel kiri berisi kontrol WhatsApp, mode sibuk, simulasi, dan panduan. Gunakan **Simulasi** untuk mengisi pesan contoh, atau tombol panah melingkar di **Ruang balas** untuk mengosongkan pesan serta draf. Panel **Aktivitas** merangkum status pesan yang masih ada dalam kotak masuk. Saat kosong, cincin menampilkan palet warna kategori. Pada jendela sempit, panel ini berpindah ke bawah.

1. Klik kartu **WhatsApp** dan isi nomor pengirim dari perangkat lain yang akan mengirim chat ke akunmu (8–15 digit, diawali kode negara, tanpa tanda +). Pilih **Mulai WhatsApp**. Jika QR muncul, pindai melalui menu perangkat tertaut di ponsel pemilik akun.
2. Tunggu status **Terhubung**, lalu tutup dialog. Pilih pesan masuk dari kontak tersebut. Pesan baru tidak mengubah pilihan.
3. Aktifkan **Mode sibuk**, lalu pilih **Buat draf**. Periksa isi balasan. Pesan sensitif, hasil terpotong atau pesan lebih dari 1000 karakter perlu dibalas sendiri. Filter kata kunci bisa keliru. Jika model menulis atas nama pemilik atau membuat janji, MyTwin mencoba menolaknya. Untuk pertanyaan singkat tentang kesibukan, aplikasi dapat menggunakan templat status sebagai pengganti draf bermasalah.
4. Pilih **Tinjau dan kirim**. Periksa nomor, pesan asli dan balasan sebelum memilih **Kirim sekarang**. Menutup dialog atau memilih **Batal** tidak mengirim apa pun.

Mengedit pesan, mengganti nomor, atau mematikan mode sibuk membatalkan draf di antarmuka. Untuk mengganti kontak, masukkan nomor baru lalu klik **Simpan nomor**. Sampai perubahan disimpan, layanan masih menerima pesan dari nomor sebelumnya. Mode sibuk mengatur pembuatan dan pengiriman draf. Gunakan **Hentikan WhatsApp** untuk memutus koneksi dan membersihkan inbox tanpa logout. Saat MyTwin dibuka lagi, sesi akan tersambung kembali. Untuk mencabut akses permanen, keluarkan MyTwin dari daftar perangkat tertaut di ponsel.

## Memori, gaya balas, dan privasi

- **Memori** dimatikan secara bawaan. Hanya aktifkan setelah kontak setuju. Layanan mencatat pesan teks baru yang diterima, caption, balasan yang berhasil dikirim, dan balasan pemilik yang terdeteksi. Tidak mengimpor riwayat sebelum persetujuan. **Percakapan** menampilkan hingga 100 entri per halaman.
- **Gaya balas** mengatur nada, panjang, emoji, sapaan, preferensi, dan fakta yang boleh disebut. Simulasi memakai profil yang dipilih tanpa menyertakan riwayat. Profil sebelum memilih nomor hanya untuk simulasi. Pengaturan terpisah menurut sesi dan nomor.
- Draf WhatsApp memakai hingga enam pesan sebelumnya dan ringkasan yang sudah disetujui ketika memori aktif. Pilih **Ringkas percakapan** untuk membuat usulan dari maksimal 24 entri terbaru, koreksi isinya, lalu klik **Gunakan ringkasan ini**. Periksa fakta secara manual.
- Pengaturan dan riwayat disimpan dalam `~/.config/mytwin/whatsapp-auth/mytwin.sqlite` dengan hak akses akun lokal, tanpa enkripsi tambahan. Menonaktifkan memori menghentikan penyimpanan dan penggunaan konteks. Pilih masa simpan 1, 7, 30, atau 90 hari. Pembersihan berjalan saat aplikasi dimulai, setiap jam saat aktif, dan saat membaca riwayat. Aplikasi yang ditutup tidak menjalankan pembersihan terjadwal.
- **Hapus riwayat kontak** atau **Hapus semua riwayat** menghapus pesan dan ringkasan SQLite setelah konfirmasi. Pengaturan profil, sesi WhatsApp, pesan di ponsel dan inbox sementara tidak ikut terhapus. Hentikan koneksi untuk mengosongkan inbox. Jangan masukkan rahasia ke profil.
- **Analitik** memisahkan aktivitas inbox saat ini dari jumlah pesan tersimpan per hari. **Sistem** menampilkan CPU, RAM, model lokal dan durasi pembuatan draf. Pilih model teks dan visual di **Pengaturan**. Gunakan model yang dijalankan sepenuhnya di perangkat.

## Uji balasan dari nomor kedua

Jika muncul **Ganti nomor**, klik tombol itu, masukkan nomor pengirim kedua dan pilih **Simpan nomor**. Sesi login tetap aktif. Untuk menguji balasan otomatis, pilih **Sibuk** atau **Gaming**, konfirmasikan persetujuan kontak, biarkan opsi **Simulasi saja** aktif, lalu pilih **Aktifkan untuk sesi ini**. Pesan teks baru diproses Qwen secara berurutan; balasan dicatat sebagai simulasi dan tidak dikirim ke WhatsApp.

## Mode dan balasan otomatis

- **Tersedia** untuk membalas sendiri. **Sibuk** dan **Gaming** menyediakan bantuan draf. **Fokus** dan **Tidur** menjeda bantuan dan memprioritaskan notifikasi penting. Atur jam tidur harian di **Mode**, termasuk rentang lintas tengah malam. Jadwal menggunakan jam lokal. Klik **Simpan jadwal dan jeda**. Notifikasi desktop dapat dinonaktifkan di **Pengaturan**.
- **Balasan otomatis** mati saat mulai. Setelah WhatsApp terhubung, pilih Sibuk atau Gaming, konfirmasikan persetujuan kontak, lalu aktifkan sesi itu. Pesan teks baru diproses langsung oleh Qwen dengan gaya profil dan konteks yang disetujui. Pesan media dan pesan darurat tetap membutuhkan penanganan manual.
- Mode simulasi aktif bawaan dan tidak memanggil pengiriman WhatsApp. Hanya nonaktifkan simulasi setelah benar-benar siap mengirim nyata. Koneksi terputus, pergantian kontak, pergantian mode, jadwal tidur, balasan pemilik atau klik **Ambil alih** membatalkan antrean. Pesan diproses satu per satu dengan jeda 2–30 detik.

## Suara, foto, dan video

Untuk instalasi baru, jalankan saat Ollama aktif. Skrip memasang Whisper.cpp dan bobot tiny multibahasa ke `~/.local/share/mytwin/`, lalu menyiapkan Moondream di Ollama. Unduhan model sekitar 1,8 GB di luar Qwen. Proses ini cukup sekali.

```bash
sudo apt install ffmpeg cmake python3-venv speech-dispatcher speech-dispatcher-espeak-ng libnotify-bin
./setup-media.sh
```

Klik kartu media untuk mengunduh dan menganalisis pesan yang dipilih. Batas 16 MB dan dua menit. Whisper memakai bahasa Indonesia. Foto diproses oleh model visual. Untuk video, aplikasi mengambil cuplikan pada 10%, 50%, dan 85% durasi tanpa menganalisis trek suara. Hasil visual diringkas kembali dalam bahasa Indonesia bila memungkinkan. Terjemahan dapat mengubah detail. **Lihat hasil media asli** menampilkan keluaran model sebelum diringkas. File sementara dibersihkan setelah proses selesai. Analisis bisa memerlukan beberapa menit di CPU dan dapat salah mengenali ucapan atau detail gambar. Periksa hasilnya. **Bacakan** mengucapkan draf secara lokal via Speech Dispatcher, tanpa mengirim audio.

## Sesi dan koneksi

- Desktop menjalankan Node.js melalui soket Unix privat. Port HTTP 3011 tidak digunakan lagi. Hanya satu proses desktop dapat memegang kunci sesi. Saat pertama kali menautkan akun, klik **Mulai WhatsApp** dan pindai QR. Pada pembukaan berikutnya MyTwin otomatis menyambung dengan sesi dan nomor yang tersimpan. Tidak perlu menekan tombol mulai lagi. Balasan otomatis tetap mati saat aplikasi dibuka.
- Sesi dari [fork Baileys lloyddevile](https://github.com/lloyddevile/baileys) dan nomor kontak tersimpan di `~/.config/mytwin/whatsapp-auth/`. Jangan bagikan folder ini, termasuk sesi lama. Setelah logout terdeteksi, **Tautkan ulang** membuat folder sesi baru dan mempertahankan berkas lama.
- Inbox menampung hingga 50 pesan dalam RAM. Hanya pesan langsung dengan nomor yang cocok, termasuk teks caption gambar atau video, yang ditampilkan. Grup, pesan sendiri, riwayat lama dan identitas yang tidak dapat dipetakan ke nomor diabaikan. Memori percakapan bersifat opsional.
- Pergantian kontak tersimpan, putus koneksi, dan penghentian layanan menghapus inbox serta membatalkan draf terkait. Koneksi sementara yang putus dicoba lagi dengan jeda bertahap hingga 30 detik. Pesan yang masuk selama koneksi terputus mungkin tidak muncul kembali.
- Satu draf hanya dapat dikirim sekali. Jika hasil pengiriman tidak pasti, periksa percakapan di ponsel sebelum membalas sendiri. MyTwin tidak otomatis mengirim ulang. Status terkirim menunjukkan pemanggilan Baileys berhasil, bukan bukti pesan telah dibaca.

## Pengujian tanpa akun WhatsApp

Pasang dependensi Node terlebih dahulu jika belum disiapkan launcher. Tes desktop memerlukan Linux yang mengizinkan soket Unix lokal. Tes antarmuka opsional memakai WebKitGTK, Python GI dan Xvfb.

```bash
(cd desktop/whatsapp && npm install)
cargo test --locked
node desktop/whatsapp/server.test.js
cargo test --locked --manifest-path desktop/Cargo.toml -j 2
sudo apt install python3-gi gir1.2-gtk-3.0 gir1.2-webkit2-4.1 xvfb xauth
xvfb-run -a python3 desktop/tests/ui.py
```

Tes layanan menggunakan koneksi tiruan. Tes desktop memeriksa jalur Rust–Node dengan folder sementara tanpa login. Tes WebKitGTK menggunakan perintah Tauri simulasi. Tes ini tidak memverifikasi login atau pengiriman melalui jaringan WhatsApp.

Untuk simulasi AI di terminal, siapkan `ollama serve` jika belum aktif, jalankan `ollama pull qwen2.5:1.5b`, lalu `cargo run`. Ketik satu pesan dan tekan Enter. CLI menganggap mode sibuk aktif. Model memakai konteks 2048 token dan batas waktu 120 detik. Coba “Ini darurat” untuk memeriksa pengalihan tanpa memanggil AI.
