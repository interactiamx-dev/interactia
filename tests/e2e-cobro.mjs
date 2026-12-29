// Cobro en celular: orden de formas de pago, transferencia con datos y QR, comas, tabla de meses y cotización a meses.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict';

const FOTOS = process.env.FOTOS; // carpeta opcional para guardar capturas
const srv = await servir(8098), base = 'http://localhost:8098/';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: FOTOS ? 2 : 1, hasTouch: true, isMobile: true, colorScheme: 'dark', serviceWorkers: 'block' });
const page = await ctx.newPage(); page.setDefaultTimeout(8000);
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
const paso = (t) => console.log('✓', t);
const foto = async (n) => { if (FOTOS) { await page.waitForTimeout(350); await page.screenshot({ path: `${FOTOS}/${n}.png` }); } };
const CLABE = '002010077777777771';
try {
  await page.goto(base + '?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  await page.evaluate(async () => {
    const d = await import('/js/db.js');
    await d.guardar('categorias', { id: 'cArm', nombre: 'Accesorios', orden: 1 });
    await d.guardar('productos', { id: 'a1', nombre: 'Estuche QA', precio: 269120, costo: 0, activo: true, categoriaId: 'cArm', creado: new Date().toISOString() });
    // Transferencia primero a propósito: Cobro debe empezar en Efectivo de todos modos
    await d.guardarAjuste('formas_pago', [{ id: 'tr', nombre: 'Transferencia BBVA', activo: true }, { id: 'mp', nombre: 'Tarjeta MP', activo: true }, { id: 'ef', nombre: 'Efectivo', da_cambio: true, activo: true }]);
  });
  await page.goto(base + '#ajustes/pagos'); await page.reload(); await page.waitForSelector('.reordenable');

  // datos de la cuenta
  await page.click('.vista-cab .btn:has-text("Agregar")');
  assert.equal(await page.locator('.tr-form').isVisible(), false);
  await page.locator('.modal input[type=text]').first().fill('Transferencia X'); assert.equal(await page.locator('.tr-form').isVisible(), true);
  await page.click('.modal [aria-label="Cerrar"]');
  await page.locator('[data-id="tr"] button').first().click();
  const c = (t) => page.locator('.tr-form label', { hasText: t }).locator('input');
  await c('Banco').fill('BBVA'); await c('A nombre de').fill('Óptica de Prueba');
  await c('CLABE').fill('002010077777777772'); await page.click('.modal-acciones .primario');
  await page.waitForSelector('.toast:has-text("CLABE no es correcta")');
  await c('CLABE').fill(CLABE); assert.equal(await c('CLABE').inputValue(), '002 010 077 777 777 771');
  await foto('1-config'); await page.click('.modal-acciones .primario'); await page.waitForSelector('.modal', { state: 'detached' });
  await page.waitForSelector('[data-id="tr"]:has-text("Con datos de cuenta")');
  assert.match(await page.locator('[data-id="tr"]').innerText(), /Con datos de cuenta/);
  paso('formas de pago: "transferencia" pide los datos de la cuenta y avisa si la CLABE está mal');

  // dejar pulsado con el dedo y mover: Tarjeta MP pasa arriba
  const orden = () => page.locator('.reordenable [data-id]').evaluateAll((l) => l.map((x) => x.dataset.id));
  const cdp = await ctx.newCDPSession(page);
  const dedo = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const mp = await page.locator('[data-id="mp"] .crece').boundingBox(), tr = await page.locator('[data-id="tr"]').boundingBox();
  const x = mp.x + 20; let y = mp.y + mp.height / 2;
  await dedo('touchStart', x, y); await page.waitForTimeout(450);
  assert.equal(await page.locator('.arrastrando').count(), 1);
  while (y > tr.y + 4) { y -= 8; await dedo('touchMove', x, y); } await foto('2-orden'); await dedo('touchEnd');
  await page.waitForSelector('.toast:has-text("Orden guardado")');
  assert.deepEqual(await orden(), ['mp', 'tr', 'ef']);
  await page.reload(); await page.waitForSelector('.reordenable'); assert.deepEqual(await orden(), ['mp', 'tr', 'ef']);
  paso('dejar pulsada una forma de pago la mueve, y el orden queda guardado');

  // Cobro
  await page.goto(base + '#venta'); await page.reload();
  await page.click('.cat-fila:has-text("Accesorios")'); await page.click('.prod:has-text("Estuche QA")'); await page.click('.barra-ticket');
  const aCobro = async () => { await page.click('.modal-acciones .btn.primario:has-text("Cobrar")'); await page.waitForSelector('.cobro2'); };
  await page.click('.btn.enorme:has-text("Cobrar")'); await page.waitForSelector('.recibo-actual'); await aCobro();
  const sel = page.locator('.cobro2 select').first(), imps = page.locator('.cobro2 input[aria-label="Importe"]');
  assert.equal(await sel.inputValue(), 'ef');
  assert.deepEqual(await sel.locator('option').allInnerTexts(), ['Tarjeta MP', 'Transferencia BBVA', 'Efectivo']);
  assert.equal(await imps.first().inputValue(), '2,691.20');
  paso('Cobro empieza en Efectivo, respeta el orden de Configuración y los importes llevan comas');

  await sel.selectOption('tr'); await page.waitForSelector('.transferencia');
  const t = await page.locator('.transferencia').innerText();
  for (const r of [/\$2,691\.20/, /002 010 077 777 777 771/, /BBVA/, /Óptica de Prueba/]) assert.match(t, r);
  assert.equal(await page.locator('.tr-qr img').evaluate((i) => i.complete && i.naturalWidth > 100), true);
  // El QR trae únicamente los 18 números de la CLABE
  assert.ok(await page.evaluate(async (c) => (await import('/js/transferencia.js')).imagenQR(c) === document.querySelector('.tr-qr img').src, CLABE));
  await foto('3-transferencia'); await page.click('.modal-acciones .btn:text-is("Listo")');
  await page.click('.ver-cuenta'); await page.waitForSelector('.transferencia'); await page.click('.modal-acciones .btn:text-is("Listo")');
  paso('Transferencia: ventana con cantidad, CLABE en grande y QR; se puede volver a abrir');

  await page.click('.cobro-botones .btn:text-is("Dividir")');
  await imps.first().click(); await imps.first().press('Control+a'); await imps.first().pressSequentially('1500.5');
  assert.equal(await imps.first().inputValue(), '1,500.5'); await imps.first().blur(); assert.equal(await imps.first().inputValue(), '1,500.50');
  assert.equal(await imps.nth(1).inputValue(), '1,190.70');
  await sel.selectOption('mp'); await page.click('.meses-tit'); await page.waitForSelector('.plazos-lista'); await foto('4-tabla');
  const tabla = page.locator('.modal-fondo').last();
  assert.match(await tabla.innerText(), /1,658\.02/); // 1500.50 / (1 − 9.5 %) hacia arriba
  await tabla.locator('.plazo-op:has-text("6 meses")').click(); await tabla.locator('.modal-acciones .primario').click();
  await page.waitForSelector('.mes-op.on:text-is("6")'); await foto('5-cobro');
  paso('el icono de Pago a meses abre la tabla de comisiones y aplica el plazo a ese pago');
  const letra = (q) => page.locator(q).first().evaluate((e) => { const c = getComputedStyle(e); return [c.fontSize, c.fontWeight]; });
  const arriba = '.cobro2 > .ra-sub.grande strong', term = '.meses-det .terminal strong';
  assert.deepEqual(await letra(arriba), [(await letra(term))[0], '400']); assert.equal((await letra(term))[1], '700');
  await page.click('.mes-op:text-is("1 pago")'); assert.equal((await letra(arriba))[1], '700'); await page.click('.mes-op:text-is("6")');
  paso('a meses resalta "Cobrar en la terminal"; en 1 pago vuelve a resaltar "Por cobrar"');
  const det = await page.locator('.meses-det').innerText(); assert.match(det, /6 pagos mensuales de \$287\.39/); assert.doesNotMatch(det, /comisión/);
  assert.equal(await page.locator('.cobro2:has-text("Ver tabla"), .cobro2:has-text("Quitar este pago")').count(), 0);
  await page.click('[aria-label="Agregar otra forma de pago"]'); assert.equal(await page.locator('.quitar-pago').count(), 3);
  await page.click('[aria-label="Quitar Pago 3"]'); assert.equal(await imps.count(), 2);
  await imps.first().fill('1500.50'); await imps.first().blur();
  paso('la papelera quita el pago; la mensualidad sale sin hablar de comisión');
  await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")'); await page.waitForSelector('.modal:has-text("Venta registrada")');
  const v = await page.evaluate(async () => (await (await import('/js/db.js')).todos('ventas'))[0]);
  assert.equal(v.total, v.pagos.reduce((a, p) => a + p.monto, 0)); assert.equal(v.total - v.recargo, 269120);
  paso('con comas en los importes la venta guarda las cantidades correctas');

  // Cotización a meses (ticket y texto)
  await page.click('.modal .btn.primario:has-text("Compartir")').catch(() => {});
  await page.goto(base + '#venta'); await page.reload();
  await page.click('.cat-fila:has-text("Accesorios")'); await page.click('.prod:has-text("Estuche QA")'); await page.click('.barra-ticket');
  await page.click('.btn:visible:has-text("🧾 Cotizaciones")'); await page.click('.modal-acciones .btn:has-text("Guardar ticket como cotización")');
  await page.waitForSelector('.modal:has-text("O PÁGALO A MESES")');
  const r = await page.evaluate(async () => {
    const [{ cargarConfig }, s, k] = await Promise.all([import('/js/config.js'), import('/js/servicios.js'), import('/js/ticket.js')]);
    const cfg = await cargarConfig();
    const v = s.cotizacionComoRecibo(cfg, (await (await import('/js/db.js')).todos('cuentas')).find((x) => x.tipo === 'cotizacion'));
    const n = k.ticketNodo(v, cfg); const z = document.createElement('div'); z.id = 'zcot'; z.className = 'modal-cuerpo'; z.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:auto;background:#fff;padding:12px'; z.append(n); document.body.append(z);
    return { nodo: n.innerText, texto: k.textoRecibo(v, cfg), opciones: v.opcionesMeses };
  });
  assert.deepEqual(r.opciones.map((o) => o.meses), [3, 6, 9, 12]); assert.equal(r.opciones[3].total, 332288);
  for (const x2 of [r.nodo, r.texto]) assert.match(x2, /3,322\.88/);
  await foto('6-cotizacion');
  paso('la cotización muestra las mensualidades a 3, 6, 9 y 12 meses');
  assert.deepEqual(errores, []);
  console.log('\nTODO BIEN (cobro)');
} catch (e) {
  console.error('\n✗ FALLÓ:', e.message, errores); await page.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/fallo2.png' }).catch(() => {}); process.exitCode = 1;
} finally { await browser.close(); srv.close(); }
