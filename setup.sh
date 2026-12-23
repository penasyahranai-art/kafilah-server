#!/usr/bin/env bash
# Pasang server Kafilah di Ubuntu (Oracle Cloud Free) dalam satu langkah.
# Pemakaian:  sudo bash setup.sh NAMA-DOMAIN      contoh: sudo bash setup.sh kafilah-game.duckdns.org
set -euo pipefail
DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then echo "Tulis domainmu. Contoh: sudo bash setup.sh kafilah-game.duckdns.org"; exit 1; fi
if [ "$(id -u)" != "0" ]; then echo "Jalankan dengan sudo."; exit 1; fi
DIR=/opt/kafilah-server
SRC="$(cd "$(dirname "$0")" && pwd)"

echo "== 1/6 Memasang Node.js 20, Caddy, dan alat pendukung"
apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https iptables-persistent netfilter-persistent
if ! command -v node >/dev/null || [ "$(node -v | cut -c2- | cut -d. -f1)" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "== 2/6 Menyalin berkas server ke $DIR"
id kafilah >/dev/null 2>&1 || useradd --system --home "$DIR" --shell /usr/sbin/nologin kafilah
mkdir -p "$DIR"
cp -r "$SRC"/server.js "$SRC"/room.js "$SRC"/sim.js "$SRC"/chat.js "$SRC"/package.json "$SRC"/public "$DIR"/
cd "$DIR" && npm install --omit=dev --no-audit --no-fund
chown -R kafilah:kafilah "$DIR"

echo "== 3/6 Membuka port 80 dan 443 di firewall Ubuntu"
for p in 80 443; do
  iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport $p -j ACCEPT
done
netfilter-persistent save

echo "== 4/6 Membuat layanan kafilah (menyala otomatis)"
cat > /etc/systemd/system/kafilah.service <<EOF
[Unit]
Description=Server multiplayer Kafilah
After=network.target
[Service]
User=kafilah
WorkingDirectory=$DIR
Environment=PORT=8080
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
LimitNOFILE=65535
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now kafilah
systemctl restart kafilah

echo "== 5/6 Mengatur HTTPS untuk $DOMAIN (Caddy, sertifikat otomatis)"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
  encode gzip
  reverse_proxy 127.0.0.1:8080
}
EOF
systemctl restart caddy

echo "== 6/6 Memeriksa"
sleep 3
curl -s http://127.0.0.1:8080/health && echo
echo
echo "Selesai. Buka https://$DOMAIN untuk bermain versi web."
echo "Alamat server untuk config.json:  wss://$DOMAIN/ws"
echo "Kalau HTTPS belum jalan, tunggu 1-2 menit lalu cek: sudo journalctl -u caddy -n 50"
