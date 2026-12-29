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
  // Quién ve qué: vendedor solo su sucursal, sin WhatsApp ni utilidad; administrador y dueño, todo
  await page.evaluate(async () => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js'), hoy = self.AvisoPagos.hoy();
    const suc = [{ id: 's1', nombre: 'Plaza Bravo' }, { id: 's2', nombre: 'Plaza Maryn' }]; await d.guardarAjuste('sucursales', suc);
    for (const v of await d.todos('ventas')) await d.borrar('ventas', v.id);
    const v = (id, nombre, s, empleado) => d.guardar('ventas', { id, folio: 7, fecha: new Date().toISOString(), estado: 'pendiente', lineas: [{ id: 'l', nombre: 'X', cantidad: 1, precio: 100000, subtotal: 100000, costo: 0 }], pagos: [], total: 100000, saldo: 50000, clienteId: 'c1', clienteNombre: nombre, sucursal: s, empleado, programados: [{ fecha: hoy, monto: 20000 }] });
    await v('a', 'Cliente Uno', suc[0].nombre, 'Ana'); await v('b', 'Cliente Dos', suc[1].nombre, 'Beto'); await v('c', 'Cliente Gus', 'Ambas sucursales', 'Gus');
    const cot = (id, s) => d.guardar('cuentas', { id, tipo: 'cotizacion', folioCot: 1, clienteNombre: 'Cot ' + id, lineas: [], fecha: new Date().toISOString(), venceVigencia: new Date().toISOString(), sucursal: s });
    await cot('x', suc[0].nombre); await cot('y', suc[1].nombre);
    const l = []; for (const [nombre, rol, pin, sucursal] of [['Gus', 'dueno', '1111', 'todas'], ['Ana', 'vendedor', '2222', suc[0].id], ['Adi', 'administrador', '3333', suc[1].id]]) l.push({ ...(await a.crearEmpleado(l, { nombre, rol, pin })), sucursal });
    await a.guardarPersonal(l); await d.borrar('ajustes', 'avisos_enviados'); await d.guardarAjuste('avisos_conf', { activo: true });
  });
  const entrar = async (d) => { await page.goto(base + '#venta'); await page.reload(); await page.waitForSelector('.pin'); for (const n of d) await page.click(`.pin-teclado button[aria-label="${n}"]`); await page.waitForSelector('.pin', { state: 'detached' }); };
  const lista = async (b) => { await page.click(b); const t = await page.locator('.modal').innerText(); const w = await page.locator('.modal [aria-label*="WhatsApp"]').count(); await page.click('.modal [aria-label="Cerrar"]'); return [t, w]; };
  await cerrarAvisos();
  for (const [quien, pin] of [['dueño', '1111'], ['administrador', '3333']]) {
    await entrar(pin); const l = await hasta(3); assert.equal(l.length, 3, quien); assert.ok(l.every((x) => x.wa && x.a[0] === 'Enviar WhatsApp'));
    const [t, w] = await lista('.pend-btn.ant'); assert.match(t, /Uno[\s\S]*Ana/); assert.match(t, /Dos/); assert.match(t, /Gus/); assert.equal(w, 3);
    if (quien === 'dueño') await cerrarAvisos();
  }
  await entrar('2222'); await page.waitForTimeout(2500); const l = await hasta(1);
  assert.deepEqual(l.map((x) => x.t), ['Cliente Uno']); assert.ok(!l[0].wa); assert.deepEqual(l[0].a, []); assert.match(l[0].b, /Paga hoy: \$200\.00\nSaldo: \$500\.00/);
  const [ta, wa] = await lista('.pend-btn.ant'); assert.match(ta, /Uno/); assert.doesNotMatch(ta, /Dos|Gus/); assert.equal(wa, 0);
  const [tc] = await lista('.pend-btn.cot'); assert.match(tc, /Cot x/); assert.doesNotMatch(tc, /Cot y/);
  await page.evaluate(() => { location.hash = '#reportes'; }); await page.waitForSelector('h1:text-is("Recibos")'); await page.waitForSelector('.vista .fila-lista:has-text("Cliente Uno")');
  const rep = await page.locator('.vista').innerText(); assert.match(rep, /Cliente Uno/); assert.doesNotMatch(rep, /Cliente Dos|Cliente Gus|Utilidad|Resumen|Ventas netas|más vendido|Ticket promedio|Impuestos/);
  if (process.env.FOTOS) { await page.evaluate(() => { location.hash = '#venta'; }); await page.click('.pend-btn.ant'); await page.waitForTimeout(300); await page.screenshot({ path: process.env.FOTOS + '/rol-vendedor.png' }); await entrar('1111'); await page.click('.pend-btn.ant'); await page.waitForTimeout(300); await page.screenshot({ path: process.env.FOTOS + '/rol-dueno.png' }); }
  // Al vender: el vendedor no tiene WhatsApp ni Compartir; el dueño sí
  await page.evaluate(async () => { const d = await import('/js/db.js'); await d.guardar('categorias', { id: 'k', nombre: 'Accesorios', orden: 1 }); await d.guardar('productos', { id: 'p', nombre: 'Estuche QA', precio: 5000, costo: 0, activo: true, categoriaId: 'k' }); });
  for (const [pin, botones] of [['2222', ['🖨 Imprimir', 'Listo']], ['1111', ['WhatsApp', '🖨 Imprimir', 'Compartir']]]) {
    await entrar(pin); await page.click('.cat-fila:has-text("Accesorios")'); await page.click('.prod:has-text("Estuche QA")'); await page.click('.barra-ticket');
    await page.click('.btn:has-text("Cliente")'); await page.click('.fila-btn:has-text("Ale Prueba")');
    await page.click('.btn.enorme:has-text("Cobrar")'); await page.waitForSelector('.recibo-actual');
    assert.equal(await page.locator('.ra-contacto [aria-label="Escribir por WhatsApp"]').count(), pin === '1111' ? 1 : 0); assert.equal(await page.locator('.ra-contacto [aria-label="Llamar"]').count(), 1);
    await page.click('.modal-acciones .btn.primario:has-text("Cobrar")'); await page.waitForSelector('.cobro2');
    await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")'); await page.waitForSelector('.modal:has-text("Venta registrada")');
    assert.deepEqual(await page.locator('.modal:has-text("Venta registrada") .modal-acciones .btn').allInnerTexts(), botones);
    if (pin === '2222') { await page.click('.btn:text-is("Listo")'); await page.waitForSelector('.pend-btn.ant'); }
  }
  paso('vendedor: al terminar la venta no hay WhatsApp ni Compartir');
  paso('vendedor: solo su sucursal, sin WhatsApp ni utilidad; dueño y administrador ven todo');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (avisos)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message, errores); process.exitCode = 1; } finally { await browser.close(); srv.close(); }
