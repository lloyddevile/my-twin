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

## VPS Linux dengan systemd dan Caddy

Siapkan DNS domain khusus ke VPS, HTTPS 443 dan HTTP 80 untuk Caddy, akses SSH terbatas, Node di /usr/bin/node, Rust, npm, Ollama, Caddy. Gunakan paket sumber bersih tanpa node_modules, target, profil, sesi, atau kunci. Ekstrak ke direktori kerja pengguna biasa dan jalankan tiga langkah persiapan di atas. Pastikan Ollama aktif sebagai layanan dan nama model terlihat di `ollama list`. Lalu dari direktori kerja:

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
```

Isi berkas environment dengan satu baris `MYTWIN_ORIGIN=https://mytwin.example.com` menggunakan domain asli, tanpa garis miring akhir. Ganti domain di contoh deploy/Caddyfile, gabungkan blok tersebut ke konfigurasi Caddy yang sudah ada. Jangan tambahkan file_server. Pertahankan header Host asli. Jangan membuka port 8787 ke internet.

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl daemon-reload
sudo systemctl enable --now mytwin
sudo systemctl reload caddy
sudo systemctl status mytwin

```

Untuk Caddy, sebelum membuka layanan ke jaringan buat password melalui terminal SSH privat dengan perintah berikut. Jangan gunakan konfigurasi identitas Tailscale di proxy publik.

```bash
sudo -v
read -rs -p "Password MyTwin (minimal 12 karakter): " pw; echo
printf %s "$pw" | sudo -n -u mytwin /usr/bin/node -e 'require("/opt/mytwin/desktop/whatsapp/password").passwordStore("/var/lib/mytwin").authenticate(require("fs").readFileSync(0,"utf8"),undefined,true).then(ok=>{if(!ok)throw Error("Sudah diatur")})'
unset pw
sudo systemctl restart mytwin
```

Khusus Tailscale Serve privat: set MYTWIN_SETUP_TAILSCALE_USER ke nama login pemilik pada environment server. Hanya gunakan jika satu-satunya jalur masuk adalah Serve yang mengisi header identitas tepercaya dan loopback server dipercaya. Pemilik membuat password lewat halaman HTTPS. Setelah password dibuat, pendaftaran ditutup.

 Login melalui HTTPS dan isi **Kepribadian** atau transfer owner.local.json secara privat melalui SSH ke /var/lib/mytwin/owner.local.json (pemilik mytwin, izin 600). **Semua data server termasuk SQLite, sesi dan profil tersimpan tanpa enkripsi aplikasi.** Gunakan volume terenkripsi dan cadangan privat. Jika perlu membawa riwayat lama, hentikan kedua aplikasi dahulu, cadangkan data tujuan, lalu transfer seluruh isi ~/.config/mytwin/whatsapp-auth dari desktop Linux ke direktori whatsapp-auth kosong di /var/lib/mytwin dengan kepemilikan mytwin. Jangan gabungkan dua sesi dan jangan gunakan sesi yang sama di dua mesin. Untuk sesi baru, tautkan WhatsApp melalui QR atau pairing code, lalu aktifkan mode secara manual.

### Provider AI

Worker membaca kunci dari `data/providers.env` (mode berkas `0600`) atau dari
`MYTWIN_PROVIDER_FILE`. Urutannya adalah **Gemini -> Grok/xAI -> Ollama**. Jika
provider cloud gagal atau kuotanya habis, permintaan dilanjutkan ke provider
berikutnya. `GROQ_API_KEY` juga diterima sebagai kompatibilitas bila provider
kedua yang tersedia adalah Groq. Gunakan [`providers.env.example`](providers.env.example)
sebagai templat dan jangan commit berkas yang berisi kunci asli.

Pada VPS Linux, binary worker harus dibangun di Linux (atau melalui cross-compile
yang benar). Jangan menyalin `target/release/mytwin.exe` dari Windows ke VPS;
binary itu tidak dapat dieksekusi Linux.

## Operasi

- Di Android buka domain HTTPS di Chrome, pilih Instal aplikasi atau Tambahkan ke layar utama. PWA perlu koneksi. Di HP, 127.0.0.1 menunjuk ke HP, bukan VPS.
- Keluar mencabut sesi browser itu saja; asisten tetap berjalan. Sesi berakhir setelah 12 jam atau restart server. Ganti password di Pengaturan untuk mencabut semua sesi lainnya. Kunci akses lama tidak berlaku. Gunakan **Ambil alih** untuk menghentikan otomasi.
- Jadwal mengikuti TZ server. Restart memulihkan koneksi serta mode terakhir yang kamu pilih; Sibuk/Gaming aktif kembali setelah WhatsApp tersambung.
- Notifikasi browser perlu izin dan halaman aktif; tidak ada push saat aplikasi tertutup. PWA tidak menyimpan cache chat. Fitur media membutuhkan dependensi tambahan. Jangan aktifkan pelacakan isi permintaan di proxy.
- Tes: `cargo test --locked` dan `npm test --prefix desktop/whatsapp`. Tes menggunakan data sementara, bukan akun WhatsApp asli.
