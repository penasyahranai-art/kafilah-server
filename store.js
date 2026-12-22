'use strict';
/* Penyimpanan data pembelian.
   - Jika DATABASE_URL diisi (mis. Neon Postgres gratis) → data tersimpan permanen di database.
   - Jika tidak → berkas data/store.json (hanya untuk uji coba; di Render gratis berkas ini HILANG saat server restart). */
const fs = require('fs'), path = require('path');

async function pgStore(url, PoolImpl) {
  const Pool = PoolImpl || require('pg').Pool;
  const pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 20000, connectionTimeoutMillis: 15000, ...(PoolImpl ? {} : { ssl: /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false } }) });
  pool.on('error', e => console.error('[db] koneksi terputus (akan dibuka lagi otomatis):', e.message)); // Neon tidur setelah 5 menit; jangan biarkan server mati
  await pool.query(`CREATE TABLE IF NOT EXISTS kf_players (pid TEXT PRIMARY KEY, sh TEXT NOT NULL, created TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`CREATE TABLE IF NOT EXISTS kf_orders (id TEXT PRIMARY KEY, pid TEXT NOT NULL, item TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL, method TEXT, created TIMESTAMPTZ NOT NULL DEFAULT now(), paid_at TIMESTAMPTZ)`);
  const one = async (q, a) => (await pool.query(q, a)).rows[0] || null;
  return {
    kind: 'postgres',
    getPlayer: pid => one('SELECT pid, sh FROM kf_players WHERE pid=$1', [pid]),
    addPlayer: (pid, sh) => pool.query('INSERT INTO kf_players (pid, sh) VALUES ($1,$2) ON CONFLICT (pid) DO NOTHING', [pid, sh]),
    addOrder: o => pool.query('INSERT INTO kf_orders (id, pid, item, amount, status) VALUES ($1,$2,$3,$4,$5)', [o.id, o.pid, o.item, o.amount, 'pending']),
    getOrder: id => one('SELECT id, pid, item, amount, status FROM kf_orders WHERE id=$1', [id]),
    setStatus: (id, status, method) => pool.query(`UPDATE kf_orders SET status=$2, method=COALESCE($3, method), paid_at=CASE WHEN $2='paid' THEN now() ELSE paid_at END WHERE id=$1 AND status<>'paid'`, [id, status, method || null]),
    owned: async pid => (await pool.query(`SELECT DISTINCT item FROM kf_orders WHERE pid=$1 AND status='paid'`, [pid])).rows.map(r => r.item),
    pending: async pid => (await pool.query(`SELECT id FROM kf_orders WHERE pid=$1 AND status='pending' AND created > now() - interval '2 days'`, [pid])).rows.map(r => r.id),
  };
}

function fileStore(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let d = { players: {}, orders: {} };
  try { d = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
  let t = null; const save = () => { clearTimeout(t); t = setTimeout(() => fs.writeFile(file + '.tmp', JSON.stringify(d), e => { if (!e) fs.rename(file + '.tmp', file, () => {}); }), 200); };
  return {
    kind: 'file',
    getPlayer: async pid => d.players[pid] ? { pid, sh: d.players[pid].sh } : null,
    addPlayer: async (pid, sh) => { if (!d.players[pid]) { d.players[pid] = { sh, created: Date.now() }; save(); } },
    addOrder: async o => { d.orders[o.id] = { ...o, status: 'pending', created: Date.now() }; save(); },
    getOrder: async id => d.orders[id] || null,
    setStatus: async (id, status, method) => { const o = d.orders[id]; if (o && o.status !== 'paid') { o.status = status; if (method) o.method = method; if (status === 'paid') o.paid_at = Date.now(); save(); } },
    owned: async pid => [...new Set(Object.values(d.orders).filter(o => o.pid === pid && o.status === 'paid').map(o => o.item))],
    pending: async pid => Object.values(d.orders).filter(o => o.pid === pid && o.status === 'pending' && Date.now() - o.created < 2 * 864e5).map(o => o.id),
  };
}

async function openStore(opts = {}) {
  const url = opts.url !== undefined ? opts.url : process.env.DATABASE_URL;
  if (url) return pgStore(url, opts.Pool);
  return fileStore(opts.file || process.env.DATA_FILE || path.join(__dirname, 'data', 'store.json'));
}
module.exports = { openStore };
