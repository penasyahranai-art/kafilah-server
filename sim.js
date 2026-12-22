'use strict';
/* Simulasi dunia Kafilah di server. Aturannya disalin dari game (index.html) supaya hasilnya sama:
   generator dunia (bahaya/mata air), rantai rombongan, kecerdasan kafilah komputer, Ya'juj Ma'juj, Dajjal, cahaya. */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

// ---------- dunia (sama dengan getChunk di klien, hanya bagian bahaya) ----------
function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
const CH = 900, chunks = new Map();
const SAFES = [{ x: 2300, y: 300, r: 330, kind: 'makkah' }, { x: -700, y: -3600, r: 330, kind: 'madinah' }];
function getChunk(cx, cy) {
  const k = cx + ',' + cy; let c = chunks.get(k); if (c) return c;
  c = { hz: [] }; const ox = cx * CH, oy = cy * CH, isOrigin = cx === 0 && cy === 0;
  const n = 1 + Math.floor(hash(cx, cy, 8) * 2);
  for (let i = 0; i < n; i++) {
    const hx = ox + 160 + hash(cx, cy, 200 + i) * (CH - 320), hy = oy + 160 + hash(cx, cy, 300 + i) * (CH - 320), hr = 70 + hash(cx, cy, 400 + i) * 60;
    if (SAFES.some(z => (hx - z.x) ** 2 + (hy - z.y) ** 2 < (z.r + hr + 260) ** 2)) continue;
    c.hz.push({ x: hx, y: hy, r: hr, fire: !isOrigin && hash(cx, cy, 500 + i) < .5 });
  }
  if (chunks.size > 20000) chunks.clear();
  chunks.set(k, c); return c;
}
const chunkAt = (x, y) => getChunk(Math.floor(x / CH), Math.floor(y / CH));
function hazardAt(x, y) { for (const h of chunkAt(x, y).hz) if ((x - h.x) ** 2 + (y - h.y) ** 2 < h.r * h.r) return h; return null; }
function eachChunk(x0, y0, x1, y1, cb) { for (let i = Math.floor(x0 / CH); i <= Math.floor(x1 / CH); i++) for (let j = Math.floor(y0 / CH); j <= Math.floor(y1 / CH); j++) cb(getChunk(i, j)); }
const inSafe = (x, y) => SAFES.some(z => (x - z.x) ** 2 + (y - z.y) ** 2 < z.r * z.r);
const safesNear = (x, y, r) => SAFES.filter(z => (z.x - x) ** 2 + (z.y - y) ** 2 < (r + z.r) ** 2);

// generator acak berbenih (sama dengan klien) untuk serbuan Ya'juj Ma'juj
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function swarmUnits(seed, cx0, cy0, a, count) {
  const R = mulberry32(seed), r = (lo, hi) => lo + R() * (hi - lo), out = [];
  const cx = cx0 + Math.cos(a) * 1300, cy = cy0 + Math.sin(a) * 1300, px = -Math.sin(a), py = Math.cos(a);
  for (let i = 0; i < count; i++) { const w = r(-1300, 1300), dep = r(0, 900); out.push({ x: cx + px * w + Math.cos(a) * dep, y: cy + py * w + Math.sin(a) * dep, sp: r(130, 215), ph: r(0, TAU), dead: false }); }
  return out;
}

// ---------- kafilah ----------
let nextId = 1;
class Car {
  constructor(bot) { this.id = nextId++; this.bot = bot; this.alive = false; this.len = 10; this.x = 0; this.y = 0; this.a = 0; this.segs = []; this.walk = 0; this.spawnT = 0; this.seed = 0; this.boost = false; this.life = 0; }
  init(x, y, len) {
    this.x = x; this.y = y; this.a = Math.random() * TAU; this.target = this.a; this.wander = this.a; this.len = len; this.segs = []; this.alive = true; this.boost = false; this.spawnT = 2.5; this.thinkT = 0; this.dropT = 0; this.walk = 0; this.ally = 0;
    for (let i = 0; i < Math.floor(len); i++) this.segs.push({ x: x - Math.cos(this.a) * i * 6, y: y - Math.sin(this.a) * i * 6, a: this.a });
  }
  get headR() { return 13 + Math.min(11, this.len * .04); }
  get segR() { return 9 + Math.min(9, this.len * .03); }
  chain(dt, sp) {
    this.walk += sp * dt / 45; const gap = this.segR * 1.05; let px = this.x, py = this.y;
    for (const s of this.segs) { const dx = s.x - px, dy = s.y - py, dd = Math.hypot(dx, dy); if (dd > gap) { s.x = px + dx / dd * gap; s.y = py + dy / dd * gap; s.a = Math.atan2(-dy, -dx); } px = s.x; py = s.y; }
    const want = Math.max(0, Math.floor(this.len));
    while (this.segs.length < want) { const t = this.segs[this.segs.length - 1] || { x: this.x, y: this.y, a: this.a }; this.segs.push({ x: t.x, y: t.y, a: t.a ?? this.a }); }
    while (this.segs.length > want) this.segs.pop();
    if (this.spawnT > 0) this.spawnT -= dt;
    for (let i = 0; i < this.segs.length; i++) {
      const s = this.segs[i], sa = s.a ?? this.a, lane = (i % 3) - 1, j = Math.sin(i * 12.9898 + this.seed) * .45, off = (lane * 1.25 + j) * this.segR, back = Math.cos(i * 7.3 + this.seed) * this.segR * .5;
      s.px = s.x - Math.sin(sa) * off - Math.cos(sa) * back; s.py = s.y + Math.cos(sa) * off - Math.sin(sa) * back;
    }
    let a = this.x, b = this.y, c = this.x, e = this.y; for (const s of this.segs) { if (s.px < a) a = s.px; if (s.px > c) c = s.px; if (s.py < b) b = s.py; if (s.py > e) e = s.py; }
    this.bb = [a - 40, b - 40, c + 40, e + 40];
  }
}
const inBB = (k, x, y) => k.bb && x > k.bb[0] && x < k.bb[2] && y > k.bb[1] && y < k.bb[3];
function hitsBody(k, x, y, r) { if (!inBB(k, x, y)) return -1; const rr = (k.segR * .95 + r) ** 2; for (let i = 0; i < k.segs.length; i++) { const s = k.segs[i], sx = s.px ?? s.x, sy = s.py ?? s.y; if ((sx - x) ** 2 + (sy - y) ** 2 < rr) return i; } return -1; }

const OPT = {
  robe: ['#6b4426', '#2a2730', '#ece6d8', '#2f6b4a', '#2b4f7a', '#7a1f2b'], head: ['sorban', 'peci', 'ghutrah'],
  headc: ['#f1ead8', '#24242c', '#2e7d5b', '#a83232', '#d8c49a'], skin: ['#f0c9a0', '#c98f62', '#8d5a3b', '#5a3a28'], beard: [1, 0], item: ['lantern', 'torch', 'staff']
};
const pick = a => a[Math.random() * a.length | 0];
const randomCfg = () => Object.fromEntries(Object.entries(OPT).map(([k, v]) => [k, pick(v)]));
const COLORS = ['#5ec8e0', '#e07a5f', '#9b8cff', '#7fd18b', '#f28fb1', '#e8a33d', '#4fb3a5', '#c7a6ff', '#ff8f5a', '#8ec5ff', '#d4e157', '#ff6f91'];

module.exports = { TAU, clamp, rnd, angDiff, hash, hazardAt, eachChunk, inSafe, safesNear, SAFES, swarmUnits, Car, hitsBody, randomCfg, COLORS, pick };
