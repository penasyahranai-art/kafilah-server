'use strict';
const pay = require('./pay');
const S = require('./sim');
const { TAU, clamp, rnd, angDiff, hazardAt, inSafe, safesNear, SAFES, swarmUnits, Car, hitsBody } = S;
const { cleanChat } = require('./chat');

const MAX_HUMANS = 30;
const DAYLEN = d => d === 1 ? 120 : d === 2 ? 60 : d === 3 ? 40 : 15;
const STORY_LEN = 20;            // panjang kisah babak akhir di klien (4+6+5+5 detik)
const ORB_R = (type, v) => type === 'besi' || type === 'tembaga' ? 9 : type === 'kurma' ? 8 : type === 'zamzam' ? 10 : type === 'cahaya' ? 3.5 + Math.random() * 3 + (v > 1 ? 2 : 0) : type === 'kahfi' ? 8 : 11;
const ORB_TYPES = new Set(['cahaya', 'kahfi', 'besi', 'tembaga', 'kurma', 'zamzam', 'harta']);
function rndOrbType() { const r = Math.random(); return r < .022 ? 'kahfi' : r < .037 ? 'besi' : r < .052 ? 'tembaga' : r < .061 ? 'kurma' : 'cahaya'; }
const GC = 400; // ukuran sel grid cahaya

class Room {
  constructor(id) {
    this.id = id; this.humans = new Map(); this.bots = []; this.orbs = new Map(); this.grid = new Map(); this.orbId = 1;
    this.sea = { n: 1, day: 1, t: 0, phase: 'dajjal', pt: 0, wave: false };
    this.nextEvent = +process.env.FIRST_EVENT || 30; this.nextType = process.env.FIRST_TYPE || 'swarm'; this.swarms = []; this.dajjals = []; this.fireballs = []; this.djId = 1;
    this.t = 0; this.snapT = 0; this.orbT = 0; this.pruneT = 0; this.zamT = 0; this.emptyT = 0;
  }
  // ---------- pengiriman ----------
  send(h, m) { if (h.ws.readyState === 1 && h.ws.bufferedAmount < 1 << 20) h.ws.send(typeof m === 'string' ? m : JSON.stringify(m)); }
  sendAll(m, near) { const s = JSON.stringify(m); for (const h of this.humans.values()) if (!near || (h.car.alive && (h.car.x - near.x) ** 2 + (h.car.y - near.y) ** 2 < near.r * near.r) || (!h.car.alive && !near.strict)) this.send(h, s); }
  info(c) {
    const o = { t: 'i', id: c.id, seed: c.seed, bot: c.bot ? 1 : 0 };
    if (c.bot) { o.ni = c.ni; o.cfg = c.cfg; o.col = c.col; o.mount = c.mount; }
    else { o.n = c.name; o.cfg = c.cfg; o.ring = c.ring; o.lamp = c.lamp; o.mount = c.mountId; }
    return o;
  }
  // ---------- pemain ----------
  get count() { return this.humans.size; }
  join(ws, hello) {
    const car = new Car(false); car.name = cleanChat(String(hello.n || '')).slice(0, 26) || 'Kafilah';
    car.seed = [...car.name].reduce((a, c) => a + c.charCodeAt(0), 0);
    this.setLook(car, hello);
    const h = { ws, car, known: new Set(), lastChat: 0, drops: 0, dropT: 0 };
    this.humans.set(car.id, h);
    this.send(h, { t: 'hi', id: car.id, room: this.id, sea: this.seaMsg() });
    for (const o of this.humans.values()) if (o !== h) this.send(h, this.info(o.car));
    for (const b of this.bots) this.send(h, this.info(b));
    this.sendAll(this.info(car));
    for (const d of this.dajjals) this.send(h, { t: 'dj', id: d.id });
    return h;
  }
  setLook(car, m) {
    const hex = /^#[0-9a-f]{6}$/i, c = m.cfg && typeof m.cfg === 'object' ? m.cfg : {};
    car.cfg = { robe: hex.test(c.robe) ? c.robe : '#6b4426', head: ['sorban', 'peci', 'ghutrah'].includes(c.head) ? c.head : 'sorban', headc: hex.test(c.headc) ? c.headc : '#f1ead8', skin: hex.test(c.skin) ? c.skin : '#c98f62', beard: c.beard ? 1 : 0, item: ['lantern', 'torch', 'staff'].includes(c.item) ? c.item : 'lantern' };
    const id = s => typeof s === 'string' && /^[a-z_]{1,24}$/.test(s) ? s : undefined;
    car.raw = { cfg: car.cfg, ring: id(m.ring), lamp: id(m.lamp), mountId: id(m.mount) };
    if (m.pay && typeof m.pay === 'object') car.payId = { pid: String(m.pay.pid || '').slice(0, 8), sec: String(m.pay.sec || '').slice(0, 16) };
    this.applyLook(car);
    // periksa item eksklusif yang benar-benar dibayar (paling sering tiap 3 detik per pemain)
    if (car.payId && pay.enabled()) this.refreshPaid(car);
  }
  refreshPaid(car) {
    const wait = (car.paidT || 0) + 3000 - Date.now();
    if (wait > 0) { if (!car.paidTimer) car.paidTimer = setTimeout(() => { car.paidTimer = null; this.refreshPaid(car); }, wait); return; }
    car.paidT = Date.now();
    pay.ownedFor(car.payId).then(items => { car.paid = items; this.applyLook(car); if (this.humans.has(car.id)) this.sendAll(this.info(car)); });
  }
  applyLook(car) { const l = pay.filterLook(car.raw, car.paid); car.cfg = l.cfg; car.ring = l.ring; car.lamp = l.lamp; car.mountId = l.mountId; }
  leave(h) { this.humans.delete(h.car.id); for (const b of this.bots) if (b.ally === h.car.id) b.ally = 0; this.sendAll({ t: 'g', id: h.car.id }); }
  onMsg(h, m) {
    const c = h.car;
    switch (m.t) {
      case 'st': { // keadaan kafilah pemain: [x,y,a,len,boost,alive,life,fort,safe]
        const s = m.s; if (!Array.isArray(s) || s.length < 9) return;
        const x = +s[0], y = +s[1]; if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e7 || Math.abs(y) > 1e7) return;
        const alive = !!s[5], life = s[6] | 0;
        if (alive && (!c.alive || life !== c.life || Math.hypot(x - c.x, y - c.y) > 600)) { c.init(x, y, clamp(+s[3] || 10, 1, 5000)); c.spawnT = 1.5; }
        c.alive = alive; c.life = life; if (!alive) return;
        c.vx = (x - c.x); c.vy = (y - c.y); c.x = x; c.y = y; c.a = +s[2] || 0; c.len = clamp(+s[3] || 1, 1, 5000); c.boost = !!s[4]; c.fort = !!s[7]; c.safe = !!s[8];
        c.lastSt = this.t; break;
      }
      case 'eat': if (Array.isArray(m.ids)) for (const id of m.ids.slice(0, 120)) { const o = this.orbs.get(id | 0); if (o && c.alive && (o.x - c.x) ** 2 + (o.y - c.y) ** 2 < 260 * 260) this.delOrb(o); } break;
      case 'drop': { // cahaya yang ditinggalkan pemain (berlari atau hancur)
        if (!Array.isArray(m.o)) return; const now = this.t; if (now - h.dropT > 1) { h.dropT = now; h.drops = 0; }
        for (const d of m.o.slice(0, 200)) {
          if (!Array.isArray(d) || h.drops > 400) break; const x = +d[0], y = +d[1]; if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
          if ((x - c.x) ** 2 + (y - c.y) ** 2 > 3000 * 3000) continue;
          this.addOrb(x, y, 'cahaya', d[3] > 1 ? 2 : 1, !!d[4]); h.drops++;
        }
        break;
      }
      case 'dead': { // pemain hancur; beri skor kepada pemain yang ditabrak
        c.alive = false; const k = this.humans.get(m.by | 0);
        if (k && k !== h) this.send(k, { t: 'k', n: c.name, len: Math.round(c.len) });
        break;
      }
      case 'chat': {
        if (this.t - h.lastChat < 1.1) return; const txt = cleanChat(m.x); if (!txt) return; h.lastChat = this.t;
        this.sendAll({ t: 'c', id: c.id, x: txt }); break;
      }
      case 'look': this.setLook(c, m); if (typeof m.n === 'string') { c.name = cleanChat(m.n).slice(0, 26) || c.name; } this.sendAll(this.info(c)); break;
      case 'ally': this.tryAlly(h); break;
    }
  }
  tryAlly(h) {
    const c = h.car; if (!c.alive) return;
    if (this.bots.filter(b => b.ally === c.id && b.alive).length >= 3) return this.send(h, { t: 'al', r: 'max' });
    const b = this.bots.filter(b => b.alive && !b.ally && (b.x - c.x) ** 2 + (b.y - c.y) ** 2 < 750 * 750).sort((a, b) => ((a.x - c.x) ** 2 + (a.y - c.y) ** 2) - ((b.x - c.x) ** 2 + (b.y - c.y) ** 2))[0];
    if (!b) return this.send(h, { t: 'al', r: 'none' });
    const yes = Math.random() < (b.len <= c.len * 1.6 ? .85 : .4);
    if (yes) b.ally = c.id;
    setTimeout(() => this.send(h, { t: 'al', r: yes ? 'ok' : 'no', id: b.id }), 900);
  }
  // ---------- cahaya ----------
  gkey(x, y) { return Math.floor(x / GC) + ',' + Math.floor(y / GC); }
  addOrb(x, y, type, v, rb) {
    if (inSafe(x, y) || !ORB_TYPES.has(type)) return null;
    const o = { id: this.orbId++, x: Math.round(x), y: Math.round(y), type, v: v || 1, rb: !!rb, r: ORB_R(type, v), life: type === 'harta' ? 22 : 1e9 };
    this.orbs.set(o.id, o); const k = this.gkey(o.x, o.y); let s = this.grid.get(k); if (!s) this.grid.set(k, s = new Set()); s.add(o); return o;
  }
  delOrb(o) {
    if (!this.orbs.delete(o.id)) return; const s = this.grid.get(this.gkey(o.x, o.y)); if (s) { s.delete(o); if (!s.size) this.grid.delete(this.gkey(o.x, o.y)); }
    for (const h of this.humans.values()) if (h.known.delete(o.id)) (h.od || (h.od = [])).push(o.id);
  }
  orbsNear(x, y, r, cb) {
    for (let i = Math.floor((x - r) / GC); i <= Math.floor((x + r) / GC); i++) for (let j = Math.floor((y - r) / GC); j <= Math.floor((y + r) / GC); j++) { const s = this.grid.get(i + ',' + j); if (s) for (const o of s) cb(o); }
  }
  // ---------- kafilah komputer ----------
  placeBot(b, keep) {
    const hs = [...this.humans.values()].filter(h => h.car.alive); const F = hs.length ? S.pick(hs).car : { x: 0, y: 0 };
    let x, y, t = 0; do { const a = rnd(0, TAU), d = rnd(1100, 2000); x = F.x + Math.cos(a) * d; y = F.y + Math.sin(a) * d; t++; } while ((hazardAt(x, y) || inSafe(x, y)) && t < 10);
    b.init(x, y, keep ? Math.max(6, b.len) : rnd(6, 30) + Math.random() ** 3 * 90);
  }
  ensureBots() {
    const want = clamp(16 - this.humans.size, 4, 12);
    while (this.bots.length < want) {
      const used = new Set(this.bots.map(b => b.ni)); let ni = 0; while (used.has(ni) && ni < 11) ni++;
      const b = new Car(true); b.ni = ni; b.col = S.COLORS[ni % 12]; b.cfg = S.randomCfg(); b.seed = ni * 97 + 13; b.mount = S.pick([null, null, 'camel', 'horse', 'donkey', 'mule']);
      this.placeBot(b); this.bots.push(b); this.sendAll(this.info(b));
    }
    while (this.bots.length > want) { const b = this.bots.pop(); this.sendAll({ t: 'g', id: b.id }); }
  }
  think(b, dt, all) {
    b.thinkT -= dt; if (b.thinkT > 0) return; b.thinkT = .07 + Math.random() * .06;
    let flee = null, bd = 240 * 240;
    for (const sw of this.swarms) for (let i = 0; i < sw.u.length; i += 3) { const u = sw.u[i], d = (u.x - b.x) ** 2 + (u.y - b.y) ** 2; if (d < bd) { bd = d; flee = u; } }
    for (const d of this.dajjals) if ((d.x - b.x) ** 2 + (d.y - b.y) ** 2 < 520 * 520) flee = d;
    b.boost = false; const lead = b.ally && this.humans.get(b.ally);
    if (flee) { b.target = Math.atan2(b.y - flee.y, b.x - flee.x); b.boost = b.len > 14; }
    else if (lead && lead.car.alive && (b.x - lead.car.x) ** 2 + (b.y - lead.car.y) ** 2 > 340 * 340) {
      const P = lead.car, sd = b.seed % 2 ? 1 : -1, fx = P.x - Math.cos(P.a) * 140 + Math.cos(P.a + Math.PI / 2) * sd * 230, fy = P.y - Math.sin(P.a) * 140 + Math.sin(P.a + Math.PI / 2) * sd * 230;
      b.target = Math.atan2(fy - b.y, fx - b.x); b.boost = (fx - b.x) ** 2 + (fy - b.y) ** 2 > 480 * 480 && b.len > 10;
    } else {
      let best = null, b2 = 460 * 460; this.orbsNear(b.x, b.y, 460, o => { if (o.type === 'harta') return; const d = (o.x - b.x) ** 2 + (o.y - b.y) ** 2; if (d < b2) { b2 = d; best = o; } });
      if (best) b.target = Math.atan2(best.y - b.y, best.x - b.x); else { b.wander += rnd(-.7, .7); b.target = b.wander; }
    }
    const h = hazardAt(b.x + Math.cos(b.a) * 140, b.y + Math.sin(b.a) * 140); if (h && h.fire) b.target = b.a + Math.PI / 2;
    const blocked = (ang, d) => { const lx = b.x + Math.cos(ang) * d, ly = b.y + Math.sin(ang) * d;
      for (const o of all) { if (o === b || !o.alive) continue; if ((o.x - lx) ** 2 + (o.y - ly) ** 2 < (o.headR + b.headR + 10) ** 2 || hitsBody(o, lx, ly, b.headR + 10) >= 0) return true; } return false; };
    if (blocked(b.target, 60) || blocked(b.a, 60) || blocked(b.a, 120)) {
      for (const da of [.9, -.9, 1.7, -1.7, 2.5, -2.5, Math.PI]) { const ang = b.a + da; if (!blocked(ang, 60) && !blocked(ang, 120)) { b.target = ang; b.boost = false; break; } }
    }
  }
  moveBot(b, dt) {
    const d = angDiff(b.target, b.a), tr = (b.boost ? 3 : 4.2) * dt; b.a += clamp(d, -tr, tr);
    const fast = b.boost && b.len > 6, sp = (fast ? 380 : 220) * .9;
    if (fast) { b.len -= 2.2 * dt; b.dropT += dt; if (b.dropT > .3 && b.segs.length) { b.dropT = 0; const t = b.segs[b.segs.length - 1]; this.addOrb(t.x, t.y, 'cahaya', 1); } }
    b.x += Math.cos(b.a) * sp * dt; b.y += Math.sin(b.a) * sp * dt; b.chain(dt, sp);
  }
  killBot(b, byHuman) {
    if (!b.alive) return;
    for (let i = 0; i < b.segs.length; i += 2) { const s = b.segs[i]; this.addOrb(s.x + rnd(-14, 14), s.y + rnd(-14, 14), 'cahaya', 2, true); }
    b.alive = false; b.respawnT = rnd(4, 8); b.ally = 0;
    if (byHuman) this.send(byHuman, { t: 'k', ni: b.ni, len: Math.round(b.len) });
  }
  // ---------- peristiwa ----------
  clusters() { // kelompok pemain yang berdekatan berbagi satu serbuan / satu Dajjal
    const hs = [...this.humans.values()].filter(h => h.car.alive), out = [];
    for (const h of hs) { let c = out.find(c => (c.x - h.car.x) ** 2 + (c.y - h.car.y) ** 2 < 1600 * 1600); if (!c) out.push(c = { x: h.car.x, y: h.car.y, hs: [] }); c.hs.push(h); }
    return out;
  }
  spawnSwarm(gog) {
    const cl = this.clusters(); if (!cl.length) return;
    const per = Math.max(150, Math.round((gog ? 820 : 520) / Math.max(1, cl.length) * (cl.length > 1 ? 1.4 : 1)));
    const count = Math.min(gog ? 820 : 520, per), dur = gog ? 40 : 30;
    for (const c of cl) {
      const seed = (Math.random() * 2 ** 31) | 0, a = rnd(0, TAU);
      this.swarms.push({ u: swarmUnits(seed, c.x, c.y, a, count), dir: a + Math.PI, t: dur, x: c.x, y: c.y });
      const m = JSON.stringify({ t: 'sw', seed, a, n: count, d: dur, x: Math.round(c.x), y: Math.round(c.y), gog: gog ? 1 : 0 });
      for (const h of c.hs) this.send(h, m);
    }
  }
  spawnDajjal() {
    for (const c of this.clusters()) {
      if (this.dajjals.some(d => (d.x - c.x) ** 2 + (d.y - c.y) ** 2 < 2500 * 2500)) continue;
      const a = rnd(0, TAU), d = { id: this.djId++, x: c.x + Math.cos(a) * 1000, y: c.y + Math.sin(a) * 1000, t: 45, r: 44, aura: 650, a: 0, hartaT: 1, fireT: 2.5, charge: 0 };
      this.dajjals.push(d); for (const h of c.hs) this.send(h, { t: 'dj', id: d.id });
    }
  }
  seaMsg() { const s = this.sea; return [s.n, s.day, Math.round(s.t * 10) / 10, s.phase]; }
  setPhase(p) { this.sea.phase = p; this.sea.pt = 0; this.sendAll({ t: 'ph', p, sea: this.seaMsg() }); }
  seasonTick(dt) {
    const s = this.sea; s.pt += dt;
    if (s.phase === 'dajjal') {
      s.t += dt; if (s.t >= DAYLEN(s.day)) { s.t = 0; s.day++; if (s.day > 40) { s.day = 40; this.setPhase('finale'); this.dajjals = []; this.fireballs = []; for (const w of this.swarms) w.t = Math.min(w.t, .01); } }
      if ((this.nextEvent -= dt) <= 0) { if (this.nextType === 'swarm') { this.spawnSwarm(false); this.nextType = 'dajjal'; } else { this.spawnDajjal(); this.nextType = 'swarm'; } this.nextEvent = 60; }
    } else if (s.phase === 'finale') { if (s.pt > STORY_LEN) { this.setPhase('gog'); s.wave = false; } }
    else if (s.phase === 'gog') { if (!s.wave && s.pt > 9) { s.wave = true; this.spawnSwarm(true); } if (s.wave && s.pt > 12 && !this.swarms.length) { this.setPhase('perish'); } }
    else if (s.phase === 'perish') { if (s.pt > 6) { s.n++; s.day = 1; s.t = 0; this.nextType = 'swarm'; this.nextEvent = 30; this.setPhase('dajjal'); } }
  }
  // ---------- langkah simulasi ----------
  tick(dt) {
    this.t += dt; const hs = [...this.humans.values()];
    for (const h of hs) { const c = h.car; if (c.alive) { if (this.t - (c.lastSt || 0) > 5) c.alive = false; else c.chain(dt, Math.min(400, Math.hypot(c.vx || 0, c.vy || 0) / dt || 0)); c.vx = c.vy = 0; } }
    this.ensureBots(); this.seasonTick(dt);
    const humansAlive = hs.filter(h => h.car.alive).map(h => h.car);
    const all = this.bots.filter(b => b.alive).concat(humansAlive);
    // kafilah komputer
    for (const b of this.bots) {
      if (!b.alive) { if ((b.respawnT -= dt) <= 0) this.placeBot(b); continue; }
      if (humansAlive.length && humansAlive.every(c => (c.x - b.x) ** 2 + (c.y - b.y) ** 2 > 3300 * 3300)) { this.placeBot(b, true); continue; }
      this.think(b, dt, all); this.moveBot(b, dt);
      const hz = hazardAt(b.x, b.y); if (hz) { if (hz.fire) b.len -= 3.2 * dt; else b.len += 1.1 * dt; }
      this.orbsNear(b.x, b.y, 40, o => { const R = b.headR + 6; if ((o.x - b.x) ** 2 + (o.y - b.y) ** 2 < (R + o.r) ** 2) { this.delOrb(o);
        if (o.type === 'cahaya') b.len += o.v * .45; else if (o.type === 'kahfi') b.len += .45; else if (o.type === 'harta') b.len -= 3; else if (o.type === 'zamzam') b.len += 8; } });
    }
    // tabrakan kafilah komputer (pemain manusia memutuskan sendiri di perangkatnya)
    const friends = (A, B) => (A.ally && A.ally === B.id) || (B.ally && B.ally === A.id) || (A.ally && A.ally === B.ally);
    for (const A of this.bots) {
      if (!A.alive || A.spawnT > 0 || inSafe(A.x, A.y)) continue;
      for (const B of all) {
        if (A === B || !B.alive || B.spawnT > 0 || friends(A, B)) continue;
        if (!B.bot && (B.fort || B.safe)) continue;
        const byH = !B.bot ? this.humans.get(B.id) : null;
        if ((A.x - B.x) ** 2 + (A.y - B.y) ** 2 < (A.headR + B.headR) ** 2) { if (inSafe(B.x, B.y)) continue; this.killBot(A, byH); if (B.bot) this.killBot(B); break; }
        if (hitsBody(B, A.x, A.y, A.headR * .8) >= 0) { this.killBot(A, byH); break; }
      }
    }
    for (const b of this.bots) if (b.alive && b.len <= 0) this.killBot(b);
    // Ya'juj Ma'juj (salinan server, untuk kafilah komputer dan cahaya akhir gelombang)
    for (let i = this.swarms.length - 1; i >= 0; i--) {
      const w = this.swarms[i]; w.t -= dt; const dx0 = Math.cos(w.dir), dy0 = Math.sin(w.dir), safes = safesNear(w.x, w.y, 2600);
      for (const u of w.u) {
        if (u.dead) continue; u.ph += dt * 3; let vx = dx0 + Math.cos(u.ph + u.sp) * .3, vy = dy0 + Math.sin(u.ph * 1.3 + u.sp) * .3; const n = Math.hypot(vx, vy) || 1;
        u.x += vx / n * u.sp * dt; u.y += vy / n * u.sp * dt;
        for (const s of safes) { const ex = u.x - s.x, ey = u.y - s.y, d = Math.hypot(ex, ey); if (d < s.r + 6) { u.x = s.x + ex / d * (s.r + 6); u.y = s.y + ey / d * (s.r + 6); } }
        for (const b of this.bots) { if (!b.alive || b.spawnT > 0) continue; const hx = u.x - b.x, hy = u.y - b.y;
          if (hx * hx + hy * hy < (b.headR + 5) ** 2) { if (!inSafe(b.x, b.y)) { this.killBot(b); u.dead = true; } break; }
          if (hitsBody(b, u.x, u.y, 5) >= 0) { b.len -= 1; u.dead = true; break; } }
      }
      if (w.t <= 0) { // musnah menjadi cahaya
        let n = 0; const near = (x, y) => humansAlive.some(c => (c.x - x) ** 2 + (c.y - y) ** 2 < 1900 * 1900);
        w.u.forEach((u, j) => { if (!u.dead && j % 2 === 0 && n < 260 && near(u.x, u.y)) { this.addOrb(u.x + rnd(-8, 8), u.y + rnd(-8, 8), 'cahaya', 1); n++; } });
        this.swarms.splice(i, 1);
        for (const h of hs) if ((h.car.x - w.x) ** 2 + (h.car.y - w.y) ** 2 < 4000 * 4000) this.send(h, { t: 'swe', gog: this.sea.phase === 'gog' ? 1 : 0 });
      }
    }
    // Dajjal
    for (let i = this.dajjals.length - 1; i >= 0; i--) {
      const d = this.dajjals[i]; d.t -= dt;
      let T = null, bd = 3000 * 3000; for (const c of humansAlive) { const e = (c.x - d.x) ** 2 + (c.y - d.y) ** 2; if (e < bd) { bd = e; T = c; } }
      if (!T || d.t <= 0) { this.dajjals.splice(i, 1); for (const o of [...this.orbs.values()]) if (o.type === 'harta' && (o.x - d.x) ** 2 + (o.y - d.y) ** 2 < 2500 * 2500) this.delOrb(o); this.sendAll({ t: 'dje', id: d.id }); continue; }
      const dx = T.x - d.x, dy = T.y - d.y, dist = Math.hypot(dx, dy) || 1, sp = dist > 1400 ? 420 : 150;
      d.a = Math.atan2(dy, dx); d.x += dx / dist * sp * dt; d.y += dy / dist * sp * dt;
      for (const s of safesNear(d.x, d.y, 400)) { const ex = d.x - s.x, ey = d.y - s.y, dd = Math.hypot(ex, ey) || 1; if (dd < s.r + d.r) { d.x = s.x + ex / dd * (s.r + d.r); d.y = s.y + ey / dd * (s.r + d.r); } }
      if (dist < d.aura + 300 && (d.hartaT -= dt) <= 0) { d.hartaT = 1.1; const a = rnd(0, TAU), r = rnd(220, 560); this.addOrb(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r, 'harta'); }
      if (Math.random() < dt * 1.2) { const a = rnd(0, TAU), r = rnd(300, 900); this.addOrb(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r, 'kahfi'); }
      for (const b of this.bots) if (b.alive && (b.x - d.x) ** 2 + (b.y - d.y) ** 2 < (d.r + b.headR) ** 2) b.len -= 5 * dt;
      if (dist < d.aura + 260 && !inSafe(T.x, T.y) && !T.fort) { if (d.charge <= 0 && (d.fireT -= dt) <= 0) d.charge = .5; }
      if (d.charge > 0 && (d.charge -= dt) <= 0) {
        const D = d.r * 4.4, ra = d.a + Math.PI / 2, sx = d.x + Math.cos(ra) * D * .17 + Math.cos(d.a) * D * .08, sy = d.y + Math.sin(ra) * D * .06 - D * .64;
        const lead = .45 * (T.boost ? 380 : 220), tx = T.x + Math.cos(T.a) * lead, ty = T.y + Math.sin(T.a) * lead, an = Math.atan2(ty - sy, tx - sx) + rnd(-.08, .08), v = 400;
        const f = { x: sx, y: sy, vx: Math.cos(an) * v, vy: Math.sin(an) * v, life: 3, r: 12 }; this.fireballs.push(f);
        this.sendAll({ t: 'fb', f: [Math.round(sx), Math.round(sy), Math.round(f.vx), Math.round(f.vy)] }, { x: d.x, y: d.y, r: 3000, strict: true });
        d.fireT = rnd(1.2, 1.9);
      }
    }
    for (const f of this.fireballs) {
      f.x += f.vx * dt; f.y += f.vy * dt; f.life -= dt; if (inSafe(f.x, f.y)) { f.life = 0; continue; }
      for (const b of this.bots) { if (!b.alive || b.spawnT > 0) continue; const head = (f.x - b.x) ** 2 + (f.y - b.y) ** 2 < (b.headR + f.r) ** 2;
        if (head || hitsBody(b, f.x, f.y, f.r) >= 0) { f.life = 0; b.len -= head ? 5 : 3; break; } }
    }
    this.fireballs = this.fireballs.filter(f => f.life > 0);
    // kepadatan cahaya di sekitar pemain, air zamzam di sekitar Makkah
    for (const c of humansAlive) {
      let near = 0; this.orbsNear(c.x, c.y, 1500, o => { if (Math.abs(o.x - c.x) < 1500 && Math.abs(o.y - c.y) < 1500) near++; });
      for (let t = 0; near < 320 && t < 20; t++) { const a = rnd(0, TAU), d = rnd(450, 1500), x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d; if (this.addOrb(x, y, rndOrbType())) near++; }
    }
    if ((this.zamT -= dt) <= 0) {
      this.zamT = 1; const m = SAFES[0];
      if (humansAlive.some(c => (c.x - m.x) ** 2 + (c.y - m.y) ** 2 < 1900 * 1900)) { let n = 0; this.orbsNear(m.x, m.y, 900, o => { if (o.type === 'zamzam') n++; }); if (n < 6) { const a = rnd(0, TAU), d = m.r + rnd(70, 420); this.addOrb(m.x + Math.cos(a) * d, m.y + Math.sin(a) * d, 'zamzam'); } }
    }
    for (const o of [...this.orbs.values()]) if (o.life < 1e8 && (o.life -= dt) <= 0) this.delOrb(o);
    if ((this.pruneT -= dt) <= 0) { // buang cahaya yang jauh dari semua pemain
      this.pruneT = 5; const cs = humansAlive.length ? humansAlive : hs.map(h => h.car);
      for (const o of [...this.orbs.values()]) if (!cs.some(c => Math.abs(o.x - c.x) < 3200 && Math.abs(o.y - c.y) < 3200)) this.delOrb(o);
    }
    // kirim keadaan
    if ((this.snapT -= dt) <= 0) { this.snapT = .1; this.snapshot(hs); }
    if ((this.orbT -= dt) <= 0) { this.orbT = .25; for (const h of hs) this.syncOrbs(h); }
  }
  snapshot(hs) {
    const e = [];
    for (const c of this.bots) if (c.alive) e.push([c.id, Math.round(c.x), Math.round(c.y), +c.a.toFixed(2), +c.len.toFixed(1), c.boost ? 1 : 0, 0, c.ally | 0]);
    for (const h of hs) { const c = h.car; if (c.alive) e.push([c.id, Math.round(c.x), Math.round(c.y), +c.a.toFixed(2), +c.len.toFixed(1), c.boost ? 1 : 0, c.life, (c.fort ? 1 : 0) | (c.safe ? 2 : 0)]); }
    const dj = this.dajjals.map(d => [d.id, Math.round(d.x), Math.round(d.y), +d.a.toFixed(2), Math.round(d.t), d.charge > 0 ? 1 : 0]);
    const m = JSON.stringify({ t: 's', e, dj, sea: this.seaMsg(), n: this.humans.size });
    for (const h of hs) this.send(h, m);
  }
  syncOrbs(h) {
    const c = h.car, add = []; const cx = c.x, cy = c.y;
    for (const id of h.known) { const o = this.orbs.get(id); if (!o || Math.abs(o.x - cx) > 2500 || Math.abs(o.y - cy) > 2500) h.known.delete(id); }
    this.orbsNear(cx, cy, 2200, o => { if (add.length < 600 && !h.known.has(o.id) && Math.abs(o.x - cx) < 2200 && Math.abs(o.y - cy) < 2200) { h.known.add(o.id); add.push([o.id, o.x, o.y, o.type, o.v, o.rb ? 1 : 0]); } });
    if (add.length) this.send(h, { t: 'oa', o: add });
    if (h.od && h.od.length) { this.send(h, { t: 'od', ids: h.od }); h.od = []; }
  }
}
module.exports = { Room, MAX_HUMANS };
