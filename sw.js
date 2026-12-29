// Permite usar Interactia sin internet: guarda una copia de la aplicación en el equipo.
const VERSION = 'interactia-v0.9.78';
const BASE = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/db.js', 'js/config.js', 'js/calc.js', 'js/util.js', 'js/servicios.js', 'js/ticket.js', 'js/venta_completa.js', 'js/acceso.js', 'js/respaldo.js', 'js/perfil.js', 'js/imagen.js', 'js/drive.js', 'js/sinc.js', 'js/existencias.js', 'js/turnos.js', 'js/comisiones.js', 'js/atras.js', 'js/views/caja.js', 'js/views/ingresos.js', 'js/drive_api.js', 'js/cobro.js', 'js/transferencia.js', 'js/qr.js', 'js/recordatorios.js', 'js/aviso_pagos.js', 'js/servidor.js', 'js/variantes.js',
  'js/views/venta.js', 'js/views/catalogo.js', 'js/views/inventario.js', 'js/views/clientes.js', 'js/views/reportes.js', 'js/views/ajustes.js',
  'config/app.json', 'config/ui.json', 'config/flujos.json', 'config/privacidad.json', 'config/ejemplos.json', 'config/perfiles/mxoptica.json', 'config/perfiles/optica.json', 'config/perfiles/salon.json', 'config/perfiles/cafeteria.json', 'config/perfiles/taqueria.json', 'config/perfiles/restaurante.json',
  'icons/logo.png', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/whatsapp.png', 'icons/campana.png',
];

self.addEventListener('install', (e) => {
  // Descarga todo fresco (sin usar copias viejas del navegador) y se activa de inmediato.
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(BASE.map((u) => fetch(new Request(u, { cache: 'reload' })).then((r) => { if (!r.ok) throw new Error(u); return c.put(u, r.redirected ? new Response(r.body, { headers: r.headers }) : r); })))).then(() => self.skipWaiting()));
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
    if (guardada && !fresco) { red().catch(() => {}); return guardada; }
    try { return await red(); }
    catch { return guardada || (req.mode === 'navigate' ? await cache.match('index.html') : Response.error()); }
  })());
});

// Pagos de anticipo: Android despierta a la app cada cierto tiempo (él decide cuándo) aunque esté cerrada.
importScripts('js/aviso_pagos.js');
self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'pagos-anticipo' && new Date().getHours() >= 8) e.waitUntil(self.AvisoPagos.avisar(self.registration));
});
// Avisos que manda el servidor, aunque la app esté cerrada
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* vacío */ }
  e.waitUntil((async () => {
    if (d.tipo === 'recibo' || d.tipo === 'recibo-enviado') {
      await self.AvisoPagos[d.tipo === 'recibo' ? 'mostrarRecibo' : 'reciboEnviado'](self.registration, d);
      for (const v of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) v.postMessage('recibo-nuevo');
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
