// Tres aparatos contra el servidor real en local: el vendedor pide el envío y el administrador lo manda.
// Necesita una vez: cd servidor && npm install
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import http from 'node:http'; import crypto from 'node:crypto'; import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
const base = 'http://localhost:8095/', U = 'http://127.0.0.1:8792', dir = mkdtempSync(join(tmpdir(), 'interactia-')), paso = (t) => console.log('✓', t);
const web = await servir(8095); const llegaron = [];
const falso = http.createServer((q, r) => { q.resume(); llegaron.push(q.url.slice(1)); r.writeHead(201).end(); }).listen(8793, '127.0.0.1');
const w = spawn('npx', ['wrangler', 'dev', '--local', '--port', '8792', '--inspector-port', '9295', '--ip', '127.0.0.1', '--persist-to', dir, '--var', 'LOCAL:1', '--var', 'ORIGENES:http://localhost:8095', '--show-interactive-dev-session=false'], { cwd: 'servidor', detached: true, stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
const browser = await chromium.launch({ channel: 'chromium' }); const errores = [];
const conf = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('interactia_servidor')));
async function aparato(quien, rol) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, permissions: ['notifications'] });
  const e = crypto.createECDH('prime256v1'); e.generateKeys(); // el navegador de pruebas no tiene servicio de avisos: se imita
  await ctx.addInitScript((s) => { let act = null; const sus = { toJSON: () => s, unsubscribe: async () => { act = null; } }; PushManager.prototype.getSubscription = async () => act; PushManager.prototype.subscribe = async () => (act = sus); window.open = (u) => { window.abierto = u; }; },
    { endpoint: 'http://127.0.0.1:8793/' + quien, keys: { p256dh: e.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } });
  const p = await ctx.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (x) => errores.push(quien + ': ' + x.message));
  await p.goto(base + '?perfil=mxoptica'); await p.waitForSelector('.btn-cab.usuario');
  await p.evaluate(async ([nombre, rol]) => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js'); await navigator.serviceWorker.ready;
    await d.guardarAjuste('sucursales', [{ id: 's1', nombre: 'Plaza Bravo' }]); await d.guardarAjuste('avisos_conf', { activo: true, negocio: 'MX Óptica' });
    await d.guardar('clientes', { id: 'c1', nombre: 'Ale Prueba', telefono: '2290000000' });
    await d.guardar('categorias', { id: 'k', nombre: 'Accesorios', orden: 1 }); await d.guardar('productos', { id: 'p', nombre: 'Estuche QA', precio: 5000, costo: 0, activo: true, categoriaId: 'k' });
    const l = []; for (const [n, r, pin, suc] of [['Gus', 'dueno', '1111', 'todas'], ['Adi', 'administrador', '2222', 'todas'], ['Ana', 'vendedor', '3333', 's1']]) l.push({ ...(await a.crearEmpleado(l, { nombre: n, rol: r, pin })), sucursal: suc });
    await a.guardarPersonal(l);
  }, [quien, rol]);
  p.entrar = async () => { await p.goto(base + '#venta'); await p.reload(); await p.waitForSelector('.pin'); for (const n of { dueno: '1111', administrador: '2222', vendedor: '3333' }[rol]) await p.click(`.pin-teclado button[aria-label="${n}"]`); await p.waitForSelector('.pin', { state: 'detached' }); };
  p.foto = (n) => (process.env.FOTOS ? p.screenshot({ path: `${process.env.FOTOS}/srv-${n}.png` }) : null);
  p.pagina = async () => { await p.evaluate(() => { location.hash = '#ajustes/servidor'; }); await p.waitForSelector('text=/Conectar este aparato|Este aparato/'); };
  p.unir = async (boton, campo) => { await p.pagina(); await p.fill('input[type=url]', U); await p.click('.btn:text-is("Continuar")'); await p.waitForSelector(`.modal:has-text("${boton}")`); await p.fill('.modal input[type=text]', campo); await p.click('.modal .btn:text-is("Conectar")'); };
  p.vender = async () => {
    await p.evaluate(() => { location.hash = '#venta'; }); await p.click('.cat-fila:has-text("Accesorios")'); await p.click('.prod:has-text("Estuche QA")'); await p.click('.barra-ticket');
    await p.click('.btn:has-text("Cliente")'); await p.click('.fila-btn:has-text("Ale Prueba")'); await p.click('.btn.enorme:has-text("Cobrar")'); await p.waitForSelector('.recibo-actual');
    await p.click('.modal-acciones .btn.primario:has-text("Cobrar")'); await p.waitForSelector('.cobro2'); await p.click('.modal-acciones .btn.primario:has-text("Registrar pago total")'); await p.waitForSelector('.modal:has-text("Venta registrada")');
  };
  await p.entrar(); return p;
}
const hasta = async (f) => { for (let i = 0; i < 50; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
try {
  assert.ok(await hasta(async () => (await fetch(U + '/estado').catch(() => ({}))).ok), 'no arrancó el servidor');
  const [gus, adi, ana] = await Promise.all([aparato('Gus', 'dueno'), aparato('Adi', 'administrador'), aparato('Ana', 'vendedor')]);
  await gus.pagina(); await gus.foto('conectar'); await gus.unir('Conectar como dueño', 'Celular de Gus'); await gus.waitForSelector('text=Conectado como Dueño');
  const codigo = async (nombre, rol) => {
    await gus.click('.btn:has-text("Agregar aparato")'); await gus.fill('.modal input[type=text]', nombre); await gus.selectOption('.modal select', rol); await gus.click('.modal .btn:text-is("Crear código")');
    const c = await gus.locator('.codigo-aparato').innerText(); await gus.foto('codigo'); await gus.click('.modal .btn:text-is("Listo")'); await gus.waitForSelector('.modal', { state: 'detached' }); return c;
  };
  const unirPorDentro = async (p, c) => { await p.evaluate(async ([u, c]) => (await import('/js/servidor.js')).unirse(u, c), [U, c]); await p.entrar(); };
  await adi.unir('Unir este aparato', await codigo('Celular de Adi', 'administrador')); await adi.waitForSelector('text=Conectado como Administrador');
  await unirPorDentro(ana, await codigo('Celular de Ana', 'vendedor'));
  assert.ok(await hasta(async () => (await Promise.all([gus, adi, ana].map(conf))).every((c) => c.sus)), 'faltan avisos');
  await gus.reload(); await gus.entrar(); await gus.pagina(); await gus.waitForSelector('.fila-lista:has-text("Celular de Ana"):has-text("recibe avisos")'); await gus.foto('aparatos');
  paso('dueño conecta el servidor, da códigos y ve los tres aparatos con avisos');
  await gus.click('.fila-lista:has-text("Celular de Adi") .btn:text-is("Probar")'); await gus.waitForSelector('text=Aviso enviado a Celular de Adi'); assert.deepEqual(llegaron, ['Adi']); llegaron.length = 0;
  paso('el dueño puede mandar un aviso de prueba a cada aparato');

  await ana.vender(); await ana.foto('vendedor'); assert.equal(await ana.locator('.modal .btn:text-is("WhatsApp"), .modal .btn:text-is("Compartir")').count(), 0);
  await ana.click('.modal .btn:text-is("Pedir WhatsApp")'); await ana.waitForSelector('text=lo enviarán por WhatsApp');
  await hasta(async () => llegaron.length >= 4); assert.deepEqual([...llegaron].sort(), ['Adi', 'Adi', 'Gus', 'Gus']); // la venta y el envío, a los dos
  assert.equal(await ana.locator('.pend-btn.enviar').count(), 0);
  await ana.evaluate(() => { location.hash = '#reportes'; }); await ana.click('.vista .fila-lista'); await ana.click('.modal .btn:text-is("🧾 Ver ticket")'); await ana.waitForSelector('.modal .ticket');
  assert.deepEqual(await ana.locator('.modal').last().locator('.modal-acciones .btn').allInnerTexts(), ['Pedir WhatsApp', '🖨 Imprimir', 'Cerrar']); await ana.foto('ticket-vendedor');
  await ana.locator('.modal').last().locator('.btn:text-is("Cerrar")').click(); await ana.locator('.modal').last().locator('.btn:text-is("Cerrar")').click(); await ana.evaluate(() => { location.hash = '#venta'; });
  paso('el vendedor pide el envío y el aviso le llega al administrador y al dueño');

  // Llega el aviso al celular del administrador (como lo entrega Android)
  const [r] = await adi.evaluate(async () => { const s = await import('/js/servidor.js'); await s.refrescarRecibos(); return s.porEnviar; });
  const cdp = await adi.context().newCDPSession(adi); let reg; cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => { reg = e.registrations[0]?.registrationId || reg; }); await cdp.send('ServiceWorker.enable'); await hasta(() => reg);
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: reg, data: JSON.stringify({ tipo: 'recibo', negocio: 'MX Óptica', ...r }) });
  const avisos = () => adi.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ t: n.title, b: n.body, a: n.actions.map((x) => x.title), wa: n.data.wa })));
  assert.ok(await hasta(async () => (await avisos()).length === 1)); const [n] = await avisos();
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: reg, data: JSON.stringify({ tipo: 'venta', de: 'venta', id: 'z1', folio: 'C-1', total: 150000, monto: 150000, saldo: 0, sucursal: 'Plaza Bravo', empleado: 'Ana' }) });
  assert.ok(await hasta(async () => (await avisos()).length === 2)); const nv = (await avisos()).find((x) => x.t.startsWith('Nueva venta')); assert.deepEqual([nv.t, nv.b], ['Nueva venta · $1,500.00', 'Plaza Bravo · Ana\nRecibo #C-1']);
  await adi.evaluate(async () => { for (const x of await (await navigator.serviceWorker.ready).getNotifications()) if (x.title.startsWith('Nueva venta')) x.close(); });
  assert.equal(n.t, 'Enviar recibo · Ale Prueba'); assert.match(n.b, /Recibo #[A-Z]-\d+: \$50\.00\nPlaza Bravo · Ana/); assert.deepEqual(n.a, ['Enviar WhatsApp']);
  assert.ok(n.wa.startsWith('https://wa.me/522290000000?text=') && decodeURIComponent(n.wa).includes(r.enlace)); assert.equal((await fetch(r.enlace)).status, 200);
  paso('la notificación trae cliente, total, sucursal y vendedor; al tocarla abre el chat con el enlace del ticket');
  if (process.env.FOTOS) { const t = await adi.context().newPage(); await t.goto(r.enlace); await t.screenshot({ path: process.env.FOTOS + '/srv-ticket.png' }); await t.close(); await adi.bringToFront(); }

  await adi.evaluate(() => { location.hash = '#venta'; }); await adi.click('.pend-btn.enviar'); await adi.waitForSelector('.por-enviar:has-text("Ale Prueba")'); await adi.foto('lista');
  await gus.evaluate(() => { location.hash = '#venta'; }); await gus.evaluate(async () => (await import('/js/servidor.js')).refrescarRecibos()); assert.match(await gus.innerText('.pend-btn.enviar'), /^No enviado\s*1$/); await gus.click('.pend-btn.enviar'); await gus.waitForSelector('.modal .fila-lista:has-text("Ale Prueba"):has-text("No enviado")'); assert.deepEqual(await gus.locator('.modal .modal-cuerpo button').count(), 0); await gus.foto('dueno-no-enviado');
  await adi.click('.por-enviar .btn:text-is("Ver ticket")'); assert.equal(await adi.evaluate(() => window.abierto), r.enlace);
  await adi.evaluate(() => document.querySelector('.menu-accion').click()); await adi.waitForSelector('.pin'); assert.equal(await adi.locator('.modal-fondo').count(), 0);
  for (const n of '2222') await adi.click(`.pin-teclado button[aria-label="${n}"]`); await adi.waitForSelector('.pin', { state: 'detached' }); await adi.click('.pend-btn.enviar');
  paso('al bloquearse no queda ninguna ventana encima del PIN; Ver ticket abre el recibo');
  await adi.click('.por-enviar .btn:text-is("Enviar WhatsApp")'); assert.match(await adi.evaluate(() => window.abierto), /^https:\/\/wa\.me\/522290000000/);
  await adi.waitForSelector('.por-enviar:has-text("✓ Enviado")'); await adi.waitForFunction(() => !document.querySelector('.pend-btn.enviar')); assert.ok(await hasta(async () => (await avisos()).length === 0)); await adi.foto('enviado');
  // Al dueño se le quita (el aviso del servidor despierta a su app)
  await gus.evaluate(async () => (await import('/js/servidor.js')).refrescarRecibos()); await gus.waitForSelector('.modal .fila-lista:has-text("Ale Prueba"):has-text("✓ Enviado")'); await gus.foto('dueno-enviado'); await gus.waitForSelector('text=Todos los recibos ya se enviaron'); await gus.click('.modal .btn:text-is("Cerrar")'); assert.equal(await gus.locator('.pend-btn.enviar').count(), 0);
  await adi.click('.modal .btn:text-is("Cerrar")');
  assert.equal(await adi.locator('.pend-btn.enviar').count(), 0);
  paso('Recibos por enviar: al tocar Enviar WhatsApp se quita del administrador; al dueño, que solo se informa, le cambia a Enviado');
  // Avisos del dueño: «No enviado» y luego «✓ Enviado», sin botones ni teléfono
  { const inf = { informativo: true, id: 'informa12345', cliente: 'Ale Prueba', folio: 'C-9', total: 5000, sucursal: 'Plaza Bravo', empleado: 'Ana' };
    for (const [tipo, t] of [['recibo', 'No enviado · Ale Prueba'], ['recibo-enviado', '✓ Enviado · Ale Prueba']]) { await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: reg, data: JSON.stringify({ tipo, ...inf }) }); assert.ok(await hasta(async () => (await avisos()).some((x) => x.t === t)), t); const l = await avisos(); assert.deepEqual([l.length, l[0].a, l[0].wa], [1, [], undefined]); }
    assert.ok(await hasta(async () => (await avisos()).length === 0), 'el aviso de Enviado se elimina solo'); }
  assert.equal(await ana.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).length), 0); assert.equal(await ana.locator('.pend-btn.enviar').count(), 0);
  paso('aviso del dueño: No enviado, luego Enviado y se elimina solo; al vendedor no le queda nada');
  // En el celular del otro: la notificación pierde el botón
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: reg, data: JSON.stringify({ tipo: 'recibo', negocio: 'MX Óptica', ...r, id: 'otroRecibo12' }) }); assert.ok(await hasta(async () => (await avisos()).length === 1));
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: reg, data: JSON.stringify({ tipo: 'recibo-enviado', id: 'otroRecibo12' }) });
  assert.ok(await hasta(async () => (await avisos())[0]?.t === '✓ Ya se envió · Ale Prueba')); assert.deepEqual((await avisos()).map((x) => [x.a, x.wa]), [[[], undefined]]);
  await adi.evaluate(async () => { for (const x of await (await navigator.serviceWorker.ready).getNotifications()) x.close(); }); llegaron.length = 0;
  paso('si el otro ya lo mandó, la notificación dice "Ya se envió" y se queda sin botón');

  // Sin internet
  await ana.context().setOffline(true); await ana.vender(); await ana.click('.modal .btn:text-is("Pedir WhatsApp")'); await ana.waitForSelector('text=Sin internet'); assert.equal(llegaron.length, 0);
  await ana.context().setOffline(false); assert.ok(await hasta(() => llegaron.length === 4)); assert.equal(await ana.evaluate(async () => (await (await import('/js/db.js')).ajuste('cola_recibos', [])).length), 0);
  paso('sin internet la solicitud se guarda y sale sola al volver, sin duplicarse');

  await gus.vender(); await gus.click('.modal .btn:text-is("Pedir WhatsApp")'); assert.ok(await hasta(() => llegaron.length === 6)); assert.deepEqual(llegaron.slice(4), ['Adi', 'Adi']); // su propia venta no le avisa a él
  await adi.vender(); assert.equal(await adi.locator('.modal .btn:text-is("WhatsApp")').count(), 1); assert.equal(await adi.locator('.modal .btn:text-is("Pedir WhatsApp")').count(), 0);
  paso('el dueño también lo pide; el administrador lo manda directo');

  await gus.pagina(); await gus.click('button[aria-label="Quitar Celular de Ana"]'); await gus.click('.modal .btn:text-is("Quitar")'); await gus.waitForSelector('.fila-lista:has-text("Celular de Ana")', { state: 'detached' });
  await ana.evaluate(async () => { const s = await import('/js/servidor.js'); await s.aparatos().catch(() => {}); }); assert.equal(await conf(ana), null);
  assert.ok(!(await ana.evaluate(async () => JSON.stringify(await (await import('/js/respaldo.js')).armarRespaldo()))).includes('"token"'));
  paso('quitar un aparato lo desconecta; la clave no va en los respaldos');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (servidor)');
} catch (e) { for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) { if (process.env.FOTOS) await p.screenshot({ path: `${process.env.FOTOS}/falla${i}.png` }).catch(() => {}); console.error(i, p.url(), (await p.locator('body').innerText().catch(() => '')).slice(0, 200)); }
  console.error('\n✗ FALLÓ:', e.message, e.stack.split('\n').find((x) => x.includes('e2e-servidor')), errores); process.exitCode = 1; }
finally { await browser.close(); web.close(); falso.close(); try { process.kill(-w.pid); } catch { /* cerrado */ } rmSync(dir, { recursive: true, force: true }); }
