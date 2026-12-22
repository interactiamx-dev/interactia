// Permite usar Interactia sin internet: guarda una copia de la aplicación en el equipo.
const VERSION = 'interactia-v0.9.48';
const BASE = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/db.js', 'js/config.js', 'js/calc.js', 'js/util.js', 'js/servicios.js', 'js/ticket.js', 'js/acceso.js', 'js/respaldo.js', 'js/perfil.js', 'js/imagen.js', 'js/drive.js', 'js/drive_api.js', 'js/cobro.js', 'js/transferencia.js', 'js/qr.js', 'js/recordatorios.js', 'js/variantes.js',
  'js/views/venta.js', 'js/views/catalogo.js', 'js/views/inventario.js', 'js/views/clientes.js', 'js/views/reportes.js', 'js/views/ajustes.js',
  'config/app.json', 'config/ui.json', 'config/flujos.json', 'config/ejemplos.json', 'config/perfiles/mxoptica.json', 'config/perfiles/optica.json', 'config/perfiles/salon.json', 'config/perfiles/cafeteria.json', 'config/perfiles/taqueria.json', 'config/perfiles/restaurante.json',
  'icons/logo.png', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  // Descarga todo fresco (sin usar copias viejas del navegador) y se activa de inmediato.
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(BASE.map((u) => fetch(new Request(u, { cache: 'reload' })).then((r) => { if (!r.ok) throw new Error(u); return c.put(u, r); })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// La app abre al instante desde la copia guardada (así no depende de la señal).
// Las nuevas versiones se descargan en segundo plano y la app avisa "Hay una versión nueva".
// Cuando la app pide algo "fresco" (cache: no-cache, p. ej. el catálogo inicial) se trae de internet.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const fresco = req.cache === 'no-cache' || req.cache === 'reload';
    const guardada = await cache.match(req, { ignoreSearch: true });
    const red = () => fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; });
    if (guardada && !fresco) { red().catch(() => {}); return guardada; }
    try { return await red(); }
    catch { return guardada || (req.mode === 'navigate' ? await cache.match('index.html') : Response.error()); }
  })());
});
