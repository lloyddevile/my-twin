# MyTwin untuk Android

**Pilihan utama** adalah memasang PWA dari Chrome melalui alamat HTTPS privat. Di perangkat yang terhubung ke jaringan server, buka MyTwin lalu pilih **Instal aplikasi** atau **Tambahkan ke layar utama**. Masuk dan aktifkan Web Push untuk perangkat itu di Pengaturan jika diperlukan.

## APK peluncur

APK ini menyimpan satu alamat HTTPS di penyimpanan privat aplikasi dan membukanya dengan browser sistem. Browser mengelola login, akses jaringan, instalasi PWA dan izin notifikasi. Server tetap mengerjakan pesan dan model. APK tidak membutuhkan izin Android, akses kontak, SMS, penyimpanan bersama, notifikasi, ataupun layanan latar belakang. Pencadangan otomatis aplikasi dan lalu lintas HTTP dinonaktifkan di manifest.

1. Gunakan perangkat dengan Android 7.0 atau lebih baru, browser terbaru dan jaringan yang dapat menjangkau server. Hubungkan VPN privat jika diperlukan.
2. Masukkan asal HTTPS server tepercaya tanpa jalur, nama pengguna, parameter atau token. Contoh `https://mytwin.example.com`. Periksa domain dan sertifikat di browser sebelum login. Jangan gunakan `127.0.0.1` dari HP untuk mengakses laptop.
3. Tekan **Buka MyTwin**. Alamat tersimpan setelah browser berhasil dipanggil. Untuk menghapusnya, bersihkan data peluncur. Keluar dan cabut langganan di browser secara terpisah.

## Build dan tanda tangan

Gunakan Linux, JDK 17, Android SDK Platform 35, Build Tools 35.0.0 serta keystore privat. Contoh berikut membuat kunci baru hanya untuk instalasi pertama. Untuk pembaruan, pertahankan kunci dan alias yang sama serta naikkan `versionCode`. Simpan cadangan kunci terenkripsi di luar repositori.

```bash
umask 077
mkdir -p "$HOME/.config/mytwin"
export ANDROID_HOME="$HOME/Android/Sdk"
export MYTWIN_KEYSTORE="$HOME/.config/mytwin/android-release.p12"
export MYTWIN_ALIAS=mytwin
keytool -genkeypair -keystore "$MYTWIN_KEYSTORE" -alias "$MYTWIN_ALIAS" -keyalg RSA -keysize 3072 -validity 10000 -storetype PKCS12
./android/build.sh
```

Masukkan kata sandi pada prompt alat. Jangan menaruhnya dalam argumen perintah, kode, log, atau paket. `BUILD_TOOLS` bisa diatur untuk memilih versi lain yang kompatibel. Skrip membangun DEX, mengemas sumber daya, menjalankan zipalign, menandatangani hasil dan memeriksa izin. Hasilnya `android/build/MyTwin.apk`. Verifikasi ulang dengan `apksigner verify --verbose --print-certs android/build/MyTwin.apk` dan `aapt dump permissions android/build/MyTwin.apk`. Periksa sidik jari penanda tangan sebelum memasang APK dari luar toko.

**Batas verifikasi** — artefak uji di workspace menggunakan kunci sementara, ECJ, dx, aapt, zipalign dan apksigner yang tersedia di lingkungan Linux. Verifikasi tanda tangan v2 dan v3 lulus. Manifest tidak meminta izin. Jalur SDK standar dengan D8 dan pemasangan pada perangkat fisik masih memerlukan verifikasi terpisah. Jika berpindah ke kunci produksi, hapus peluncur uji sebelum memasang versi baru. Akses lewat HTTPS privat tetap berfungsi tanpa APK.
