# Panduan Memasang Server Multiplayer Kafilah di Oracle Cloud (Gratis)

Server ini menjalankan dunia Kafilah bersama. Semua pemain dari CrazyGames, dari web/PWA sendiri, dan dari versi Claude masuk ke dunia yang sama. Isinya:

- Satu ruang menampung **30 pemain manusia**. Jika penuh, ruang baru dibuka otomatis.
- **Bot dari server** menjaga dunia tetap ramai. Jumlahnya berkurang ketika pemain manusia bertambah.
- Ada **chat ketik bebas dengan filter**: kata kasar, tautan, dan nama situs disensor.
- Ya'juj Ma'juj, Dajjal beserta tembakan apinya, dan musim 40 hari **sama untuk semua pemain** di area yang sama.
- Server yang sama juga **menyajikan versi web/PWA** di `https://DOMAINMU/`.
- Kalau server mati, game **otomatis beralih ke mode offline** dengan bot lokal, lalu mencoba tersambung lagi.

Waktu yang dibutuhkan sekitar 30–45 menit. Semua langkah ini gratis.

---

## 1. Buat akun dan VM di Oracle Cloud

1. Daftar di **cloud.oracle.com**, pilih *Start for free*. Oracle meminta kartu kredit atau debit untuk verifikasi, tetapi paket **Always Free** tidak ditagih.
2. Pilih *Home Region* yang dekat dengan pemainmu, misalnya **Singapore** atau **Jakarta** jika tersedia. Region ini tidak bisa diganti nanti.
3. Buka menu **Compute → Instances → Create instance**.
   - **Image**: Canonical **Ubuntu 22.04** atau 24.04.
   - **Shape**: *Ampere* **VM.Standard.A1.Flex**, dengan **2 OCPU dan 12 GB RAM** sudah lebih dari cukup. Tanda "Always Free-eligible" harus terlihat.
     - Jika muncul *Out of capacity*, coba lagi beberapa jam kemudian. Kamu juga bisa memakai **VM.Standard.E2.1.Micro** (gratis juga, cukup untuk ratusan pemain).
   - **SSH keys**: pilih *Generate a key pair for me*, lalu **unduh private key** dan simpan baik-baik.
4. Klik **Create**. Setelah statusnya *Running*, catat **Public IP address**.

## 2. Buka port 80 dan 443 di Oracle

1. Di halaman instance, klik **Subnet**, lalu **Security Lists**, lalu **Default Security List**.
2. Pilih **Add Ingress Rules** dan buat dua aturan:
   - Source CIDR `0.0.0.0/0`, IP Protocol TCP, Destination Port `80`
   - Source CIDR `0.0.0.0/0`, IP Protocol TCP, Destination Port `443`

Firewall di dalam Ubuntu akan dibuka otomatis oleh `setup.sh`.

## 3. Buat nama domain gratis (DuckDNS)

1. Buka **duckdns.org** dan masuk dengan akun Google atau GitHub.
2. Ketik subdomain, misalnya `kafilah-game`, lalu klik **add domain**.
3. Isi kolom *current ip* dengan **Public IP** VM-mu, lalu klik **update ip**.

Domainmu sekarang: **kafilah-game.duckdns.org**.

Kalau punya domain sendiri, buat *A record* yang mengarah ke IP VM.

## 4. Unggah dan pasang server

Lakukan langkah ini dari komputermu (Windows PowerShell, macOS Terminal, atau Linux).

```bash
# izin kunci (macOS/Linux)
chmod 600 ~/Downloads/ssh-key-*.key

# kirim paket server ke VM
scp -i ~/Downloads/ssh-key-*.key Kafilah-Server.zip ubuntu@IP_VM:~

# masuk ke VM
ssh -i ~/Downloads/ssh-key-*.key ubuntu@IP_VM
```

Setelah masuk ke VM:

```bash
sudo apt-get install -y unzip
unzip Kafilah-Server.zip && cd kafilah-server
sudo bash setup.sh kafilah-game.duckdns.org
```

Skrip ini memasang Node.js, server Kafilah sebagai layanan yang menyala otomatis saat VM restart, dan Caddy. Caddy mengurus **HTTPS gratis otomatis** dari Let's Encrypt.

Untuk memeriksa hasilnya:

- Buka **https://kafilah-game.duckdns.org**. Game versi web harus terbuka, dan di papan peringkat muncul "● Pemain lain online".
- Buka **https://kafilah-game.duckdns.org/health**. Hasilnya harus seperti `{"ok":true,"rooms":…,"players":…}`.

## 5. Sambungkan versi CrazyGames

Di dalam zip CrazyGames ada berkas **config.json**:

```json
{"server": "wss://YOUR-DOMAIN/ws"}
```

Ganti `YOUR-DOMAIN` dengan domainmu, misalnya `wss://kafilah-game.duckdns.org/ws`, lalu zip ulang dan unggah ke CrazyGames.

Selama isinya masih `YOUR-DOMAIN`, game tetap jalan dalam mode offline dengan bot lokal.

Di formulir CrazyGames, **Multiplayer** sekarang boleh dicentang setelah server hidup.

## 6. Versi di Claude

Versi Claude membaca `config.json` dengan cara yang sama. Beri tahu saya domainmu, dan saya akan mengisinya.

Catatan: halaman artefak Claude bisa saja memblokir koneksi ke server luar. Jika itu terjadi, versi Claude tetap memakai multiplayer bawaan Claude, atau mode offline.

Untuk mencoba server tanpa mengubah berkas, tambahkan alamat server di URL:
`…/index.html?server=wss://kafilah-game.duckdns.org/ws`

---

## Perawatan sehari-hari

| Keperluan | Perintah |
|---|---|
| Lihat status server | `sudo systemctl status kafilah` |
| Lihat log | `sudo journalctl -u kafilah -f` |
| Restart server | `sudo systemctl restart kafilah` |
| Perbarui versi game/server | unggah zip baru, `unzip -o`, lalu `sudo bash setup.sh DOMAINMU` lagi |
| Cek jumlah pemain | buka `https://DOMAINMU/health` |

Pengaturan yang bisa diubah: tambahkan baris `Environment=...` di `/etc/systemd/system/kafilah.service`, lalu jalankan `sudo systemctl daemon-reload && sudo systemctl restart kafilah`.

- `PORT` (bawaan 8080): port internal di balik Caddy.

**Kapasitas:** VM Ampere gratis (2–4 OCPU) sanggup melayani ratusan pemain sekaligus. Satu ruang berisi 30 pemain memakai sekitar 2–5% CPU. Bandwidth keluar gratis Oracle sebesar 10 TB/bulan cukup untuk ribuan jam bermain.

**DuckDNS:** IP publik VM Oracle tidak berubah selama instance tidak dihapus, jadi DuckDNS cukup diisi sekali.

**Keamanan dasar yang sudah ada:**
- Batas 60 pesan per detik per pemain.
- Pesan maksimal 32 KB.
- Chat difilter dan diberi jeda.
- Server memeriksa ulang setiap orb yang dimakan (harus dekat posisi pemain).
- Tampilan pemain divalidasi.
