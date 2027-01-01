# MyTwin untuk Android

## 3.0 — WebView dan notifikasi native

Gunakan proyek [native](native/) untuk versi 3.0 (versionCode 5). Antarmuka dimuat dari host HTTPS MyTwin, termasuk tema Liquid Glass dan navigasi bawah. Build dengan perintah Gradle di bawah, bukan build.sh. Pasang dengan kunci yang sama dengan versi 2.0. Setelah masuk, buka menu hamburger untuk mengaktifkan notifikasi Android. Login memakai cookie WebView dan tidak dibagikan dengan Chrome. Layanan notifikasi berhenti saat keluar atau setelah sesi berakhir. Untuk pembaruan server, sertakan glass.css serta daftar aset pada backend web.

## 2.0 — Kotlin dan Jetpack Compose

Proyek [native](native/) memakai application ID lama dan versionCode 4. Gunakan kunci penandatanganan lama agar dapat memperbarui 1.2. Buka folder native di Android Studio atau gunakan Gradle 8.13, JDK 17, SDK 35 dan Build Tools 35.0.0. Dari akar repo jalankan `gradle -p android/native assembleRelease`, lalu tanda tangani APK unsigned di native/build/outputs/apk/release dengan apksigner. Jangan gunakan build.sh untuk v2.

Masuk ulang setelah memperbarui. Cookie sesi hanya disimpan di memori proses; masa sesi di server 12 jam. Beranda, Inbox, Brain dan Profil menggunakan API HTTPS langsung tanpa WebView. Fitur lanjutan seperti latihan, kalender dan pengaturan provider tetap tersedia melalui menu → Buka fitur lengkap di browser.

Di Profil nyalakan Notifikasi langsung dan izinkan notifikasi Android. Server mengirim jenis peringatan dan tag anonim lewat SSE pada /api/android/events untuk pesan penting serta pengingat yang diizinkan pengaturan kontak. Tidak perlu Firebase. Layanan foreground menampilkan indikator tetap, memakai jaringan dan dapat menambah pemakaian baterai. Menutup layar tidak memutus layanan, tetapi penghentian paksa, batasan daya, sesi kedaluwarsa atau restart server bisa memutusnya. Masuk kembali dan aktifkan lagi bila diperlukan. Peringatan selama koneksi terputus tidak diputar ulang.

Uji perangkat: perbarui dari versi 1.2, masuk, ganti tema dan mode, cek jeda per kontak, nyalakan notifikasi, jadwalkan pengingat uji lalu kembali ke layar utama Android. Periksa bahwa notifikasi tidak memuat isi chat, ketukan membuka Inbox dan keluar menghentikan layanan.

## Arsip — versi WebView

APK 1.1 membuka MyTwin langsung dalam WebView Android. Aktifkan Tailscale, buka aplikasi, lalu masuk dengan password MyTwin. Gunakan Android 7+ dengan Android System WebView terbaru. Sesi login terpisah dari Chrome. APK hanya meminta izin internet. Server tetap menangani WhatsApp dan AI. Untuk notifikasi saat aplikasi tertutup, gunakan Web Push melalui PWA Chrome.

## Build dan tanda tangan

Atur `export MYTWIN_HOST=mytwin.example.com` sesuai host HTTPS privat tanpa skema atau path. Alamat disematkan dalam APK; jangan bagikan APK pribadi secara publik. Gunakan kunci yang sama untuk pembaruan berikutnya.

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
