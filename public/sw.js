// Service worker Kafilah: halaman dan config.json selalu diambil dari jaringan dulu (agar selalu versi terbaru),
// gambar dan font dari cache. WebSocket (/ws) tidak disentuh.
const CACHE='kafilah-web-v2';
const ASSETS=[
"./en.html",
"./fonts/amiri-arabic-700-normal.woff2",
"./fonts/amiri-latin-700-normal.woff2",
"./fonts/rubik-latin-400-normal.woff2",
"./fonts/rubik-latin-600-normal.woff2",
"./fonts/rubik-latin-700-normal.woff2",
"./fonts/rubik-latin-800-normal.woff2",
"./icons/apple-touch-icon.png",
"./icons/icon-192.png",
"./icons/icon-512.png",
"./icons/icon-maskable-512.png",
"./index.html",
"./kebijakan.html",
"./manifest.webmanifest",
"./sprites/dajjal.png",
"./sprites/decor.png",
"./sprites/goblin.png",
"./sprites/kaaba.png",
"./sprites/leader.png",
"./sprites/leader/base.png",
"./sprites/leader/beard.png",
"./sprites/leader/head_ghutrah.png",
"./sprites/leader/head_peci.png",
"./sprites/leader/head_sorban.png",
"./sprites/leader/igal.png",
"./sprites/leader/item_lantern.png",
"./sprites/leader/item_staff.png",
"./sprites/leader/item_torch.png",
"./sprites/leader/robe.png",
"./sprites/leader/skin.png",
"./sprites/makkah_back.png",
"./sprites/makkah_front.png",
"./sprites/man.png",
"./sprites/mount_camel.png",
"./sprites/mount_camelb.png",
"./sprites/mount_camelg.png",
"./sprites/mount_camelw.png",
"./sprites/mount_donkey.png",
"./sprites/mount_donkeyw.png",
"./sprites/mount_horse.png",
"./sprites/mount_horseb.png",
"./sprites/mount_horseg.png",
"./sprites/mount_mule.png",
"./sprites/nabawi.png",
"./sprites/sand.jpg",
"./sprites/thur.png",
"./sprites/umbrella.png",
"./sprites/woman.png"
];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(['./',...ASSETS])).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/ws'))return;
  const fresh=e.request.mode==='navigate'||/\.(html|json)$/.test(u.pathname)||u.pathname.endsWith('/');
  if(fresh)e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(CACHE).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})));
  else e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)))});
