// Las versiones nuevas se ponen solas sin interrumpir, y el aviso de respaldo solo lo ve el dueño.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict';
const srv = await servir(8093), base = 'http://localhost:8093/', browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 } }); page.setDefaultTimeout(8000);
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
const paso = (t) => console.log('✓', t);
const nueva = () => page.evaluate(() => { window.marca = 1; navigator.serviceWorker.dispatchEvent(new Event('controllerchange')); });
const sigue = () => page.evaluate(() => window.marca === 1);
const entrar = async (pin) => { for (const n of pin) await page.click(`.pin-teclado button[aria-label="${n}"]`); await page.waitForSelector('.pin', { state: 'detached' }); };
try {
  await page.clock.install();
  await page.goto(base + '?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  await page.evaluate(async () => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js'); await navigator.serviceWorker.ready;
    await d.guardar('ventas', { id: 'v', folio: 1, fecha: new Date().toISOString(), estado: 'completada', lineas: [], pagos: [], total: 100, subtotal: 100 });
    const l = []; for (const [nombre, rol, pin] of [['Gus', 'dueno', '1111'], ['Ana', 'vendedor', '2222'], ['Adi', 'administrador', '3333']]) l.push({ ...(await a.crearEmpleado(l, { nombre, rol, pin })), sucursal: 'todas' });
    await a.guardarPersonal(l);
  });
  for (const [quien, pin, ve] of [['vendedor', '2222', false], ['administrador', '3333', false], ['dueño', '1111', true]]) {
    await page.reload(); await page.waitForSelector('.pin'); await entrar(pin); await page.waitForSelector('.cat-fila, .vacio, .cabecera-mostrador, h1');
    await page.clock.runFor(2000);
    assert.equal(await page.getByText('Aún no has hecho un respaldo').isVisible(), ve, quien);
  }
  paso('el aviso de respaldo solo lo ve el dueño');

  await nueva(); await page.clock.runFor(10000); assert.equal(await sigue(), true);
  assert.equal(await page.locator('text=Hay una versión nueva').count(), 0);
  paso('mientras se usa la app no se reinicia ni muestra aviso');
  await page.evaluate(() => { const m = document.createElement('div'); m.className = 'modal-fondo'; document.body.append(m); });
  await page.clock.fastForward(5 * 60000); await page.clock.runFor(6000); assert.equal(await sigue(), true);
  paso('con una ventana abierta (un cobro) tampoco, aunque pase el rato');
  const carga = page.waitForEvent('load'); await page.evaluate(() => document.querySelectorAll('.modal-fondo').forEach((m) => m.remove())); await page.clock.runFor(6000); await carga;
  paso('cerrada la ventana y sin tocar nada, se actualiza sola');
  await page.waitForSelector('.pin'); const otra = page.waitForEvent('load'); await nueva(); await otra;
  paso('en la pantalla del PIN se actualiza al momento');
  // Recién publicada una versión puede llegar un archivo de la anterior: el celular no se cambia a medias, y al estar completa sí
  const { createServer } = await import('node:http'), { readFile } = await import('node:fs/promises'); let modo = 'v1', colgado = false; const pedidos = [];
  const mezcla = createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x'), f = u.pathname === '/' ? '/index.html' : u.pathname, t = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png' }[f.split('.').pop()] || 'application/octet-stream';
    if (f === '/sw.js' && colgado) return; // internet que no contesta
    let b; try { b = await readFile(new URL('..' + f, import.meta.url)); } catch { return r.writeHead(404).end(); }
    if (f === '/sw.js' && modo !== 'v1') b = String(b).replace(/interactia-v[\d.]+/, 'interactia-vNUEVA');
    if (f === '/js/ticket.js' && (modo === 'mal' || (modo === 'cdn' && !u.search))) { b = '// de otra versión'; pedidos.push(u.search); }
    r.writeHead(200, { 'Content-Type': t, 'Cache-Control': 'no-cache' }).end(b);
  }); await new Promise((ok) => mezcla.listen(8094, ok));
  const ctx = await browser.newContext(), q = await ctx.newPage(); await q.goto('http://localhost:8094/?perfil=mxoptica'); await q.evaluate(() => navigator.serviceWorker.ready); const llaves = () => q.evaluate(() => caches.keys());
  const intenta = () => q.evaluate(async () => { const g = await navigator.serviceWorker.getRegistration(); await g.update().catch(() => {}); const w = g.installing; if (w) await new Promise((ok) => { const v = () => (w.state === 'installed' || w.state === 'activated' || w.state === 'redundant') && ok(); w.addEventListener('statechange', v); v(); }); await new Promise((ok) => setTimeout(ok, 400)); });
  const [v1] = await llaves(); modo = 'mal'; await intenta(); assert.deepEqual(await llaves(), [v1]); assert.ok(pedidos.some((x) => x.startsWith('?h=')));
  await q.reload(); assert.ok(await q.evaluate(async () => (await (await fetch('js/ticket.js')).text()).includes('ticketNodo')));
  modo = 'cdn'; await intenta(); for (let i = 0; i < 40 && (await llaves().catch(() => [])).join() !== 'interactia-vNUEVA'; i++) await new Promise((ok) => setTimeout(ok, 150)); assert.deepEqual(await llaves(), ['interactia-vNUEVA']); assert.ok(await q.evaluate(async () => (await (await fetch('js/ticket.js')).text()).includes('ticketNodo')));
  paso('una actualización a medias no se instala; al estar completa, sí');

  // Al abrir una sola vez ya queda en la versión nueva
  const abierta = async (nombre) => { modo = nombre; let cargas = 0; const cuenta = () => cargas++; q.on('load', cuenta); await q.reload(); for (let i = 0; i < 60 && cargas < 2; i++) await q.waitForTimeout(150); await q.waitForSelector('.btn-cab.usuario'); q.off('load', cuenta); return cargas; };
  modo = 'v1'; await q.reload(); await q.waitForSelector('.btn-cab.usuario'); await intenta(); await q.reload(); await q.waitForSelector('.btn-cab.usuario'); const antes = await llaves();
  assert.equal(await abierta('cdn'), 2); assert.deepEqual(await llaves(), ['interactia-vNUEVA']); assert.notDeepEqual(antes, await llaves());
  paso('abriendo una sola vez se pone la versión nueva');
  colgado = true; const t = Date.now(); await q.reload(); await q.waitForSelector('.btn-cab.usuario'); assert.ok(Date.now() - t < 7000); colgado = false; mezcla.closeAllConnections(); await q.waitForTimeout(500);
  paso('si internet no contesta, la app abre de todos modos en pocos segundos');

  // Con la app cerrada, un aviso que llega deja lista la versión nueva
  modo = 'v1'; await intenta();
  const c1 = await ctx.newCDPSession(q); let reg; c1.on('ServiceWorker.workerRegistrationUpdated', (e) => { reg = e.registrations[0]?.registrationId || reg; }); await c1.send('ServiceWorker.enable'); for (let i = 0; i < 40 && !reg; i++) await q.waitForTimeout(100);
  const vacia = await ctx.newPage(), c2 = await ctx.newCDPSession(vacia); await c2.send('ServiceWorker.enable'); await q.goto('about:blank');
  modo = 'cdn'; pedidos.length = 0; await new Promise((ok) => setTimeout(ok, 500)); assert.equal(pedidos.length, 0);
  await c2.send('ServiceWorker.deliverPushMessage', { origin: 'http://localhost:8094', registrationId: reg, data: JSON.stringify({ tipo: 'otro' }) });
  for (let i = 0; i < 60 && !pedidos.length; i++) await new Promise((ok) => setTimeout(ok, 150));
  assert.ok(pedidos.length > 0);
  paso('con la app cerrada, al llegar un aviso se descarga la versión nueva');
  mezcla.closeAllConnections(); mezcla.close(); await ctx.close();
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (actualiza)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message, errores); process.exitCode = 1; }
finally { await browser.close(); srv.close(); }
