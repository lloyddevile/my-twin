# Panduan implementasi MyTwin

Acuan kerja adalah [Master Prompt MyTwin](master-prompt-mytwin.md) pada basis Git `7aea50f`. Bagian A menjelaskan pengembangan. Worker mengambil instruksi percakapan dari bagian B saat kompilasi. Bagian C dipakai untuk penerimaan. Bila bagian B berubah, bangun ulang worker server dan desktop.

## Cara mencoba dalam lima menit

Masuk ke server pribadi atau jalankan [instalasi lokal](../README.md). Pastikan **Tersedia** dan biarkan WhatsApp tidak terhubung. Di **Pengaturan**, pilih lokal saja dan zona `Asia/Makassar`. Di **Sistem**, periksa Ollama dan nama model.

1. **WhatsApp** — tambahkan dua kontak uji berbeda di bawah daftar kontak. Jangan isi kolom pairing untuk simulasi. Nomor memakai kode negara, hanya angka.
2. **Inbox → Gaya balas** — pilih kontak kedua. Beri nama tampilan dan pilih Teman. Simpan. Di **Memori**, izinkan konteks untuk profil uji itu. Pilih Dosen untuk profil pertama.
3. **MyTwin Brain** — buat fakta Kesukaan yang aktif dan tetap, misalnya “Hobi favoritnya menggambar”. Beri akses hanya kepada teman. Tanpa centang, fakta tetap privat.
4. **Simulasi** — tanyakan “Hobi favoritnya apa?”. Lihat nama penyedia di hasil. Pilih koreksi dan tulis “Paling suka menggambar, Kak!”. Bandingkan dua hasil, simpan lalu uji kembali. Ulangi sebagai dosen. Periksa izin dan gaya pada kontak pertama. Model generatif dapat memilih kata berbeda.
5. **Inbox** — cari kontak kedua, tekan **Ambil alih chat**, lalu periksa label Manual. **Ikuti mode global** mengembalikan kendali chat ke pengaturan umum. Gunakan **Status sesi dan kontrol global** untuk mengambil alih semua chat.
6. **Agenda & tugas** — buat tugas dan pasang pengingat beberapa menit ke depan. Periksa **Ringkasan harian** pada tanggal setempat. Tugas manual tidak memiliki sumber chat. Hapus data uji sebelum menghubungkan akun yang sebenarnya.

## Tujuh tahap

| Tahap | Kondisi awal | Perubahan yang bisa diperiksa |
| --- | --- | --- |
| 1. MyTwin Brain | Editor profil JSON dan fakta bebas per kontak | Sebelas kategori, sumber, perubahan terakhir, jenis, masa berlaku, daftar izin dan status di SQLite. Migrasi menghasilkan usulan privat dan menjaga berkas lama. Usulan tulisan pemilik dapat diedit, diterima atau dihapus. |
| 2. Profil kontak | Daftar beberapa nomor dengan sejumlah jalur masih memakai nomor pertama | Pemilih yang sama di Inbox, Memori, Gaya balas, Pusat latihan, percakapan dan simulasi. Hubungan, sapaan, bahasa, nama, emoji, panjang, preferensi, pengecualian kategori, contoh dan kendali manual tersimpan per kontak dan sesi akun. |
| 3. Percakapan | Antrean bersama dan jalur simulasi terpisah | Jendela penggabungan per kontak, instruksi B, petunjuk suasana, contoh pemilik dan koreksi yang relevan. Perbandingan sebelum dan sesudah melalui jalur simulasi yang sama. Satu penanda ✦ pada teks keluar. |
| 4. Inbox | Tampilan satu daftar pesan, login dan koneksi sudah ada | Pencarian, filter penting dan belum dijawab, foto jika tersedia, inisial, status per chat, koreksi, kendali, tema dan kunci bertopeng. Sistem menampilkan koneksi, status push dan model. Pengaturan menampilkan percobaan serta kegagalan penyedia. |
| 5. Jadwal dan tugas | Jam mengikuti mesin, satu rentang aktivitas dan tidur | Sepuluh mode, pilihan manual tetap atau berbatas waktu, zona IANA, rentang melintasi tengah malam. Agenda, tugas, tenggat dan tindak lanjut dengan sumber, kepastian, konflik serta pengingat. |
| 6. Laporan dan pesan penting | Statistik sesi sementara | Jurnal SQLite untuk pesan unik dan bukti pengiriman. Ringkasan per hari, tautan sumber, agenda dan pekerjaan terbuka. Peringatan generik dan pengingat satu kali. |
| 7. PWA dan Android | PWA dasar dan peringatan saat halaman terbuka | Web Push berbasis VAPID, pencabutan perangkat, deduplikasi dan pembukaan Inbox. Service worker tanpa cache privat. Peluncur Android HTTPS dengan izin minimum. |

## Dari pesan masuk sampai balasan

1. `server.js` menerima peristiwa Baileys. Ia memeriksa sesi dan koneksi aktif, waktu, pengirim, jenis chat dan daftar izin. Nomor langsung atau pemetaan resmi LID diperlukan. Grup, status, nomor sendiri, pesan lama dan duplikat tidak masuk antrean. Riwayat sinkronisasi hanya untuk konteks yang diizinkan.
2. `inbox.js` menampilkan hingga 50 pesan terbaru. `journal.js` mencatat identitas unik pesan masuk dan perubahan status. `assistant.js` memisahkan pekerjaan per kontak, menunggu jendela tetap dari fragmen pertama dan menggabungkan teks. Satu kontak yang lambat tidak memblokir kontak lain. Media memerlukan analisis lokal atas pilihan pengguna.
3. `knowledge.js` dan `memory.js` memilih fakta yang masih berlaku dan sesuai topik, cakupan, memori serta pengecualian. Batas informasi selalu privat. Riwayat otomatis tidak dijadikan contoh tulisan pemilik. Permintaan yang dikenali sebagai upaya membuka rahasia dapat dijawab oleh aturan sebelum model dipanggil.
4. Worker Rust menerima data lewat stdin. Teks memakai Gemini, Groq lalu Ollama sesuai ketersediaan dan pengaturan. Kegagalan layanan pertama dapat memicu layanan berikutnya sebelum pengiriman. Kuota tersisa tidak ditebak. Dalam mode lokal hanya Ollama yang dicoba. Saat model gagal total, balasan otomatis tidak dikirim dan mode tetap aktif. Simulasi saja dapat menampilkan pratinjau aturan yang diberi label.
5. Aplikasi meninjau keluaran terhadap pola komitmen, waktu tanpa dasar, klaim tindakan dan pengungkapan data tertentu. Ia memeriksa lagi mode, sesi, kontak, pekerjaan yang dibatalkan dan izin fakta sebelum mengirim. Pekerjaan belum terkirim dibatalkan saat pengambilalihan. Gema jawaban sendiri disaring dengan ID dan penanda.
6. MyTwin memasang pendengar tanda terima sebelum memanggil `sendMessage`. Kegagalan atau batas tunggu tidak memicu pengiriman ulang. Bukti yang terlambat dapat memperbarui status. Inbox, sumber laporan dan status generasi diperbarui melalui layanan Node yang sama bagi Tauri dan PWA.

| Status | Bukti |
| --- | --- |
| Dibuat / mengirim | Ada ID keluar atau penulisan sedang berlangsung. |
| Diterima server | Ada konfirmasi WhatsApp atau bukti yang lebih kuat. |
| Sampai ke perangkat / dibaca | Ada peristiwa pengantaran atau pembacaan yang sesuai. Tidak semua penerima mengaktifkan tanda baca. |
| Ditolak | Ada penolakan eksplisit. |
| Belum diketahui | Koneksi terputus, konfirmasi tidak terlihat dalam 20 detik atau proses berhenti di tengah pengiriman. Periksa aplikasi WhatsApp sebelum membalas lagi. |

## Memori dan privasi

- Setiap profil baru dengan nomor memiliki memori aktif 90 hari. Ubah **Memori** sebelum memberi akses nyata. Riwayat lama yang tersedia dapat diimpor sampai 100 pesan setelah teks baru pertama. Konteks otomatis memilih hingga delapan baris terkini dan lima contoh pemilik yang diizinkan, ditambah ringkasan yang disetujui. Pengaturan belajar bisa dimatikan. Simulasi memakai gaya, fakta dan contoh kontak tanpa memasukkan riwayat chat langsung.
- Koreksi maksimal 12 pasang per profil dan 240 karakter per kolom. Worker memilih satu pasangan yang cukup mirip. Latihan tidak melatih ulang bobot. Jangan jadikan contoh sebagai tempat menyimpan rahasia atau tanggal yang cepat berubah.
- Perubahan izin, penghapusan fakta dan penonaktifan memori membatalkan penggunaan ringkasan dan konteks lama terkait. Aplikasi menyaring salinan yang dikenali dari fakta terbatas dan menahan contoh lama yang mengulang fakta yang dihapus. Pencocokan kata memiliki keterbatasan, terutama parafrasa. Tinjau juga koreksi dan informasi yang ditulis sendiri sebelum mengaktifkan otomatisasi.
- Mematikan memori menghentikan penyimpanan isi baru dan penggunaan riwayat untuk AI. Isi yang sudah tersimpan mengikuti masa simpan atau bisa dihapus eksplisit. Inbox aktif dapat tetap menampilkan pesan yang sedang ditangani. Identitas teknis pesan, waktu, nomor, status dan catatan notifikasi dipertahankan lokal hingga 90 hari untuk deduplikasi dan laporan. Notifikasi tidak memuat nomor atau potongan pesan.
- Riwayat, profil lama, fakta yang dikonfirmasi, contoh manual, agenda yang diedit dan cadangan dikelola terpisah. Menghapus satu jenis tidak menghapus arsip lainnya secara menyeluruh. Pencabutan izin tidak menarik data yang lebih dulu dikirim ke penyedia. Gunakan mode lokal bila diperlukan.
- Laporan menghitung status terakhir berdasarkan tanggal **masuk** pesan di zona pemilik. Tiga fragmen dengan satu balasan dapat dihitung sebagai tiga pesan masuk dan satu balasan. Tugas tertunda mencakup pekerjaan sebelumnya yang belum selesai. Jika isi sumber sudah hilang atau akses dicabut, angka historis dapat tetap ada tanpa teks sumber.
- Deteksi urgensi, suasana dan agenda menggunakan petunjuk bahasa. Tinjau waktu ambigu, undangan dan konflik. Konflik ditandai untuk jadwal aktif atau dua waktu berjarak kurang dari satu jam. Pengingat diperiksa tiap 15 detik selama proses berjalan. Tidak ada tindakan pengiriman uang, konfirmasi janji atau panggilan keluar.

## Hasil verifikasi di Linux

| Pemeriksaan | Hasil dan cakupan |
| --- | --- |
| Rust | 11 tes lulus. Worker rilis berhasil dibangun dengan lockfile. |
| Node.js 24 | 48 tes lulus tanpa dilewati. Meliputi login, perubahan password, pemulihan sesi, migrasi, isolasi, privasi, model, agenda, notifikasi dan status kirim. Zona proses disetel UTC untuk menguji WITA. |
| Tauri dan WebKitGTK | 1 tes jembatan proses lulus. Tes UI di WebKitGTK melalui Xvfb lulus dengan jembatan tiruan. |
| Chromium / Playwright | Alur login, koreksi, simulasi ulang, pengambilalihan chat kedua, agenda, filter, sumber laporan dan tema lulus. Pemeriksaan lebar 15 halaman lulus pada 320, 360, 390, 430, 768, 1024 dan 1440 piksel. |
| Push | Langganan dan pencabutan diuji dengan transport tiruan. Chromium menerima push sintetis melalui DevTools saat semua tab MyTwin ditutup. Sesudah membuka kembali Inbox, tepat satu notifikasi generik terlihat. Cache Storage kosong. |
| Ollama | Empat simulasi sintetis pada Qwen 2.5 1.5B lokal berhasil setelah penyesuaian batas waktu. Pada putaran yang diukur respons memerlukan sekitar 18–33 detik. Pemeriksaan aplikasi menyesuaikan jawaban rapat yang meragukan dan, pada pengulangan tes, tanggapan tentang kelelahan. Kecepatan dan pilihan kata dapat berubah. |
| Android | APK uji bertanda tangan v2 dan v3, manifest tanpa permintaan izin. Peluncur membuka aplikasi dalam browser. Lihat [catatan build](../android/README.md). |

**Pemetaan skenario C.** C1–C3 mencakup dua kontak bersamaan, pemisahan fakta, gaya dosen dan teman serta ketidakpastian jadwal. C4 dan C8 menguji permintaan data privat, pembatalan serta penarikan konteks. C5 memakai worker asli dan server HTTP tiruan untuk kuota Gemini, kegagalan Groq, Ollama dan mode lokal. C6 dan C7 memakai soket tiruan dengan konfirmasi lambat, penolakan, putus koneksi serta ambil alih saat inferensi. C9 memeriksa WITA lintas malam, restart, konflik dan hitungan. C10 memakai antarmuka browser dengan data sintetis. Lihat [perintah regresi](../README.md#uji-regresi).

Untuk mengulangi pengujian model nyata, jalankan Ollama dengan `qwen2.5:1.5b` yang sudah diunduh, lalu gunakan perintah ini dari akar proyek.

```bash
cargo build --release --locked
node desktop/whatsapp/model-smoke.js
```

Skrip membuat profil sementara, mengabaikan kunci cloud dan tidak menautkan WhatsApp. Empat pemeriksaan menilai ketidakpastian jadwal, nada formal, fakta yang boleh digunakan dan tanggapan tentang tugas yang bertambah. Hasil generatif tidak menjamin ketepatan untuk masukan lain.

**Belum diuji langsung** — penautan dan pengiriman melalui WhatsApp nyata, kuota akun Gemini atau Groq nyata, Web Push melalui penyedia eksternal ke ponsel fisik, aksesibilitas dengan pembaca layar fisik serta instalasi Android di perangkat. Uji fungsi tersebut hanya di lingkungan milikmu dengan izin yang sesuai. PWA dan peluncur memerlukan server yang tetap aktif. Model lokal memakai sumber daya perangkat. API cloud, domain, VPS dan layanan jaringan dapat memiliki biaya. Instalasi lokal tidak memerlukan langganan model cloud.

## Cadangan dan pemulihan

1. Ambil alih semua chat. Hentikan proses yang menggunakan data. Untuk unit contoh, jalankan `sudo systemctl stop mytwin`. Pada desktop, tutup aplikasi dan tunggu proses selesai. Jangan jalankan desktop dan server pada direktori sesi yang sama.
2. Salin seluruh direktori data ke lokasi privat terenkripsi. Untuk unit contoh, cadangkan `/var/lib/mytwin`, `/etc/mytwin.env`, konfigurasi proxy dan kode yang digunakan. Untuk server lokal, cadangkan `~/.mytwin-server` atau `MYTWIN_DATA`. Untuk desktop, cadangkan `~/.config/mytwin`. Sertakan `owner.local.json` dan berkas penyedia di lokasi lain bila dipakai. Pertahankan izin akses dan pemilik.
3. Simpan revisi lama. Sebelum memperluas basis data lama, aplikasi membuat `whatsapp-auth/before-brain.sqlite` sekali jika tabel profil lama terdeteksi dan belum ada tabel workspace. Salinan ini hanya mencakup SQLite. Periksa ruang disk dan lindungi berkas. Tes migrasi juga membuka snapshot baca-saja dan memeriksa `PRAGMA integrity_check`.
4. Pasang versi baru dari sumber bersih. Pakai `npm ci --prefix desktop/whatsapp --ignore-scripts` dan `cargo build --release --locked`. Mulai layanan sebagai pengguna biasa. Masuk ulang dan periksa sesi, daftar kontak, mode, zona, fakta privat, model, Inbox dan laporan sebelum kembali ke mode otomatis.
5. Bila perlu kembali, hentikan versi baru dan simpan salinan terpisah data terkini. Pulihkan kode lama dan direktori data lengkap dari cadangan yang cocok di lokasi kosong. Jika yang perlu dipulihkan hanya SQLite, pisahkan database aktif beserta WAL, SHM dan jurnalnya saat proses mati. Salin snapshot sebagai `mytwin.sqlite` dengan izin 0600. Hindari mencampur berkas jurnal atau kredensial dari dua waktu. Data setelah waktu cadangan mungkin tidak tampil. Tinjau ulang izin yang pernah dicabut, status pesan di WhatsApp dan kesegaran sesi sebelum mengaktifkan kembali. Jangan memutar ulang antrean.
