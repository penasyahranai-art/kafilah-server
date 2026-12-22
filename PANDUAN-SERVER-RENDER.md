# Panduan Memasang Server Kafilah di Render (Gratis, tanpa Terminal)

Semua langkah dilakukan lewat browser. Waktu yang dibutuhkan sekitar 15–20 menit.

Hasil akhirnya:
- **Versi web/PWA** bisa dimainkan di `https://kafilah-xxxx.onrender.com`
- **Alamat server** untuk CrazyGames dan versi Claude: `wss://kafilah-xxxx.onrender.com/ws`

> **Catatan tentang paket gratis Render:** server tidur kalau 15 menit tidak ada pemain, dan butuh sekitar 1 menit untuk bangun lagi. Selama server bangun, game tetap bisa dimainkan offline lalu tersambung otomatis. Cara membuatnya selalu bangun ada di bagian 5.

---

## 1. Ekstrak paket
Ekstrak **Kafilah-Server-Render.zip**. Hasilnya folder `kafilah-server` yang berisi:
`server.js`, `room.js`, `sim.js`, `chat.js`, `package.json`, `package-lock.json`, `render.yaml`, dan folder `public`.

## 2. Unggah ke GitHub
1. Daftar atau masuk di **github.com**.
2. Klik **+** di pojok kanan atas, lalu **New repository**.
   - Repository name: `kafilah-server`
   - Pilih **Public**. Lebih mudah dihubungkan ke Render, dan kode server tidak berisi rahasia apa pun.
   - Klik **Create repository**.
3. Di halaman repo yang masih kosong, klik tautan **uploading an existing file**.
4. Buka folder `kafilah-server` hasil ekstrak. **Pilih semua isinya** (Ctrl+A), lalu seret ke halaman GitHub.
   - Seret **isi foldernya**, bukan foldernya. `package.json` harus berada di halaman utama repo, bukan di dalam subfolder.
   - Folder `public` ikut terunggah bersama isinya. Pakai Chrome atau Edge agar folder bisa diseret.
5. Tunggu sampai semua berkas selesai terunggah, lalu klik **Commit changes**.
6. Periksa halaman repo. Harus terlihat `package.json`, `server.js`, dan folder `public`.

## 3. Buat server di Render
1. Buka **render.com**, klik **Get Started**, lalu pilih **GitHub** untuk masuk. Izinkan Render membaca repo-mu.
2. Klik **New +**, lalu **Web Service**, lalu pilih repo **kafilah-server**.
3. Isi pengaturannya:

| Kolom | Isi |
|---|---|
| Name | `kafilah` (nama ini jadi alamat servermu) |
| Region | **Singapore** |
| Branch | `main` |
| Language / Runtime | **Node** |
| Build Command | `npm install` |
| Start Command | `node server.js` |
| Instance Type | **Free** |

4. Buka **Advanced**. Isi **Health Check Path** dengan `/health`.
5. Klik **Deploy Web Service**. Tunggu 2–4 menit sampai statusnya hijau **Live** dan log menampilkan `Kafilah server on :10000`.

Kalau Render menanyakan kartu, kamu bisa lewati atau tutup. Paket Free biasanya tidak memerlukan kartu.

## 4. Cek apakah sudah jalan
Alamat servermu tertulis di bagian atas halaman Render, misalnya `https://kafilah-ab12.onrender.com`.

- Buka `https://ALAMATMU.onrender.com/health`. Jika muncul `{"ok":true,...}`, server sudah hidup.
- Buka `https://ALAMATMU.onrender.com`. Game terbuka, dan di papan peringkat muncul "● Pemain lain online".

**Alamat untuk game lain:** `wss://ALAMATMU.onrender.com/ws`. Kirim alamat ini ke Claude untuk dipasang di versi CrazyGames dan versi Claude.

## 5. (Opsional) Agar server tidak tertidur
1. Daftar gratis di **uptimerobot.com**.
2. Pilih **Add New Monitor**.
   - Type: **HTTP(s)**
   - URL: `https://ALAMATMU.onrender.com/health`
   - Interval: **5 minutes**
3. Simpan.

UptimeRobot akan "mengetuk" server tiap 5 menit, sehingga server tetap bangun.

Render memberi **750 jam gratis per bulan**. Satu server yang menyala terus memakai sekitar 744 jam, jadi masih cukup. Syaratnya, jangan membuat web service gratis lain di akun Render yang sama.

## 6. Kalau ingin memperbarui server nanti
Unggah berkas baru ke repo GitHub yang sama, dengan cara seperti langkah 2 (berkas lama akan ditimpa), lalu klik **Commit changes**. Render memasang versi baru secara otomatis dalam beberapa menit.

---

## Kapasitas paket gratis
- Hasil uji: satu ruang penuh berisi **30 pemain** ditambah bot hanya memakai sekitar 3% dari satu inti CPU dan 56 MB RAM. Paket Free Render sanggup menampung beberapa ruang sekaligus.
- Setiap pemain memakai sekitar 2 KB/detik, atau ±7,5 MB per jam bermain. Render punya batas bandwidth bulanan untuk akun gratis. Kalau batas itu terlampaui dan tidak ada kartu terdaftar, layanan gratis akan dihentikan sementara sampai bulan berikutnya. Untuk awal, ini cukup untuk ribuan jam bermain.
- Kalau pemain sudah ramai, server bisa dipindah ke paket berbayar Render atau ke VPS (lihat PANDUAN-SERVER-ORACLE.md) tanpa mengubah game. Yang perlu diganti hanya alamat di `config.json`.

## Kalau ada masalah
| Gejala | Penyebab dan solusi |
|---|---|
| Deploy gagal: `Cannot find module` atau `package.json not found` | Berkas terunggah di dalam subfolder. Ulangi langkah 2.4 dan seret **isi** foldernya. |
| `/health` lama sekali saat pertama dibuka | Server sedang bangun (±1 menit). Tunggu, lalu muat ulang. |
| Game terbuka tapi selalu "offline" | Pastikan halaman dibuka lewat `https://`, lalu cek tab **Logs** di Render. |
