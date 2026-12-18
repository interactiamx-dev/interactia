// Recorrido completo en un navegador real: crear producto, vender, inventario, reporte, respaldo y modo sin internet.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const srv = await servir(8099);
const base = 'http://localhost:8099/';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
const page = await ctx.newPage();
const errores = [];
page.on('pageerror', (e) => errores.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
const paso = (t) => console.log('✓', t);

try {
  await page.goto(base);
  await page.waitForSelector('.venta');
  paso('la aplicación abre en Venta');

  // Datos de ejemplo
  await page.click('a[href="#ajustes"]');
  await page.click('text=Cargar datos de ejemplo');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.toast.ok');
  paso('datos de ejemplo cargados');

  // Producto nuevo con control de existencias
  await page.click('a[href="#catalogo"]');
  await page.click('text=+ Nuevo producto');
  const campo = (et) => page.locator('.modal label.campo', { hasText: et }).locator('input,select,textarea').first();
  await campo('Nombre').fill('Marco de prueba');
  await campo('Precio de venta').fill('100');
  await campo('Costo').fill('40');
  await page.locator('.modal label', { hasText: 'Llevar control de existencias' }).locator('input').check();
  await campo('Existencia inicial').fill('5');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.fila-lista:has-text("Marco de prueba")');
  paso('producto creado en catálogo');

  // Venta en efectivo con descuento
  await page.click('a[href="#venta"]');
  await page.click('.prod:has-text("Marco de prueba")');
  await page.click('.prod:has-text("Marco de prueba")');
  await page.click('.prod:has-text("Café americano")');
  assert.match(await page.locator('.tk-pie .tot.grande').innerText(), /235\.00/);
  await page.click('text=％ Descuento');
  await page.click('.modal .btn:has-text("10 %")');
  assert.match(await page.locator('.tk-pie .tot.grande').innerText(), /211\.50/);
  paso('ticket con descuento: $235.00 − 10 % = $211.50');
  await page.click('.btn.enorme:has-text("Cobrar")');
  await page.click('.cobro .btn:has-text("Recibí")>> nth=-1').catch(() => {});
  await page.locator('.pago-fila input').fill('300');
  await page.locator('.pago-fila input').dispatchEvent('change');
  assert.match(await page.locator('.cobro-resumen').innerText(), /88\.50/);
  await page.click('.modal-acciones .btn.primario:has-text("Confirmar pago")');
  await page.waitForSelector('text=Venta registrada');
  assert.match(await page.locator('.modal').innerText(), /Recibo #1/);
  await page.click('text=Nueva venta');
  paso('cobro en efectivo con cambio $88.50, recibo #1');

  // Inventario descontado
  await page.click('a[href="#inventario"]');
  await page.waitForSelector('.fila-lista:has-text("Marco de prueba")');
  assert.match(await page.locator('.fila-lista:has-text("Marco de prueba")').innerText(), /\b3\b/);
  paso('inventario bajó de 5 a 3');
  await page.locator('.fila-lista:has-text("Marco de prueba") >> text=Ajustar').click();
  await page.locator('.modal input[type=number]').fill('10');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.toast.ok');
  await page.click('text=Historial');
  assert.match(await page.locator('.lista').innerText(), /Marco de prueba/);
  paso('ajuste de inventario e historial');

  // Reporte
  await page.click('a[href="#reportes"]');
  await page.waitForSelector('.tarjeta.destacada');
  assert.match(await page.locator('.tarjeta.destacada').innerText(), /211\.50|235\.00/);
  const netas = await page.locator('.tarjeta.destacada strong').innerText();
  paso('reporte de hoy: ventas netas ' + netas);

  // Reembolso devuelve stock
  await page.click('.fila-lista:has-text("Recibo #1")');
  await page.click('.modal-acciones >> text=Reembolsar');
  await page.click('.modal-acciones >> text=Reembolsar >> nth=-1').catch(() => {});
  await page.waitForSelector('.toast.ok');
  paso('reembolso hecho');

  // Respaldo
  await page.click('a[href="#ajustes"]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Exportar respaldo')]);
  const ruta = '/tmp/claude-0/s/206654790104/scratchpad/respaldo-prueba.json';
  await dl.saveAs(ruta);
  const resp = JSON.parse(await readFile(ruta, 'utf8'));
  assert.equal(resp.app, 'interactia');
  assert.equal(resp.datos.ventas.length, 1);
  assert.equal(resp.datos.ventas[0].estado, 'reembolsada');
  paso('respaldo exportado con ' + resp.datos.productos.length + ' productos y 1 venta');

  // Sin internet
  await page.waitForTimeout(1500);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1000);
  await ctx.setOffline(true);
  await page.reload();
  await page.click('a[href="#venta"]');
  await page.waitForSelector('.venta');
  assert.match(await page.locator('.red').innerText(), /Sin internet/);
  await page.click('.prod:has-text("Café americano")');
  await page.click('.btn.enorme:has-text("Cobrar")');
  await page.click('.modal-acciones .btn.primario:has-text("Confirmar pago")');
  await page.waitForSelector('text=Venta registrada');
  assert.match(await page.locator('.modal').innerText(), /Recibo #2/);
  paso('modo sin internet: la app recarga y vende (recibo #2)');
  await ctx.setOffline(false);

  // Celular
  const movil = await browser.newPage({ viewport: { width: 390, height: 780 } });
  await movil.goto(base);
  await movil.waitForSelector('.barra-ticket');
  await movil.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/movil.png' });
  paso('vista de celular carga');
  await page.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/escritorio.png' });

  assert.deepEqual(errores.filter((e) => !/net::ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e)), []);
  paso('sin errores en consola');
  console.log('\nTODO BIEN');
} catch (e) {
  console.error('\n✗ FALLÓ:', e.message);
  await page.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/fallo.png' }).catch(() => {});
  console.error('errores consola:', errores);
  process.exitCode = 1;
} finally { await browser.close(); srv.close(); }
