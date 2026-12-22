// Notificaciones de pagos de anticipo: permiso, contenido, una vez al día, app cerrada y botón de WhatsApp.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict';

const srv = await servir(8096), base = 'http://localhost:8096/';
const dif = 12 - new Date().getUTCHours(); // zona horaria donde ahora es mediodía
const browser = await chromium.launch({ channel: 'chromium', env: { ...process.env, TZ: `Etc/GMT${dif > 0 ? '-' : '+'}${Math.abs(dif)}` } });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const page = await ctx.newPage(); page.setDefaultTimeout(8000);
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
const paso = (t) => console.log('✓', t);
const avisos = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ t: n.title, b: n.body, a: n.actions.map((x) => x.title), wa: n.data?.wa, i: n.icon })));
const hasta = async (n) => { for (let k = 0; k < 40; k++) { const l = await avisos(); if (l.length === n) return l; await page.waitForTimeout(150); } return avisos(); };
const cerrarAvisos = () => page.evaluate(async () => { for (const n of await (await navigator.serviceWorker.ready).getNotifications()) n.close(); });
try {
  await page.goto(base + '?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  assert.equal(await page.evaluate(() => new Date().getHours()), 12);
  await page.evaluate(async () => {
    const d = await import('/js/db.js'); await navigator.serviceWorker.ready;
    const hoy = self.AvisoPagos.hoy();
    await d.guardar('clientes', { id: 'c1', nombre: 'Ale Prueba', telefono: '2290000000' });
    const v = (id, x) => d.guardar('ventas', { id, folio: 7, fecha: new Date().toISOString(), estado: 'pendiente', lineas: [], pagos: [], total: 250000, saldo: 185000, clienteId: 'c1', clienteNombre: 'Ale Prueba', ...x });
    await v('v1', { programados: [{ fecha: hoy, monto: 60000 }] });
    await v('v2', { programados: [{ fecha: '2099-01-01', monto: 60000 }] });
    await v('v3', { estado: 'completada', saldo: 0, programados: [{ fecha: hoy, monto: 60000 }] });
  });
  const franja = page.locator('.aviso-top:has-text("anticipo por cobrar")');
  await page.reload(); await franja.waitFor();
  assert.equal((await avisos().catch(() => [])).length, 0);
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/avisos1.png' });
  await ctx.grantPermissions(['notifications']);
  await franja.locator('button:has-text("Activar notificaciones")').click();
  const [n, ...mas] = await hasta(1);
  assert.equal(mas.length, 0); assert.equal(n.t, 'Ale Prueba'); assert.match(n.b, /Paga hoy: \$600\.00\nSaldo: \$1,850\.00/);
  assert.deepEqual(n.a, ['Enviar WhatsApp']); assert.match(n.wa, /^https:\/\/wa\.me\/522290000000\?text=/); assert.match(n.i, /whatsapp\.png$/);
  await franja.waitFor({ state: 'hidden' });
  paso('la notificación trae cliente, cantidad a pagar, saldo y WhatsApp; la franja de arriba ya no sale');

  await cerrarAvisos(); await page.reload(); await page.waitForTimeout(4600);
  assert.equal((await avisos()).length, 0); assert.equal(await franja.isVisible(), false);
  paso('no se repite el mismo día');

  // Como si Android despertara a la app cerrada
  await page.evaluate(async () => { await (await import('/js/db.js')).borrar('ajustes', 'avisos_enviados'); });
  const sw = ctx.serviceWorkers()[0];
  await sw.evaluate(() => new Promise((ok, mal) => { const e = new ExtendableEvent('periodicsync'); e.tag = 'pagos-anticipo'; e.waitUntil = (p) => p.then(ok, mal); self.dispatchEvent(e); }));
  assert.equal((await hasta(1))[0].t, 'Ale Prueba');
  paso('el trabajador en segundo plano muestra la notificación sin ayuda de la pantalla');

  const tocar = (accion) => sw.evaluate(async (a) => {
    self.abierto = null; self.clients.openWindow = async (u) => { self.abierto = u; };
    const [x] = await self.registration.getNotifications(); let t;
    const e = new NotificationEvent('notificationclick', { notification: x, action: a }); e.waitUntil = (p) => { t = p; }; self.dispatchEvent(e);
    await Promise.resolve(t).catch(() => {}); return self.abierto;
  }, accion);
  assert.match(await tocar('wa'), /^https:\/\/wa\.me\/522290000000/);
  paso('el botón abre WhatsApp con el mensaje para el cliente');
  await page.goto(base + '?pagos=1'); await page.waitForSelector('.modal:has-text("Pagos por cobrar hoy"):has-text("Ale Prueba")');
  paso('tocar la notificación abre la lista de pagos por cobrar');

  await page.goto(base + '#ajustes/avisos'); await page.reload(); await page.waitForSelector('text=Activadas en este aparato');
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/avisos2.png' });
  await page.click('.btn:has-text("Enviar una de prueba")'); assert.equal((await hasta(1))[0].t, 'Cliente de prueba');
  await page.click('.btn:text-is("Desactivar")'); await page.waitForSelector('text=Desactivadas en este aparato');
  paso('Configuración → Notificaciones: prueba y desactivar');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (avisos)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message, errores); process.exitCode = 1; } finally { await browser.close(); srv.close(); }
