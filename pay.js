'use strict';
/* Pembayaran Midtrans (Snap) untuk item eksklusif versi web.
   Variabel lingkungan (atur di Render → Environment):
     MIDTRANS_SERVER_KEY   kunci rahasia (JANGAN pernah ditaruh di game/klien)
     MIDTRANS_CLIENT_KEY   kunci publik untuk Snap
     MIDTRANS_PRODUCTION   "true" untuk uang sungguhan; selain itu mode Sandbox (uji coba)
     DATABASE_URL          database Postgres untuk catatan pembelian (wajib untuk mode Production)
   Alur: klien → /api/pay/order → token Snap → pemain membayar → Midtrans mengirim notifikasi ke
   /api/pay/notify (dan klien juga memanggil /api/pay/check) → server menanyakan status langsung ke
   Midtrans → item ditandai lunas. Item hanya terbuka berdasarkan jawaban Midtrans, bukan klaim browser. */
const crypto = require('crypto');
const CATALOG = require('./catalog.json'); // {id:{n, rp}} dibuat dari daftar toko game

const SK = process.env.MIDTRANS_SERVER_KEY || '', CK = process.env.MIDTRANS_CLIENT_KEY || '';
const PROD = process.env.MIDTRANS_PRODUCTION === 'true';
const SNAP = process.env.MIDTRANS_SNAP_BASE || (PROD ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com');
const API = process.env.MIDTRANS_API_BASE || (PROD ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com');
const SNAPJS = process.env.MIDTRANS_SNAPJS || SNAP + '/snap/snap.js';
const AUTH = 'Basic ' + Buffer.from(SK + ':').toString('base64');
const ID_RE = /^[A-Z2-9]{8}$/, SEC_RE = /^[A-Z2-9]{16}$/;
const sha = (alg, s) => crypto.createHash(alg).update(s).digest('hex');

let store = null, reason = '';
function enabled() { return !!(store && SK && CK && !reason); }

async function init(openStore) {
  if (!SK || !CK) { reason = 'kunci Midtrans belum diatur'; console.log('[pay] nonaktif: ' + reason); return; }
  if (PROD && !process.env.DATABASE_URL) { reason = 'mode Production butuh DATABASE_URL'; console.log('[pay] nonaktif: ' + reason); return; }
  if (PROD !== SK.startsWith('Mid-server-')) console.log('[pay] PERINGATAN: MIDTRANS_PRODUCTION=' + PROD + ' tetapi kunci terlihat seperti kunci ' + (SK.startsWith('SB-') ? 'Sandbox' : 'Production'));
  try { store = await openStore(); console.log(`[pay] aktif (${PROD ? 'PRODUCTION' : 'Sandbox'}, penyimpanan: ${store.kind})`); }
  catch (e) { reason = 'database gagal dibuka'; console.error('[pay] database gagal dibuka:', e.message); }
}

// batas permintaan sederhana per alamat IP
const hits = new Map();
function limited(ip, max) { const now = Date.now(), h = hits.get(ip) || { n: 0, t: now }; if (now - h.t > 60000) { h.n = 0; h.t = now; } h.n++; hits.set(ip, h); return h.n > max; }
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (now - h.t > 120000) hits.delete(k); }, 60000).unref();

async function auth(pid, sec, create) {
  if (!ID_RE.test(pid || '') || !SEC_RE.test(sec || '')) return false;
  const p = await store.getPlayer(pid), sh = sha('sha256', pid + ':' + sec);
  if (!p) { if (!create) return false; await store.addPlayer(pid, sh); return (await store.getPlayer(pid)).sh === sh; }
  return crypto.timingSafeEqual(Buffer.from(p.sh), Buffer.from(sh));
}

async function midtrans(method, url, body) {
  const r = await fetch(url, { method, headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  return { code: r.status, j };
}

// tanyakan status ke Midtrans lalu simpan; mengembalikan 'paid' | 'pending' | 'failed'
async function refresh(order) {
  if (order.status === 'paid') return 'paid';
  const { j } = await midtrans('GET', `${API}/v2/${encodeURIComponent(order.id)}/status`);
  const ts = j.transaction_status, amt = Math.round(+j.gross_amount);
  let st = 'pending';
  if ((ts === 'settlement' || (ts === 'capture' && j.fraud_status === 'accept')) && amt === order.amount) st = 'paid';
  else if (['deny', 'cancel', 'expire', 'failure'].includes(ts)) st = 'failed';
  if (st !== 'pending' || order.status !== 'pending') await store.setStatus(order.id, st, j.payment_type);
  if (st === 'paid') console.log(`[pay] LUNAS ${order.id} ${order.item} Rp${order.amount} (${j.payment_type})`);
  return st;
}

function readBody(req, max = 8192) {
  return new Promise((ok, no) => { let s = ''; req.on('data', c => { s += c; if (s.length > max) { no(new Error('big')); req.destroy(); } }); req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(e); } }); req.on('error', no); });
}
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };

async function handle(req, res, u) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  try {
    if (u === '/api/pay/config') return send(res, 200, { on: enabled(), ck: enabled() ? CK : '', snap: SNAPJS, prod: PROD, catalog: enabled() ? CATALOG : {} });
    if (req.method !== 'POST') return send(res, 405, { e: 'method' });
    if (u === '/api/pay/notify') { // notifikasi dari Midtrans
      const b = await readBody(req);
      const sig = sha('sha512', String(b.order_id) + String(b.status_code) + String(b.gross_amount) + SK);
      if (!enabled() || !b.signature_key || sig.length !== String(b.signature_key).length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(String(b.signature_key)))) return send(res, 403, { e: 'signature' });
      const o = await store.getOrder(String(b.order_id)); if (!o) return send(res, 200, { ok: true, unknown: true });
      return send(res, 200, { ok: true, status: await refresh(o) });
    }
    if (limited(ip, 40)) return send(res, 429, { e: 'Terlalu banyak permintaan, coba lagi sebentar.' });
    if (!enabled()) return send(res, 503, { e: 'Pembayaran belum aktif.' });
    const b = await readBody(req), pid = String(b.pid || ''), sec = String(b.sec || '');
    if (u === '/api/pay/order') {
      const it = CATALOG[b.item]; if (!it) return send(res, 400, { e: 'Item tidak dikenal.' });
      if (!(await auth(pid, sec, true))) return send(res, 403, { e: 'Kode pemain tidak cocok.' });
      if ((await store.owned(pid)).includes(b.item)) return send(res, 409, { e: 'Item ini sudah kamu miliki.', owned: true });
      const id = `KFL-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const host = req.headers['x-forwarded-host'] || req.headers.host, proto = req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http');
      const { code, j } = await midtrans('POST', `${SNAP}/snap/v1/transactions`, {
        transaction_details: { order_id: id, gross_amount: it.rp },
        item_details: [{ id: b.item, price: it.rp, quantity: 1, name: ('Kafilah - ' + it.n).slice(0, 50), category: 'Item game' }],
        callbacks: { finish: `${proto}://${host}/?bayar=${id}` },
        expiry: { unit: 'hours', duration: 24 },
      });
      if (code >= 300 || !j.token) { console.error('[pay] Snap gagal', code, JSON.stringify(j).slice(0, 300)); return send(res, 502, { e: 'Midtrans menolak membuat pembayaran. Coba lagi nanti.' }); }
      await store.addOrder({ id, pid, item: b.item, amount: it.rp });
      console.log(`[pay] pesanan ${id} ${b.item} Rp${it.rp}`);
      return send(res, 200, { order: id, token: j.token, url: j.redirect_url });
    }
    if (!(await auth(pid, sec, false))) return send(res, 403, { e: 'Kode pemain tidak ditemukan.' });
    if (u === '/api/pay/check') {
      const ids = (Array.isArray(b.orders) ? b.orders : [b.order]).slice(0, 10).map(String);
      for (const id of [...new Set([...ids, ...(await store.pending(pid))])].slice(0, 10)) { const o = await store.getOrder(id); if (o && o.pid === pid) await refresh(o).catch(() => {}); }
      const out = {}; for (const id of ids) { const o = await store.getOrder(id); out[id] = o && o.pid === pid ? o.status : 'unknown'; }
      return send(res, 200, { orders: out, items: await store.owned(pid) });
    }
    if (u === '/api/pay/owned') return send(res, 200, { items: await store.owned(pid) });
    return send(res, 404, { e: 'not found' });
  } catch (e) { console.error('[pay]', e.message); return send(res, 500, { e: 'Terjadi kesalahan di server.' }); }
}
// ---------- penyaring tampilan multiplayer ----------
// Saat pembayaran aktif, item eksklusif hanya terlihat oleh pemain lain bila server mencatatnya sudah dibayar.
const EX = { robe: new Map(), headc: new Map(), ids: new Set() };
for (const [id, it] of Object.entries(CATALOG)) {
  if (it.cat === 'jubah' && it.v) EX.robe.set(it.v.toLowerCase(), id);
  else if (it.cat === 'penutup' && it.v) EX.headc.set(it.v.toLowerCase(), id);
  else EX.ids.add(id);
}
function filterLook(look, owned) {
  if (!enabled()) return look;
  const own = new Set(owned || []), cfg = { ...look.cfg };
  let id = EX.robe.get(String(cfg.robe).toLowerCase()); if (id && !own.has(id)) cfg.robe = '#6b4426';
  id = EX.headc.get(String(cfg.headc).toLowerCase()); if (id && !own.has(id)) cfg.headc = '#f1ead8';
  const fix = (v, d) => v && EX.ids.has(v) && !own.has(v) ? d : v;
  return { cfg, ring: fix(look.ring, 'ring_emas'), lamp: fix(look.lamp, 'lamp_emas'), mountId: fix(look.mountId, 'mount_none') };
}
async function ownedFor(p) {
  if (!enabled() || !p || typeof p !== 'object') return [];
  const pid = String(p.pid || ''), sec = String(p.sec || '');
  try { return (await auth(pid, sec, false)) ? await store.owned(pid) : []; } catch (e) { return []; }
}
module.exports = { init, handle, filterLook, ownedFor, enabled };
