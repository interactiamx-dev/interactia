// `node tests/e2e-recorrido.mjs 2` corre la segunda parte: descuento, tarjeta apagada, dos turnos, app cerrada, pregunta secreta y aparatos viejos.
// Recorrido completo con cuatro celulares (dueño, administrador y un vendedor por sucursal) contra el servidor local: turno, venta, inventario, comisión, salidas, WhatsApp, cancelación y corte.
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import http from 'node:http'; import crypto from 'node:crypto';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
const parte = process.argv[2] === '2' ? 2 : 1, Q = parte === 2 ? 20 : 0, base = `http://localhost:${8120 + Q}/`, U = `http://127.0.0.1:${8121 + Q}`, PUSH = 8122 + Q, dir = mkdtempSync(join(tmpdir(), 'interactia-')), F = process.env.FOTOS;
const web = await servir(8120 + Q), avisos = [], falso = http.createServer((q, r) => { q.resume(); avisos.push(q.url.slice(1)); r.writeHead(201).end(); }).listen(PUSH, '127.0.0.1');
const w = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(8121 + Q), '--inspector-port', String(9321 + Q), '--ip', '127.0.0.1', '--persist-to', dir, '--var', 'LOCAL:1', '--var', `ORIGENES:http://localhost:${8120 + Q}`, '--show-interactive-dev-session=false'], { cwd: 'servidor', detached: true, stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
const browser = await chromium.launch({ channel: 'chromium' }), errores = [];
let fallas = 0; const ver = (n, ok, d = '') => { if (!ok) fallas++; console.log(ok ? '✓' : '✗✗', n, ok ? '' : '→ ' + String(d).replace(/\n+/g, ' | ').slice(0, 500)); };
const hasta = async (f, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await f().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const PIN = { Gus: '1111', Eli: '2222', Gen: '3333', Mar: '4444' };
async function cel(quien) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, permissions: ['notifications'] }), e = crypto.createECDH('prime256v1'); e.generateKeys();
  await ctx.addInitScript((s) => { let act = null; const sus = { toJSON: () => s, unsubscribe: async () => { act = null; } }; PushManager.prototype.getSubscription = async () => act; PushManager.prototype.subscribe = async () => (act = sus); window.open = (u) => { window.abierto = u; }; window.print = () => { window.impreso = 1; }; }, { endpoint: `http://127.0.0.1:${PUSH}/` + quien, keys: { p256dh: e.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } });
  const p = await ctx.newPage(); p.quien = quien; p.setDefaultTimeout(7000); p.on('pageerror', (x) => errores.push(quien + ': ' + x.message)); p.on('console', (m) => m.type() === 'error' && errores.push(quien + ' consola: ' + m.text().slice(0, 150)));
  p.db = (f, ...a) => p.evaluate(async ([f, a]) => (await import('/js/db.js'))[f](...a), [f, a]);
  p.sinc = () => p.evaluate(async () => (await import('/js/sinc.js')).sincronizar());
  p.entrar = async () => { await p.evaluate(() => { location.hash = 'venta'; }); await p.reload(); await p.waitForSelector('.pin'); for (const n of PIN[quien]) await p.click(`.pin-teclado button[aria-label="${n}"]`); await p.waitForSelector('.mostrador-cab h1'); };
  p.ir = async (x, h1) => { await p.evaluate((x) => { location.hash = x; }, x); await p.waitForSelector(`h1:text-is("${h1}")`); await p.waitForTimeout(250); };
  p.txt = (s = 'body') => p.locator(s).last().innerText(); p.foto = (n) => F && p.screenshot({ path: `${F}/${n}.png` });
  p.b = (t) => p.locator('.modal').last().locator(`.modal-acciones .btn:text-is("${t}")`).click();
  p.campo = (t) => p.locator('.modal').last().locator('label.campo', { hasText: t }).locator('input,select').first();
  return p;
}
const armazon = async (p) => { await p.click('.cat-fila:has-text("Armazones")'); await p.click('.modal .tab-eje:text-is("Marca")'); await p.click('.modal .opcion:has-text("Marca Demo")'); await p.click('.prod:has-text("Marca Demo")'); };
const todosSinc = async (...ps) => { for (let i = 0; i < 2; i++) for (const p of ps) await p.sinc(); };
async function bloque(n, f) { try { console.log('\n## ' + n); await f(); } catch (e) { ver(n + ' (se atoró)', false, e.message.split('\n').slice(0, 3).join(' ') + ' @' + e.stack.split('\n').find((x) => x.includes('e2e-'))?.split(':').slice(-2)[0]); for (const p of ps) await p.foto('falla-' + n.slice(0, 8).replace(/\W/g, '') + '-' + p.quien); } }
let ps = [];
async function parte1(gus, eli, gen, mar) {
  await bloque('5 Tarjeta y comisión del vendedor (dueño)', async () => {
    await gus.ir('ajustes/pagos', 'Formas de pago'); await gus.foto('pagos'); ver('hay forma Tarjeta', /Tarjeta/.test(await gus.txt('.vista')), await gus.txt('.vista'));
    await gus.locator('.fila-lista', { hasText: 'Tarjeta' }).first().locator('.btn:text-is("Editar")').click(); await gus.campo('Comisión que te cobra').fill('3.5'); await gus.b('Guardar'); await gus.waitForSelector('.fila-lista:has-text("Te cobra 3.5")');
    await gus.ir('ajustes/empleados', 'Empleados'); await gus.click('button[aria-label="Editar a Gen"]'); await gus.selectOption('select[aria-label="Comisión"]', 'porcentaje'); await gus.fill('input[aria-label="Porcentaje de comisión"]', '5'); await gus.b('Guardar'); await gus.waitForSelector('.fila-lista:has-text("Gen"):has-text("5 %")'); ver('comisión de terminal y del vendedor guardadas', true);
  });
  await bloque('6 Renombrar Distribuidor y Tallado', async () => {
    await gus.ir('ajustes/caja', 'Entradas y salidas'); const sec = gus.locator('[data-motivos="salida"]');
    for (const x of ['Distribuidor', 'Tallado']) { await sec.locator('.fila-lista', { hasText: x }).locator('.btn:text-is("Editar")').click(); await gus.campo('Nombre').fill(x + ' XYZ'); await gus.b('Guardar'); await gus.waitForSelector(`text=${x} XYZ`); } ver('renombrados', true); await todosSinc(gus, gen, eli); await gen.waitForTimeout(500);
  });
  await bloque('3 Abrir turno (vendedor) y venta en efectivo', async () => {
    await gen.entrar(); await gen.ir('caja', 'Turno y caja'); await gen.click('.vista-caja .btn:text-is("Abrir turno")'); await gen.campo('¿Con cuánto').fill('500'); await gen.b('Abrir turno'); await gen.waitForSelector('text=Turno abierto'); ver('turno abierto con $500', /500\.00/.test(await gen.txt('.vista-caja')));
    await gen.ir('venta', 'Mostrador'); await armazon(gen); await gen.foto('armazones'); await gen.click('.mostrador-cab .volver'); await gen.click('.cat-fila:has-text("Micas")'); await gen.waitForTimeout(400); await gen.foto('micas'); await gen.click('.prod:has-text("Monofocal")');
    await gen.click('.btn-cab.usuario'); await gen.click('button:text-is("AÑADIR CLIENTE NUEVO")');
    await gen.campo('Nombre').fill('laura prueba soto'); await gen.campo('Edad').fill('38'); await gen.campo('Teléfono').fill('5500000001'); await gen.campo('Notas').fill('Trabaja en computadora'); await gen.click('.modal .btn-enlace:has-text("graduación")');
    const mg = gen.locator('.modal:has(h2:text-is("Graduación"))'), n = mg.locator('.grad-num'); await mg.locator('.grad-signo').first().click(); for (const [i, v] of [[0, '1.25'], [1, '0.50'], [2, '90'], [4, '1'], [5, '0.50'], [6, '85']]) await n.nth(i).fill(v); await mg.locator('input[type=checkbox]').check(); await gen.foto('grad'); await mg.locator('.btn:text-is("Guardar graduación")').click();
    await gen.b('Añadir al recibo'); await gen.waitForSelector('.modal', { state: 'detached' }).catch(() => {});
    if (await gen.locator('.barra-ticket:visible').count()) await gen.click('.barra-ticket'); await gen.foto('recibo'); await gen.click('.btn.enorme:has-text("Cobrar")'); await gen.waitForSelector('.recibo-actual'); ver('recibo actual con sucursal y paciente', /Plaza Bravo[^]*Laura Prueba Soto/.test(await gen.txt('.modal')), await gen.txt('.modal')); await gen.foto('actual');
    await gen.locator('.modal-acciones .btn.primario:has-text("Cobrar")').click(); await gen.waitForSelector('.cobro2'); await gen.foto('cobro'); await gen.click('.modal-acciones .btn.primario:has-text("Registrar pago total")'); await gen.waitForSelector('.modal:has-text("Venta registrada")'); ver('ticket con cliente y total $1,450', /Laura Prueba Soto[^]*1,450\.00/.test(await gen.txt('.ticket')), await gen.txt('.ticket')); await gen.foto('registrada');
    avisos.length = 0; await gen.b('Pedir WhatsApp'); ver('aviso de WhatsApp a dueño y administrador', await hasta(async () => ['Gus', 'Eli'].every((x) => avisos.includes(x))), avisos.join()); ver('a los vendedores no les llega nada', !avisos.includes('Mar') && !avisos.includes('Gen'), avisos.join());
    await gen.ir('caja', 'Turno y caja'); ver('en caja debe haber $1,950', /Debe haber en caja\s*\$1,950\.00/.test(await gen.txt('.vista-caja')), await gen.txt('.vista-caja')); await gen.foto('caja');
  });
  await bloque('4 Inventario y comisión', async () => {
    await todosSinc(gen, gus, eli); const p = (await gus.db('todos', 'productos')).find((x) => x.id === 'dem'); ver('quedan 4 piezas en Plaza Bravo', p.stock?.['Plaza Bravo'] === 4, JSON.stringify([p.stock, p.existencia]));
    await gus.ir('reportes', 'Recibos'); await gus.click('.btn:has-text("Resumen y comisiones")'); const t = await gus.txt('.modal'); await gus.foto('resumen'); ver('comisión del vendedor 5 % = $72.50', /Gen[^]*72\.50/.test(t), t); await gus.b('Cerrar');
    const g = JSON.stringify([await gen.db('todos', 'productos'), await gen.db('todos', 'ventas'), await gen.db('todos', 'ajustes')]); ver('al celular del vendedor no llegan costos ni comisiones', !/"costo":30000|"comisiones"/.test(g), g.match(/.{40}("costo":30000|"comisiones").{60}/)?.[0]);
    const v = (await gus.db('todos', 'ventas'))[0]; ver('el costo sí queda en la venta del dueño', v.lineas.some((l) => l.costo === 30000), JSON.stringify(v.lineas));
  });
  await bloque('6 y 10 Salidas de los tres puestos', async () => {
    await gen.ir('caja', 'Turno y caja'); await gen.click('.btn:text-is("− Salida")'); await gen.waitForSelector('.modal select'); const op = await gen.locator('.modal select option').allInnerTexts(); ver('vendedor ve Distribuidor XYZ y no los retiros', op.includes('Distribuidor XYZ') && !op.some((x) => /Retiro/.test(x)), op.join());
    await gen.campo('Cantidad').fill('100'); await gen.selectOption('.modal select', 'Distribuidor XYZ'); await gen.click('.modal .fila-lista:has-text("Laura Prueba")'); await gen.b('Guardar'); await gen.waitForSelector('.fila-lista:has-text("Distribuidor XYZ"):has-text("Laura Prueba")'); ver('salida del vendedor con cliente', true);
    await todosSinc(gen, eli, gus); await eli.entrar(); await eli.ir('caja', 'Turno y caja'); await eli.click('.chip:text-is("Plaza Bravo")'); await eli.click('.btn:text-is("− Salida")'); await eli.campo('Cantidad').fill('200'); await eli.selectOption('.modal select', 'Retiro del administrador'); await eli.b('Guardar'); await eli.waitForSelector('.fila-lista:has-text("Retiro del administrador")'); await eli.foto('eli-caja');
    await todosSinc(eli, gen, gus); await gen.entrar(); await gen.ir('caja', 'Turno y caja'); const t = await gen.txt('.vista-caja'); await gen.foto('gen-caja'); ver('al vendedor le sale "Administrador" y no el nombre', /Administrador[^]*−\$200/.test(t) && !/\bEli\b|Retiro/.test(t), t); ver('debe haber $1,650', /Debe haber en caja\s*\$1,650\.00/.test(t), t);
  });
  await bloque('8 Cada vendedor, lo suyo', async () => {
    await mar.sinc(); ver('Maryn no recibe clientes de Bravo', (await mar.db('todos', 'clientes')).length === 0); ver('Maryn no recibe ventas de Bravo', (await mar.db('todos', 'ventas')).length === 0); ver('Maryn no recibe la caja de Bravo', (await mar.db('todos', 'turnos')).length === 0, JSON.stringify(await mar.db('todos', 'turnos')));
    await mar.entrar(); await mar.ir('clientes', 'Clientes'); ver('su lista de clientes está vacía', !/Laura/.test(await mar.txt('.vista'))); await mar.click('.btn-menu'); ver('menú del vendedor', !/Configuración|Inventario/.test(await mar.txt('.menu')), await mar.txt('.menu')); await mar.click('.menu a[href="#venta"]');
    for (const x of ['ajustes', 'inventario', 'catalogo']) { await mar.evaluate((x) => { location.hash = x; }, x); await mar.waitForTimeout(400); ver(`vendedor no entra a ${x} escribiendo la dirección`, /Mostrador/.test(await mar.locator('h1').first().innerText()), await mar.locator('h1').first().innerText()); }
  });
  await bloque('Pedir WhatsApp: uno envía y al otro se le quita', async () => {
    await gus.entrar(); await eli.entrar(); for (const p of [gus, eli]) { await p.waitForSelector('.pend-btn.enviar', { timeout: 9000 }); } for (const W of [320, 360, 412, 768, 1280]) { await gus.setViewportSize({ width: W, height: 800 }); await gus.waitForTimeout(150); await gus.foto('enviar-' + W); // las tres casillas completas y en un renglón, también con números de dos cifras
      const r = await gus.evaluate(() => { const n = [...document.querySelectorAll('.pend-n')], era = n.map((x) => x.textContent); n.forEach((x) => { x.textContent = '12'; }); const b = [...document.querySelectorAll('.pend-btn')].map((x) => { const q = x.getBoundingClientRect(); return { t: x.innerText, top: Math.round(q.top), der: q.right, alto: q.height, corta: x.scrollWidth > x.clientWidth + 1 }; }); n.forEach((x, i) => { x.textContent = era[i]; }); return b; });
      ver(`No enviado, Anticipos y Cotizaciones completas a ${W}`, r.length === 3 && r.every((x) => x.top === r[0].top && x.der <= W && x.alto < 56 && !x.corta) && /^No enviado/.test(r.find((x) => /env/i.test(x.t))?.t || ''), JSON.stringify(r)); }
    await gus.setViewportSize({ width: 412, height: 915 });
    await gus.click('.pend-btn.enviar'); await gus.waitForSelector('.modal .fila-lista:has-text("Laura"):has-text("No enviado")'); ver('el dueño solo se informa, sin botones', await gus.locator('.modal .modal-cuerpo button').count() === 0);
    await eli.click('.pend-btn.enviar'); await eli.waitForSelector('.por-enviar:has-text("Laura")'); avisos.length = 0; await eli.click('.por-enviar .btn:text-is("Enviar WhatsApp")');
    ver('al enviarlo se le avisa solo al dueño', await hasta(async () => avisos.includes('Gus')) && !avisos.includes('Eli'), avisos.join()); ver('abre el chat del cliente', /52\d*5500000001/.test(await eli.evaluate(() => window.abierto)), await eli.evaluate(() => window.abierto)); await eli.b('Cerrar');
    await gus.evaluate(async () => (await import('/js/servidor.js')).refrescarRecibos()); await gus.waitForSelector('.modal .fila-lista:has-text("Laura"):has-text("✓ Enviado")'); ver('al dueño le cambia a Enviado', true); await gus.b('Cerrar');
  });
  await bloque('Anticipo, expediente y Recibos por puesto', async () => {
    await gen.ir('venta', 'Mostrador'); await armazon(gen); await gen.click('.btn-cab.usuario'); await gen.click('.modal .fila-btn:has-text("Laura")'); if (await gen.locator('.barra-ticket:visible').count()) await gen.click('.barra-ticket');
    await gen.click('.btn.enorme:has-text("Cobrar")'); await gen.waitForSelector('.recibo-actual'); await gen.locator('.modal-acciones .btn.primario:has-text("Cobrar")').click(); await gen.waitForSelector('.cobro2'); await gen.foto('cobro-anticipo'); await gen.click('.btn.anticipo'); await gen.waitForTimeout(300); await gen.foto('anticipo'); console.log('   cobro:', (await gen.txt('.modal')).replace(/\n+/g, ' | ').slice(0, 500)); await gen.b('Cancelar').catch(() => gen.locator('.modal [aria-label="Cerrar"]').last().click());
    while (await gen.locator('.modal').count()) { await gen.locator('.modal [aria-label="Cerrar"]').last().click(); await gen.waitForTimeout(150); }
    await gen.ir('reportes', 'Recibos'); await gen.click('.fila-lista:has-text("Laura")'); const t = await gen.txt('.modal'); await gen.foto('gen-venta'); ver('recibo del vendedor: nombre, nota y sin Reembolsar', /^Laura Prueba Soto/.test(t) && /Trabaja en computadora/.test(t) && !/Reembolsar/.test(t), t); await gen.b('Cerrar');
    await eli.ir('reportes', 'Recibos'); await eli.click('.fila-lista:has-text("Laura")'); ver('administrador sí puede reembolsar y cancelar', /Reembolsar[^]*Cancelar recibo/.test(await eli.txt('.modal')), await eli.txt('.modal')); await eli.b('Cerrar'); await eli.click('.btn:has-text("Resumen y comisiones")'); console.log('   resumen admin:', (await eli.txt('.modal')).replace(/\n+/g, ' | ').slice(0, 400)); await eli.b('Cerrar');
  });
  await bloque('Cancelar (administrador) regresa la pieza', async () => {
    await eli.click('.vista .fila-lista:has-text("Laura")'); await eli.locator('.recibo-actual .btn:text-is("Cancelar recibo")').click(); await eli.b('Cancelar recibo'); await eli.waitForSelector('.fila-lista.inactivo'); await todosSinc(eli, gus, gen); const p = (await gus.db('todos', 'productos')).find((x) => x.id === 'dem'); ver('vuelven a ser 5 piezas', p.stock?.['Plaza Bravo'] === 5, JSON.stringify(p.stock));
    await gen.entrar(); await gen.ir('caja', 'Turno y caja'); const t = await gen.txt('.vista-caja'); console.log('   caja tras cancelar:', t.replace(/\n+/g, ' | ').slice(0, 420)); ver('la caja descuenta lo cancelado ($200)', /Debe haber en caja\s*\$200\.00/.test(t), t);
  });
  await bloque('Corte de caja', async () => {
    await gen.click('.btn:text-is("Cerrar turno y hacer corte")'); await gen.campo('Efectivo que contaste').fill('190'); await gen.b('Cerrar turno'); await gen.waitForSelector('.modal:has-text("Faltan $10.00")', { timeout: 12000 }); await gen.foto('corte'); ver('faltan $10 al contar de menos', true); await gen.b('Cerrar'); await todosSinc(gen, gus, eli); await gus.ir('caja', 'Turno y caja'); await gus.click('.chip:text-is("Plaza Bravo")'); ver('el dueño ve el corte', /Faltan \$10\.00/.test(await gus.txt('.vista-caja')), await gus.txt('.vista-caja'));
  });
  await bloque('12 Quitar un aparato', async () => {
    await gus.ir('ajustes/servidor', 'Equipos conectados'); await gus.click('button[aria-label="Quitar Mar"]'); await gus.b('Quitar'); await gus.waitForSelector('button[aria-label="Quitar Mar"]', { state: 'detached' }); await gus.foto('aparatos'); await mar.sinc().catch(() => {}); await mar.evaluate(async () => (await import('/js/servidor.js')).pedir('GET', '/yo').catch(() => {})); ver('el aparato quitado queda desconectado', await mar.evaluate(() => !localStorage.getItem('interactia_servidor')));
  });
  await bloque('7 Pregunta secreta y notificaciones', async () => { await gus.ir('ajustes/avisos', 'Notificaciones'); await gus.foto('avisos'); ver('notificaciones activas', /Activadas en este aparato/.test(await gus.txt('.vista')), await gus.txt('.vista')); await gus.ir('ajustes/empleados', 'Empleados'); console.log('   empleados:', (await gus.txt('.vista')).replace(/\n+/g, ' | ').slice(0, 700)); await gus.foto('empleados'); });
}
async function parte2(gus, eli, gen, mar) {
  // En el mostrador: toca el armazón de la marca, con o sin descuento, y cobra en efectivo
  const cerrarTodo = async (p) => { while (await p.locator('.modal').count()) { await p.locator('.modal [aria-label="Cerrar"]').last().click(); await p.waitForTimeout(150); } };
  const vender = async (p, cliente, tel, conDescuento) => {
    await p.ir('venta', 'Mostrador'); await armazon(p); await p.waitForSelector('.promo-msg:has-text("Tiene 15 % de descuento")'); const m = p.locator('.modal:has(.promo)'); if (conDescuento) await m.locator('input[type=checkbox]').check(); await m.locator('.modal-acciones .btn:text-is("Agregar")').click();
    await p.click('.btn-cab.usuario'); await p.click('button:text-is("AÑADIR CLIENTE NUEVO")'); await p.campo('Nombre').fill(cliente); await p.campo('Edad').fill('40'); await p.campo('Teléfono').fill(tel); await p.b('Añadir al recibo'); await p.waitForSelector('.modal', { state: 'detached' }).catch(() => {});
    if (await p.locator('.barra-ticket:visible').count()) await p.click('.barra-ticket'); await p.click('.btn.enorme:has-text("Cobrar")'); await p.waitForSelector('.recibo-actual'); const actual = await p.innerText('.recibo-actual .ra-linea'); await p.foto('actual-' + p.quien + (conDescuento ? '-desc' : '')); await p.locator('.modal-acciones .btn.primario:has-text("Cobrar")').click(); await p.waitForSelector('.cobro2'); const formas = await p.txt('.modal');
    await p.click('.modal-acciones .btn.primario:has-text("Registrar pago total")'); await p.waitForSelector('.modal:has-text("Venta registrada")'); const ticket = await p.txt('.ticket'); await p.foto('ticket-' + p.quien + (conDescuento ? '-desc' : '')); return { formas, ticket, actual };
  };
  const abrirTurno = async (p, fondo) => { await p.ir('caja', 'Turno y caja'); await p.click('.vista-caja .btn:text-is("Abrir turno")'); await p.campo('¿Con cuánto').fill(fondo); await p.b('Abrir turno'); await p.waitForSelector('text=Turno abierto'); };
  const caja = async (p, monto) => { await p.ir('caja', 'Turno y caja'); const t = await p.txt('.vista-caja'); return [new RegExp('Debe haber en caja\\s*\\$' + monto.replace('.', '\\.')).test(t), t]; };

  await bloque('Descuento de la marca en los cuatro celulares', async () => {
    await gus.ir('catalogo', 'Catálogo'); await gus.click('button[aria-label="Ver artículos de Armazones"]'); await gus.click('.tab-eje:text-is("Marca")'); await gus.click('button[aria-label="Editar Marca Demo"]'); await gus.campo('Descuento que puede ofrecer').fill('15'); await gus.locator('.modal').last().locator('button:text-is("Guardar")').click(); await gus.waitForSelector('.modal', { state: 'detached' }); await todosSinc(...ps);
    for (const p of ps) { await p.ir('venta', 'Mostrador'); await armazon(p); ver('a ' + p.quien + ' le sale el mensaje del 15 %', await hasta(() => p.locator('.promo-msg:has-text("Tiene 15 % de descuento")').isVisible())); await p.foto('desc-' + p.quien); await p.locator('.modal:has(.promo) .btn:text-is("Cancelar")').click(); }
  });
  await bloque('Tarjeta desactivada por el dueño', async () => {
    await gus.ir('ajustes/pagos', 'Formas de pago'); const f = gus.locator('.fila-lista', { hasText: 'Tarjeta' }).first(); await f.locator('.btn:text-is("Desactivar")').click(); await gus.waitForSelector('.fila-lista:has-text("Desactivada")'); await todosSinc(gus, gen, mar); await gen.entrar(); await mar.entrar(); ver('desactivada', true);
  });
  await bloque('Las dos sucursales venden, cada una con su turno', async () => {
    await abrirTurno(gen, '500'); await abrirTurno(mar, '300'); const [a, b] = await Promise.all([vender(gen, 'laura bravo uno', '5500000001', true), vender(mar, 'pedro maryn dos', '5500000002', false)]);
    ver('ya no sale Tarjeta al cobrar', !/Tarjeta/.test(a.formas) && !/Tarjeta/.test(b.formas), a.formas); ver('Gen cobró con descuento $765', /Marca Demo\s*\$765\.00\s*Precio normal \$900\.00\s*Descuento 15 % −\$135\.00/.test(a.ticket), a.ticket); ver('recibo actual: precio normal y ya rebajado', /\$900\.00\s*\$765\.00/.test(a.actual), a.actual); ver('sin descuento, un solo precio', !/765|Descuento/.test(b.actual), b.actual); ver('Mar cobró el precio normal $900', /900\.00/.test(b.ticket) && !/Descuento/.test(b.ticket), b.ticket); await cerrarTodo(gen); await cerrarTodo(mar);
    ver('caja de Bravo $1,265', ...await caja(gen, '1,265.00')); ver('caja de Maryn $1,200', ...await caja(mar, '1,200.00')); await todosSinc(...ps);
    for (const [p, suyo, ajeno] of [[gen, 'Laura', 'Pedro'], [mar, 'Pedro', 'Laura']]) { const c = JSON.stringify([await p.db('todos', 'clientes'), await p.db('todos', 'ventas')]); ver(`${p.quien} solo tiene a su cliente`, c.includes(suyo) && !c.includes(ajeno), c); if (p === gen) { await p.ir('reportes', 'Recibos'); await p.click('.fila-lista:has-text("Laura")'); const r = await p.txt('.modal'); await p.foto('venta-Gen'); ver('en Recibos también sale rebajado', /\$900\.00\s*\$765\.00/.test(r), r); await p.b('Cerrar'); }
      await p.ir('clientes', 'Clientes'); const t = await p.txt('.vista'); ver(`y en pantalla también`, t.includes(suyo) && !t.includes(ajeno), t); }
    for (const p of [gus, eli]) { await p.entrar(); await p.ir('clientes', 'Clientes'); const t = await p.txt('.vista'); ver(p.quien + ' ve a los dos', /Laura/.test(t) && /Pedro/.test(t), t); }
    const e = (await gus.db('todos', 'productos')).find((x) => x.id === 'dem'); ver('se descontó una pieza en cada sucursal', e.stock?.['Plaza Bravo'] === 4 && e.stock?.['Plaza Maryn'] === -1, JSON.stringify(e.stock));
  });
  await bloque('Cierre y siguiente turno', async () => {
    await gen.ir('caja', 'Turno y caja'); await gen.click('.btn:text-is("Cerrar turno y hacer corte")'); await gen.campo('Efectivo que contaste').fill('1265'); await gen.b('Cerrar turno'); await gen.waitForSelector('.modal:has-text("Venta"), .modal:has-text("Corte")', { timeout: 12000 }); const t = await gen.txt('.modal'); ver('el corte cuadra', !/Faltan|Sobran/.test(t), t); await cerrarTodo(gen);
    await abrirTurno(gen, '400'); ver('el siguiente turno empieza solo con su fondo', ...await caja(gen, '400.00')); await vender(gen, 'rosa bravo tres', '5500000003', false); await cerrarTodo(gen); ver('y suma su venta en efectivo', ...await caja(gen, '1,300.00')); await gen.foto('turno2');
  });
  await bloque('Avisos con la app cerrada (administrador y dueño)', async () => {
    for (const [p, extra, titulo] of [[eli, { telefono: '5500000003', enlace: U + '/t/' + 'a'.repeat(32), negocio: 'MX' }, 'Enviar recibo · Rosa'], [gus, { informativo: true }, 'No enviado · Rosa']]) {
      const ctx = p.context(), c1 = await ctx.newCDPSession(p); let reg; c1.on('ServiceWorker.workerRegistrationUpdated', (e) => { reg = e.registrations[0]?.registrationId || reg; }); await c1.send('ServiceWorker.enable'); await hasta(() => Promise.resolve(reg));
      const vacia = await ctx.newPage(), c2 = await ctx.newCDPSession(vacia); await c2.send('ServiceWorker.enable'); await p.goto('about:blank'); // ninguna ventana de la app abierta
      const manda = (d) => c2.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: reg, data: JSON.stringify(d) }), sw = ctx.serviceWorkers()[0], lista = () => sw.evaluate(async () => (await self.registration.getNotifications()).map((n) => [n.title, n.actions.length])), abiertas = await sw.evaluate(async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).length);
      const d = { id: 'cerrada12345', cliente: 'Rosa', folio: 'B-3', total: 90000, sucursal: 'Plaza Bravo', empleado: 'Gen', ...extra }; await manda({ tipo: 'recibo', ...d });
      ver(`${p.quien}: llega «${titulo}» sin ninguna ventana abierta`, abiertas === 0 && await hasta(async () => (await lista()).some(([t, n]) => t === titulo && n === (extra.informativo ? 0 : 1))), JSON.stringify([abiertas, await lista()]));
      if (extra.informativo) { await manda({ tipo: 'recibo-enviado', ...d }); ver('cambia a Enviado', await hasta(async () => (await lista())[0]?.[0] === '✓ Enviado · Rosa')); ver('y se elimina solo', await hasta(async () => (await lista()).length === 0, 9000)); }
      await p.goto(base); await p.waitForSelector('.pin'); await vacia.close();
    }
  });
  await bloque('Pregunta secreta del dueño', async () => {
    await gus.entrar(); await gus.ir('ajustes/empleados', 'Empleados'); await gus.locator('.fila-lista', { hasText: 'Pregunta secreta' }).locator('.btn').click(); await gus.campo('Pregunta').fill('¿Cuál fue mi primera escuela?'); await gus.locator('.modal input[placeholder="Tu respuesta"]').fill('Escuela Benito'); await gus.locator('.modal input[placeholder="Repite la respuesta"]').fill('escuela benito'); await gus.b('Guardar'); await gus.waitForSelector('text=Lista: te sirve si olvidas');
    await gus.reload(); await gus.waitForSelector('.pin'); await gus.click('.pin-olvide'); await gus.click('.modal .btn:has-text("usar mi pregunta secreta")'); const r = gus.locator('.modal input[placeholder="Tu respuesta"]'); await r.fill('otra cosa'); await gus.locator('.modal input[type=password]').fill('9876'); await gus.b('Cambiar PIN'); ver('con otra respuesta no deja', await hasta(() => gus.locator('.toast:has-text("Respuesta incorrecta")').isVisible()));
    await r.fill('ESCUELA BENITO'); await gus.foto('pregunta'); await gus.b('Cambiar PIN'); await gus.waitForSelector('.pin', { state: 'detached' }); ver('con la correcta cambia el PIN y entra', true); await todosSinc(gus, eli, gen);
    PIN.Gus = '9876'; await gus.entrar(); ver('el PIN nuevo sirve', true); await eli.entrar(); await gen.entrar(); ver('los demás siguen entrando con su PIN', true);
    const g = JSON.stringify(await gen.db('todos', 'ajustes')); ver('la pregunta y el código no llegan al celular del vendedor', !/primera escuela|"recuperacion"/.test(g), g.match(/.{40}(primera escuela|"recuperacion").{40}/)?.[0]);
  });
  await bloque('Quitar aparatos viejos hasta dejar tres', async () => {
    const viejo = await cel('Viejo'); ps.push(viejo); await viejo.goto(base + '?perfil=mxoptica'); await viejo.waitForSelector('.btn-cab.usuario, .pin'); const c = await gus.evaluate(async () => (await (await import('/js/servidor.js')).invitar('vendedor', 'Viejo')).codigo); await viejo.evaluate(async ([u, c]) => (await import('/js/servidor.js')).unirse(u, c), [U, c]);
    await gus.ir('venta', 'Mostrador'); await gus.ir('ajustes/servidor', 'Equipos conectados'); for (const n of ['Viejo', 'Mar']) { await gus.click(`button[aria-label="Quitar ${n}"]`); await gus.b('Quitar'); await gus.waitForSelector(`button[aria-label="Quitar ${n}"]`, { state: 'detached' }); }
    const q = (await gus.evaluate(async () => (await (await import('/js/servidor.js')).aparatos()).map((a) => a.nombre))); ver('quedan tres', q.length === 3, q.join()); await gus.foto('tres');
    for (const p of [viejo, mar]) { await p.evaluate(async () => (await import('/js/servidor.js')).pedir('GET', '/yo').catch(() => {})); ver(p.quien + ' ya no entra al servidor', await p.evaluate(() => !localStorage.getItem('interactia_servidor'))); }
    await todosSinc(gen, eli, gus); ver('los tres siguen compartiendo sus datos', (await gus.db('todos', 'ventas')).length === 3 && (await eli.db('todos', 'ventas')).length === 3 && (await gen.db('todos', 'ventas')).length === 2, 'ventas');
  });
}
try {
  await hasta(async () => (await fetch(U + '/estado')).ok, 15000);
  ps = await Promise.all(Object.keys(PIN).map(cel)); const [gus, eli, gen, mar] = ps;
  await Promise.all(ps.map(async (p) => { await p.goto(base + '?perfil=mxoptica'); await p.waitForSelector('.btn-cab.usuario'); await p.evaluate(async () => { await navigator.serviceWorker.ready; await (await import('/js/db.js')).guardarAjuste('avisos_conf', { activo: true, negocio: 'MX' }); }); }));
  await gus.evaluate(async () => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js'); await (await import('/js/respaldo.js')).cargarCatalogoInicial();
    const arm = (await d.todos('categorias')).find((c) => c.nombre === 'Armazones'); arm.ejes.find((e) => e.nombre === 'Marca').valores = ['Marca Demo']; await d.guardar('categorias', arm);
    await d.guardar('productos', { id: 'dem', nombre: 'Marca Demo', precio: 90000, costo: 30000, activo: true, categoriaId: arm.id, tab: 'Marca', ejes: { Marca: 'Marca Demo' }, seguirInventario: false, creado: new Date().toISOString() });
    await d.guardarAjuste('sucursales', [{ id: 's1', nombre: 'Plaza Bravo' }, { id: 's2', nombre: 'Plaza Maryn' }]);
    const l = []; for (const [n, r, pin, s] of [['Gus', 'dueno', '1111', 'todas'], ['Eli', 'administrador', '2222', 'todas'], ['Gen', 'vendedor', '3333', 's1'], ['Mar', 'vendedor', '4444', 's2']]) l.push({ ...(await a.crearEmpleado(l, { nombre: n, rol: r, pin })), sucursal: s }); await a.guardarPersonal(l);
    await (await import('/js/servicios.js')).ajustarExistencia('dem', 'sumar', 5, 'Compra', 'Plaza Bravo');
  });
  await gus.evaluate(async (u) => (await import('/js/servidor.js')).reclamar(u, 'MX', 'Celular de Gus'), U); await gus.sinc();
  for (const [p, r] of [[eli, 'administrador'], [gen, 'vendedor'], [mar, 'vendedor']]) { const c = await gus.evaluate(async ([r, n]) => (await (await import('/js/servidor.js')).invitar(r, n)).codigo, [r, p.quien]); await p.evaluate(async ([u, c]) => (await import('/js/servidor.js')).unirse(u, c), [U, c]); await p.sinc(); }
  await gus.evaluate(async () => { const s = await import('/js/servidor.js'); for (const a of await s.aparatos()) if (a.rol === 'vendedor') await s.sucursalAparato(a.id, a.nombre === 'Gen' ? 's1' : 's2'); });
  await todosSinc(...ps); await Promise.all(ps.map((p) => p.entrar()));
  ver('los cuatro celulares conectados y con avisos', await hasta(async () => (await gus.evaluate(async () => (await (await import('/js/servidor.js')).aparatos()).filter((a) => a.avisos).length)) === 4));

  await (parte === 1 ? parte1 : parte2)(gus, eli, gen, mar);
} catch (e) { fallas++; console.log('ATORADO', e.message, e.stack.split('\n').find((x) => x.includes('e2e-'))); }
const raros = errores.filter((x) => !/^(Mar|Viejo) consola.*(401|404)/.test(x)); if (raros.length) { fallas++; console.log(raros); } // al aparato quitado sí se le niega
console.log(fallas ? `✗ ${fallas} fallas` : 'TODO BIEN');
await browser.close(); web.close(); falso.close(); try { process.kill(-w.pid); } catch { /* */ } rmSync(dir, { recursive: true, force: true }); process.exit(fallas ? 1 : 0);
