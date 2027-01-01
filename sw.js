// Permite usar Interactia sin internet: guarda una copia de la aplicación en el equipo.
const VERSION = 'interactia-v0.9.85';
const BASE = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/db.js', 'js/config.js', 'js/calc.js', 'js/util.js', 'js/servicios.js', 'js/ticket.js', 'js/venta_completa.js', 'js/acceso.js', 'js/respaldo.js', 'js/perfil.js', 'js/imagen.js', 'js/drive.js', 'js/sinc.js', 'js/existencias.js', 'js/turnos.js', 'js/comisiones.js', 'js/atras.js', 'js/views/caja.js', 'js/views/ingresos.js', 'js/drive_api.js', 'js/cobro.js', 'js/transferencia.js', 'js/qr.js', 'js/recordatorios.js', 'js/aviso_pagos.js', 'js/servidor.js', 'js/variantes.js',
  'js/views/venta.js', 'js/views/catalogo.js', 'js/views/inventario.js', 'js/views/clientes.js', 'js/views/reportes.js', 'js/views/ajustes.js',
  'config/app.json', 'config/ui.json', 'config/flujos.json', 'config/privacidad.json', 'config/ejemplos.json', 'config/perfiles/mxoptica.json', 'config/perfiles/optica.json', 'config/perfiles/salon.json', 'config/perfiles/cafeteria.json', 'config/perfiles/taqueria.json', 'config/perfiles/restaurante.json',
  'icons/logo.png', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/whatsapp.png', 'icons/campana.png',
];

// Huella de cada archivo (la pone tools/huellas.mjs): recién publicada una versión, internet puede entregar por un momento archivos de la anterior.
const HUELLAS = {"./":"fb344967d218","index.html":"fb344967d218","manifest.webmanifest":"e007cc24674e","css/app.css":"aee9f56c78db","js/app.js":"b7dcf0866ace","js/db.js":"a2dfedc6f4b3","js/config.js":"a8adf80d9fa4","js/calc.js":"ffb4b3e7441c","js/util.js":"0952b58a06ff","js/servicios.js":"007fa79ff502","js/ticket.js":"eb8895c33ffb","js/venta_completa.js":"7fee4ade10ef","js/acceso.js":"a582fc29fe47","js/respaldo.js":"f0adf2e41a31","js/perfil.js":"fd168a8032e0","js/imagen.js":"ff1ba1237e56","js/drive.js":"4a17c7090652","js/sinc.js":"a2b41d170f20","js/existencias.js":"d42d17b07357","js/turnos.js":"06cf9454cc91","js/comisiones.js":"a6d256b15be5","js/atras.js":"9e3d3ee06781","js/views/caja.js":"d713eca59570","js/views/ingresos.js":"def2f9e93617","js/drive_api.js":"19e6cb8b1013","js/cobro.js":"39ae7e8cff19","js/transferencia.js":"08fb8fddc2a6","js/qr.js":"ea91d7118a53","js/recordatorios.js":"7901569b972c","js/aviso_pagos.js":"50785394cd10","js/servidor.js":"1e8510d5c21f","js/variantes.js":"392bd39563f4","js/views/venta.js":"99f2d63e29b2","js/views/catalogo.js":"4382f7fbc740","js/views/inventario.js":"6a636a2b559c","js/views/clientes.js":"1248f5d80e94","js/views/reportes.js":"7389b033d26d","js/views/ajustes.js":"16e71cf6603a","config/app.json":"768007b45a76","config/ui.json":"007a810cdf72","config/flujos.json":"a50427464330","config/privacidad.json":"fe0685aa9217","config/ejemplos.json":"677d835eaee3","config/perfiles/mxoptica.json":"8e470ec3c979","config/perfiles/optica.json":"b6a560283d31","config/perfiles/salon.json":"de651cf9691a","config/perfiles/cafeteria.json":"3bdcefa1331f","config/perfiles/taqueria.json":"3888135f730b","config/perfiles/restaurante.json":"356ccf2e5915","icons/logo.png":"a0b53c3c95b8","icons/icon.svg":"fc041852aa17","icons/icon-192.png":"3248f2f032e0","icons/icon-512.png":"23e140665016","icons/whatsapp.png":"7b6e82b8cc15","icons/campana.png":"f041566e68e8"};
async function bajar(u) {
  const pide = async (url) => {
    const r = await fetch(new Request(url, { cache: 'reload' })); if (!r.ok) throw new Error(u);
    const b = await r.arrayBuffer(), hu = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 12);
    return { ok: hu === HUELLAS[u], r: new Response(b, { headers: r.headers }) };
  };
  let x = await pide(u); if (!x.ok) x = await pide(u + '?h=' + HUELLAS[u]);
  if (!x.ok) throw new Error('De otra versión: ' + u);
  return x.r;
}
self.addEventListener('install', (e) => {
  // Baja y revisa todo antes de guardar nada: si falta algo o viene mezclado, sigue la versión que ya estaba y se intenta en la próxima apertura.
  e.waitUntil((async () => {
    const todo = await Promise.all(BASE.map(async (u) => [u, await bajar(u)])), c = await caches.open(VERSION);
    await Promise.all(todo.map(([u, r]) => c.put(u, r))); await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// La app abre al instante desde la copia guardada (así no depende de la señal).
// Las nuevas versiones se descargan en segundo plano y la app las pone sola cuando no estorba.
// Cuando la app pide algo "fresco" (cache: no-cache, p. ej. el catálogo inicial) se trae de internet.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  // Cuando el servidor vive en la misma dirección que la app, sus respuestas y los tickets de clientes nunca se guardan
  if (req.cache === 'no-store' || req.headers.has('Authorization') || u.pathname.startsWith('/t/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const fresco = req.cache === 'no-cache' || req.cache === 'reload';
    const guardada = await cache.match(req, { ignoreSearch: true });
    const red = () => fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; });
    if (guardada && !fresco) return guardada; // no se refresca suelta: mezclaría archivos de dos versiones
    try { return await red(); }
    catch { return guardada || (req.mode === 'navigate' ? await cache.match('index.html') : Response.error()); }
  })());
});

// Pagos de anticipo: Android despierta a la app cada cierto tiempo (él decide cuándo) aunque esté cerrada.
importScripts('js/aviso_pagos.js');
self.addEventListener('periodicsync', (e) => {
  if (e.tag !== 'pagos-anticipo') return;
  e.waitUntil(Promise.all([ponerseAlDia(), new Date().getHours() >= 8 ? self.AvisoPagos.avisar(self.registration) : null]));
});
// Aprovecha que el celular despertó a la app (aviso o revisión periódica) para dejar lista la versión nueva
const ponerseAlDia = () => self.registration.update().catch(() => {});
// Avisos que manda el servidor, aunque la app esté cerrada
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* vacío */ }
  e.waitUntil(ponerseAlDia());
  e.waitUntil((async () => {
    if (d.tipo === 'recibo' || d.tipo === 'recibo-enviado') {
      const aviso = self.AvisoPagos[d.tipo === 'recibo' ? 'mostrarRecibo' : 'reciboEnviado'](self.registration, d);
      for (const v of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) v.postMessage('recibo-nuevo');
      await aviso;
    } else if (d.tipo === 'venta' || d.tipo === 'ventas') {
      await self.AvisoPagos.mostrarVenta(self.registration, d);
      for (const v of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) v.postMessage('venta-nueva');
    } else if (d.tipo === 'prueba') await self.registration.showNotification('Aviso de prueba', { body: `Llegó a este celular a las ${new Date().toLocaleTimeString('es-MX', { timeStyle: 'short' })}`, icon: 'icons/campana.png', badge: 'icons/campana.png', tag: 'prueba', renotify: true, vibrate: [200, 80, 200] });
    else if (d.tipo === 'pagos') await self.AvisoPagos.avisar(self.registration, true);
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const wa = e.notification.data?.wa;
  e.waitUntil((async () => {
    if (e.action === 'wa' && wa) {
      // Al abrir WhatsApp queda como enviado: se quita de la lista y al otro (dueño o administrador)
      const enlace = e.notification.data.enlace, marca = enlace && fetch(enlace + '/enviado', { method: 'POST', mode: 'no-cors', keepalive: true }).catch(() => {});
      await self.clients.openWindow(wa); await marca;
      for (const v of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) v.postMessage('recibo-nuevo');
      return;
    }
    const v = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0];
    const que = e.notification.data?.recibos ? 'recibos' : e.notification.data?.ventas ? 'ventas' : 'pagos';
    if (v) { v.postMessage('ver-' + que); return v.focus(); }
    return self.clients.openWindow('./?' + que + '=1');
  })());
});
