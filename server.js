'use strict';
/* Server multiplayer Kafilah.
   - Menyajikan versi web (folder public/) dan WebSocket di /ws pada port yang sama.
   - PORT bisa diatur lewat variabel lingkungan (bawaan 8080). Pasang di belakang Caddy untuk HTTPS. */
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const { Room, MAX_HUMANS } = require('./room');
const pay = require('./pay'), { openStore } = require('./store');

const PORT = +process.env.PORT || 8080, PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.txt': 'text/plain' };
const rooms = []; let roomSeq = 1;

const srv = http.createServer((req, res) => {
  let u = decodeURIComponent((req.url || '/').split('?')[0]);
  if (u === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, rooms: rooms.length, players: rooms.reduce((a, r) => a + r.count, 0) })); }
  if (u.startsWith('/api/pay/')) return pay.handle(req, res, u);
  if (u === '/kebijakan.html') { // isi data penjual dari variabel lingkungan (SELLER_NAME, SELLER_EMAIL, SELLER_WA, SELLER_CITY)
    const E = process.env, t = fs.readFileSync(path.join(PUB, 'kebijakan.html'), 'utf8'), esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    const out = t.split('[NAMA LENGKAP / NAMA USAHA]').join(esc(E.SELLER_NAME || '[NAMA LENGKAP / NAMA USAHA]')).split('[EMAIL]').join(esc(E.SELLER_EMAIL || '[EMAIL]'))
      .split('[NOMOR WHATSAPP]').join(esc(E.SELLER_WA || '[NOMOR WHATSAPP]')).split('[KOTA, PROVINSI]').join(esc(E.SELLER_CITY || '[KOTA, PROVINSI]')).split('[TANGGAL]').join(esc(E.SELLER_DATE || '22 Desember 2026'));
    res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' }); return res.end(out);
  }
  if (u.endsWith('/')) u += 'index.html';
  const f = path.normalize(path.join(PUB, u)); if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.stat(f, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const ext = path.extname(f), hdr = { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.html' || f.endsWith('sw.js') ? 'no-cache' : 'public, max-age=86400', 'access-control-allow-origin': '*' };
    res.writeHead(200, hdr); fs.createReadStream(f).pipe(res);
  });
});

const wss = new WebSocketServer({ server: srv, path: '/ws', maxPayload: 32 * 1024 });
function pickRoom() {
  let r = rooms.filter(r => r.count < MAX_HUMANS).sort((a, b) => b.count - a.count)[0]; // isi ruang yang sudah ramai dulu
  if (!r) { r = new Room(roomSeq++); rooms.push(r); }
  return r;
}
wss.on('connection', (ws, req) => {
  let room = null, me = null, n = 0, win = Date.now();
  ws.on('message', buf => {
    const now = Date.now(); if (now - win > 1000) { win = now; n = 0; } if (++n > 60) return; // batas 60 pesan/detik
    let m; try { m = JSON.parse(buf); } catch (e) { return; } if (!m || typeof m !== 'object') return;
    if (!me) { if (m.t === 'hello') { room = pickRoom(); me = room.join(ws, m); } return; }
    room.onMsg(me, m);
  });
  ws.on('close', () => { if (me) room.leave(me); });
  ws.on('error', () => {});
});
// detak simulasi 20 kali per detik
let last = Date.now();
setInterval(() => {
  const now = Date.now(), dt = Math.min(.1, (now - last) / 1000); last = now;
  for (let i = rooms.length - 1; i >= 0; i--) { const r = rooms[i]; if (!r.count) { if ((r.emptyT += dt) > 60) rooms.splice(i, 1); continue; } r.emptyT = 0; try { r.tick(dt); } catch (e) { console.error('room', r.id, e); } }
}, 50);
// periksa koneksi yang mati
setInterval(() => { for (const ws of wss.clients) { if (ws.alive === false) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 20000);
wss.on('connection', ws => { ws.alive = true; ws.on('pong', () => { ws.alive = true; }); });
pay.init(openStore).finally(() => srv.listen(PORT, () => console.log('Kafilah server on :' + PORT)));
