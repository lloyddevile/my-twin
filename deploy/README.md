# MyTwin Server dan PWA

Untuk satu pemilik dengan beberapa nomor kontak AI. Server menjalankan Node, SQLite, Baileys dan worker Rust tanpa Tauri. Ollama tetap di loopback server. Jangan jalankan dua instance pada direktori data yang sama. Jangan mengekspos port Ollama, folder proyek, atau data ke web.

## Coba lokal

Dari akar proyek, gunakan Node 22.13+ dengan node:sqlite, Rust stable, npm, dan Ollama. Jalankan satu kali:

```sh
npm ci --prefix desktop/whatsapp --ignore-scripts
cargo build --release --locked
ollama pull qwen2.5:1.5b
```

Mulai dengan `node desktop/whatsapp/web.js`. Buka http://127.0.0.1:8787 di komputer yang sama. Buat password minimal 12 karakter pada akses pertama. Server menyimpan salt dan hash scrypt di password.json, bukan password asli. Default lokal menggunakan profil owner.local.json dari akar proyek dan direktori WhatsApp baru di ~/.mytwin-server/whatsapp-auth. Tidak otomatis menyalin kredensial desktop. Jangan unggah kunci atau profil ke Git.

## Server Linux privat dengan systemd dan Caddy

Gunakan jaringan privat atau VPN dan nama HTTPS yang dapat dijangkau perangkatmu. Sediakan sertifikat yang dipercaya perangkat. Misalnya, gunakan Tailscale Serve khusus tailnet atau Caddy dengan sertifikat internal yang dipercaya atau validasi DNS. Batasi akses proxy di firewall ke jaringan yang kamu izinkan. Biarkan Node di loopback, pertahankan Host asli dan hindari pencatatan badan permintaan, cookie, header privat atau isi respons. Port Ollama dan port 8787 tidak perlu dibuka keluar. Jangan gunakan perintah publikasi hanya untuk memasang PWA atau APK.

Siapkan Node di `/usr/bin/node`, Rust stable, npm, Ollama dan proxy HTTPS pilihanmu. Jalankan langkah persiapan di atas dari salinan sumber bersih dengan akun biasa. Pastikan `ollama list` menampilkan model yang diinginkan untuk akun yang menjalankan layanan Ollama. Jika ada instalasi lama, ikuti [pencadangan dan rollback](../docs/implementasi-mytwin.md#cadangan-dan-pemulihan) sebelum mengganti kode. Perintah ini untuk instalasi pertama di Linux.

```sh
id mytwin >/dev/null 2>&1 || sudo useradd --system --user-group --home-dir /var/lib/mytwin --shell /usr/sbin/nologin mytwin
sudo install -d /opt/mytwin/desktop /opt/mytwin/target/release
sudo install -d -m 700 -o mytwin -g mytwin /var/lib/mytwin
sudo cp -a desktop/ui desktop/whatsapp /opt/mytwin/desktop/
sudo install -m 755 target/release/mytwin /opt/mytwin/target/release/mytwin
sudo chown -R root:root /opt/mytwin
sudo chmod -R a+rX /opt/mytwin
sudo install -m 644 deploy/mytwin.service /etc/systemd/system/mytwin.service
sudoedit /etc/mytwin.env
sudo chmod 600 /etc/mytwin.env
```

Isi environment dengan `MYTWIN_ORIGIN=https://mytwin.example.com` menggunakan origin asli tanpa garis miring akhir. Untuk Web Push, isi `MYTWIN_PUSH_CONTACT=mailto:alamat-admin@example.com` dengan kontak administrasi yang valid. Unit menetapkan `MYTWIN_DATA=/var/lib/mytwin`. Jaga agar berkas rahasia dimiliki akun layanan dan hanya dapat dibaca akun tersebut.

Buat password awal lewat terminal privat **sebelum** mengaktifkan akses proxy. Autentikasi awal akan ditolak jika berkas password sudah ada. Masukkan kata sandi melalui prompt tanpa menampilkannya di riwayat perintah.

```bash
sudo -v
read -rs -p "Password MyTwin (minimal 12 karakter): " pw; echo
printf %s "$pw" | sudo -n -u mytwin /usr/bin/node -e 'require("/opt/mytwin/desktop/whatsapp/password").passwordStore("/var/lib/mytwin").authenticate(require("fs").readFileSync(0,"utf8"),undefined,true).then(ok=>{if(!ok)throw Error("Sudah diatur")})'
unset pw
```

Untuk Caddy, ubah domain dalam [contoh](Caddyfile) lalu gabungkan blok reverse proxy ke konfigurasi privat yang ada. Sesuaikan TLS dengan rancangan jaringanmu. Jangan tambahkan `file_server`.

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl daemon-reload
sudo systemctl enable --now mytwin
sudo systemctl reload caddy
sudo systemctl status mytwin
```

Khusus Tailscale Serve privat, kamu juga bisa melewati pembuatan password terminal dan memakai penyiapan satu kali. Dalam hal ini set MYTWIN_SETUP_TAILSCALE_USER ke nama login pemilik pada environment server. Hanya gunakan jika satu-satunya jalur masuk adalah Serve yang mengisi header identitas tepercaya dan loopback server dipercaya. Pemilik membuat password lewat halaman HTTPS. Setelah password dibuat, pendaftaran ditutup.

Untuk profil lama, salin `owner.local.json` melalui saluran privat ke `/var/lib/mytwin/owner.local.json` sebelum proses pertama (pemilik mytwin, izin 600). Sesudahnya gunakan **Profil lama** atau isi **MyTwin Brain** dari aplikasi. Tinjau akses setiap fakta. **Semua data server termasuk SQLite, sesi dan profil tersimpan tanpa enkripsi aplikasi.** Gunakan volume terenkripsi dan cadangan privat. Jika perlu membawa riwayat lama, hentikan kedua aplikasi dahulu, cadangkan data tujuan, lalu transfer seluruh isi ~/.config/mytwin/whatsapp-auth dari desktop Linux ke direktori whatsapp-auth kosong di /var/lib/mytwin dengan kepemilikan mytwin. Jangan gabungkan dua sesi dan jangan gunakan sesi yang sama di dua mesin. Untuk sesi baru, tautkan WhatsApp melalui QR atau pairing code, lalu aktifkan mode secara manual.

### Provider AI

Kunci bisa dikelola di **Pengaturan** atau `providers.env` di direktori data. Gunakan izin 0600 dan [contoh tanpa rahasia](providers.env.example). Variabel lingkungan mengesampingkan isi berkas. Gunakan `MYTWIN_PROVIDER_FILE` bila lokasi berbeda. Pastikan akun layanan dapat membuat dan mengganti file sementara di direktori itu. Jika memakai unit systemd, simpan di `/var/lib/mytwin`.

Urutan percobaan adalah **Gemini → Groq → Ollama**. Kunci Grok/xAI lama tidak dipakai untuk Groq. Periksa nama model yang tersedia di akunmu. Tanpa kunci, penyedia tersebut dilewati. Batas waktu tiap layanan cloud adalah 22 detik, Ollama hingga 120 detik. Kode HTTP 429 pada layanan cloud memicu jeda satu menit. Saat semua gagal, periksa **Sistem**, **Pengaturan** dan Inbox. Tidak ada pengiriman ulang otomatis. Untuk privasi maksimal pilih mode lokal di Pengaturan, jalankan Ollama dengan `OLLAMA_NO_CLOUD=1` dan gunakan model yang diunduh di mesin itu.

Pada VPS Linux, binary worker harus dibangun di Linux (atau melalui cross-compile
yang benar). Jangan menyalin `target/release/mytwin.exe` dari Windows ke VPS;
binary itu tidak dapat dieksekusi Linux.

## Operasi

- Di Android buka domain HTTPS di Chrome, pilih Instal aplikasi atau Tambahkan ke layar utama. PWA perlu koneksi. Di HP, 127.0.0.1 menunjuk ke HP, bukan VPS.
- Keluar mencabut sesi browser itu saja; asisten tetap berjalan. Sesi berakhir setelah 12 jam atau restart server. Ganti password di Pengaturan untuk mencabut semua sesi lainnya. Kunci akses lama tidak berlaku. Gunakan **Ambil alih** untuk menghentikan otomasi.
- Jadwal memakai zona IANA di **Pengaturan**, awalnya `Asia/Makassar`. Setelah restart, login ulang dan periksa indikator koneksi, kontak, mode efektif, penyebab, waktu berakhir dan status Ollama. Periksa **Ringkasan harian** sebelum menindaklanjuti pengiriman berstatus belum diketahui.
- Aktifkan izin notifikasi dan **Web Push → Aktifkan di perangkat ini** untuk setiap browser yang diinginkan. Cabut langganan sebelum menyerahkan perangkat ke orang lain. Keluar dari sesi tidak mencabut langganan. Layanan browser memerlukan akses keluar ke internet. Pasangan VAPID dibuat saat server pertama dijalankan dalam `push-vapid.json`. Simpan berkas ini bersama cadangan. Jika kunci berubah, cabut dan daftarkan lagi perangkat.
- Tanpa langganan, browser yang diberi izin bisa memberi peringatan melalui polling saat halaman aktif. Push memakai service worker dan bergantung pada browser serta kebijakan OS. Notifikasi generik tidak menyertakan isi chat. Penerimaan oleh layanan push belum membuktikan tampilan pada perangkat.
- Uji perangkat secara privat dengan menambahkan tugas manual dan jadwal pengingat beberapa menit ke depan, aktifkan notifikasi, lalu tutup seluruh tab MyTwin. Pastikan server tetap menyala. Periksa notifikasi generik, arah ke Inbox setelah login, dan status push terakhir di **Sistem**. Cabut langganan dan ulangi dengan pengingat baru. MyTwin tidak menghubungi kontak dari pengingat.
- Akses HTTP biasa hanya untuk loopback. Pengaturan `MYTWIN_BIND` selain loopback memerlukan password yang sudah dibuat dan origin HTTPS. Node tetap melayani HTTP internal. Gunakan hanya di belakang gateway yang mengisolasi port internal dan menangani TLS.
- Jalankan [tes regresi](../README.md#uji-regresi) sebelum memperbarui instalasi. Periksa [panduan Android](../android/README.md) untuk akses HP.
