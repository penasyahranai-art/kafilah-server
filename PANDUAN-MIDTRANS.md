# Panduan Menghubungkan Toko Kafilah ke Midtrans

Panduan ini untuk server di **https://kafilah.onrender.com**. Pembayaran Rupiah hanya aktif di **versi web**. Versi CrazyGames dan versi Claude tetap memakai Dinar.

Kerjakan bagian-bagian di bawah sesuai urutan. Ada 3 akun yang perlu disiapkan:
- **Neon**: database gratis untuk mencatat pembelian
- **Midtrans**: penerima pembayaran
- **Render**: tempat server berjalan, sudah kamu punya

Mulai dari mode **Sandbox** (uji coba tanpa uang sungguhan). Pindah ke **Production** hanya setelah semuanya lancar.

---

## A. Perbarui server di GitHub
1. Ekstrak **Kafilah-Server-Render.zip**.
2. Buka repo `kafilah-server` di GitHub, lalu pilih **Add file → Upload files**.
3. Seret **semua isi** folder `kafilah-server` ke halaman itu. Berkas lama akan ditimpa. Berkas baru di paket ini antara lain `pay.js`, `store.js`, `catalog.json`, dan `public/kebijakan.html`.
4. Klik **Commit changes**. Render memasang versi baru secara otomatis dalam 2–4 menit.

Sampai kunci Midtrans diisi di bagian D, toko di web tetap memakai Dinar, jadi pembaruan ini aman.

## B. Buat database gratis di Neon
Database ini mencatat pembelian. Penyimpanan berkas di Render gratis terhapus setiap kali server restart, jadi pembelian **wajib** disimpan di database.

1. Buka **neon.com**, klik **Sign up**, lalu masuk dengan GitHub atau Google. Paket gratisnya tidak meminta kartu.
2. Buat project baru:
   - Nama: `kafilah`
   - Region: **AWS Asia Pacific (Singapore)**
3. Di halaman project, klik **Connect**, lalu salin **Connection string**. Bentuknya seperti ini:
   `postgresql://neondb_owner:xxxx@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`

Tabel dibuat otomatis oleh server saat pertama kali tersambung. Kamu tidak perlu membuatnya sendiri.

## C. Daftar Midtrans dan ambil kunci Sandbox
1. Buka **midtrans.com**, lalu pilih **Daftar**. Pilih jenis usaha **Individu/Perorangan**, siapkan KTP, dan gunakan rekening atas namamu sendiri.
2. Masuk ke **dashboard.midtrans.com**. Di kiri atas, pilih lingkungan **Sandbox**.
3. Buka **Settings → Access Keys** dan salin dua kunci:
   - **Server Key**: diawali `SB-Mid-server-`. Ini **RAHASIA**: jangan dikirim ke siapa pun, termasuk ke chat.
   - **Client Key**: diawali `SB-Mid-client-`.
4. Buka **Settings → Payment → Notification URL** (bisa juga bernama *Configuration*). Isi dua kolom ini:
   - **Payment Notification URL**: `https://kafilah.onrender.com/api/pay/notify`
   - **Finish Redirect URL**: `https://kafilah.onrender.com/`

   Simpan.

## D. Isi pengaturan di Render
Buka Render, pilih service **kafilah**, lalu **Environment → Add Environment Variable**. Tambahkan:

| Key | Value |
|---|---|
| `MIDTRANS_SERVER_KEY` | Server Key Sandbox (`SB-Mid-server-…`) |
| `MIDTRANS_CLIENT_KEY` | Client Key Sandbox (`SB-Mid-client-…`) |
| `MIDTRANS_PRODUCTION` | `false` |
| `DATABASE_URL` | connection string dari Neon |
| `SELLER_NAME` | nama lengkapmu atau nama usaha |
| `SELLER_EMAIL` | email untuk pembeli |
| `SELLER_WA` | nomor WhatsApp, misalnya `+62 812-xxxx-xxxx` |
| `SELLER_CITY` | kota dan provinsi |

Klik **Save, rebuild, and deploy**. Tunggu sampai statusnya **Live**, lalu buka tab **Logs**. Harus muncul baris:
`[pay] aktif (Sandbox, penyimpanan: postgres)`

Jika yang muncul `[pay] nonaktif: …`, alasannya tertulis di baris itu.

Data penjual otomatis tampil di **https://kafilah.onrender.com/kebijakan.html**. Halaman ini berisi produk, kontak, kebijakan pengembalian dana, dan privasi, yang dibutuhkan Midtrans saat meninjau situsmu.

## E. Uji pembayaran Sandbox
1. Buka **https://kafilah.onrender.com**, lalu pilih **Toko → ✦ Eksklusif** dan pilih item. Tombolnya harus menjadi **Beli Rp 15.000**.
2. Klik tombol itu. Halaman pembayaran Midtrans terbuka. Pilih **QRIS** atau **BCA Virtual Account**.
3. Bayar memakai simulator Sandbox Midtrans. Uang sungguhan tidak dipakai di mode Sandbox. Cari "Midtrans Sandbox Simulator" di dokumentasi Midtrans, tempel kode QR atau nomor VA dari halaman pembayaran, lalu klik bayar.
4. Dalam beberapa detik item terbuka dan muncul tulisan "…berhasil dibeli. Terima kasih!". Di Logs Render akan muncul `[pay] LUNAS …`.
5. Uji pemulihan pembelian:
   - Di toko, klik **Kode pembelian** dan salin kodenya.
   - Buka game di browser lain atau jendela samaran, lalu pilih **Kode pembelian → Pulihkan**.
   - Item yang sudah dibeli harus ikut muncul.

## F. Pindah ke Production (uang sungguhan)
1. Di dashboard Midtrans, lengkapi data dan ajukan **aktivasi akun Production**. Cantumkan situs `https://kafilah.onrender.com` dan halaman kebijakan. Tunggu persetujuan dari Midtrans.
2. Setelah disetujui, ganti lingkungan dashboard ke **Production**:
   - Ambil Server Key (`Mid-server-…`) dan Client Key (`Mid-client-…`).
   - Isi Notification URL dan Finish Redirect URL yang sama seperti di langkah C.4.
3. Di Render, ganti `MIDTRANS_SERVER_KEY` dan `MIDTRANS_CLIENT_KEY` dengan kunci Production, lalu ubah `MIDTRANS_PRODUCTION` menjadi `true`. Simpan dan deploy.
4. Lakukan satu pembelian sungguhan dengan nominal terkecil untuk memastikan semuanya berjalan.

Pengaman bawaan: mode Production tidak mau aktif tanpa `DATABASE_URL`, supaya tidak ada pembelian yang hilang.

---

## Cara kerja dan keamanan
- Server tidak pernah membuka item hanya karena browser bilang "sudah bayar". Server selalu **bertanya langsung ke Midtrans**, lalu memeriksa bahwa status lunas **dan** nominalnya sesuai harga.
- Notifikasi dari Midtrans diperiksa tanda tangannya (SHA-512 dengan Server Key). Notifikasi palsu ditolak.
- Harga ditentukan oleh `catalog.json` di server, bukan oleh game. Mengubah harga di browser tidak berpengaruh.
- Setiap pembeli punya **kode pembelian** acak, yang disimpan di server dalam bentuk hash. Tanpa kode yang benar, pembelian orang lain tidak bisa dilihat.
- Server Key hanya ada di pengaturan Render, tidak pernah di dalam game.
- Ada batas permintaan per alamat IP untuk mencegah serangan spam.

**Perlindungan dari item palsu:**
- *Di multiplayer:* server hanya menampilkan item eksklusif ke pemain lain jika item itu tercatat **sudah dibayar** di database. Item hasil mengubah data browser tidak terlihat oleh siapa pun.
- *Di game web:* setiap kali dibuka, game mencocokkan item eksklusif dengan catatan server. Item yang tidak tercatat dicabut dan perlengkapannya kembali ke bawaan. Item eksklusif yang dulu dibeli dengan Dinar, sebelum pembayaran Rupiah aktif, dikembalikan Dinarnya satu kali.
- Yang tidak bisa dicegah oleh game mana pun: orang yang mengubah kode game di browsernya sendiri bisa melihat item di **layarnya sendiri**. Pemain lain tetap tidak melihatnya, dan uangmu tidak berkurang.

## Jika server Render sedang tidur
Paket gratis Render tidur setelah 15 menit tanpa pemain. Midtrans akan mencoba mengirim ulang notifikasi beberapa kali, dan game juga memeriksa status pembayaran setiap 5 detik setelah pemain membayar. Jadi pembayaran tetap tercatat. Supaya lebih lancar, pasang **UptimeRobot** (lihat PANDUAN-SERVER-RENDER.md bagian 5).

## Mengubah harga atau menambah item eksklusif
Harga diambil dari daftar toko di game. Minta Claude mengubah atau menambah item. Claude akan membuat ulang `catalog.json` dan versi web sekaligus, lalu kamu unggah lagi ke GitHub seperti langkah A.

## Jika ada pembeli yang mengeluh
- Cari **Order ID** (`KFL-…`) di **Midtrans Dashboard → Transactions**.
- Item terbuka otomatis begitu statusnya *settlement*. Jika status sudah *settlement* tetapi item belum muncul di game pembeli, minta pembeli membuka toko. Game akan memeriksa ulang pembelian setiap kali dibuka. Pembeli juga bisa memulihkan item lewat **Kode pembelian**.
- Pengembalian dana bisa diproses lewat **Midtrans Dashboard → Transactions → Refund** (tergantung metode pembayaran) atau secara manual.
