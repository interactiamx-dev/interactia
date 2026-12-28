// Gesto de regresar: un paso a la vez, sin salirse de la app ni perder el recibo.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict';
const srv = await servir(8101), browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
const page = await ctx.newPage(); page.setDefaultTimeout(8000);
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
const paso = (t) => console.log('✓', t), atras = async () => { await page.evaluate(() => history.back()); await page.waitForTimeout(250); };
const foto = async (n) => { if (process.env.FOTOS) await page.screenshot({ path: `${process.env.FOTOS}/${n}.png` }); };
const hay = (s) => page.locator(s).isVisible(), hash = () => page.evaluate(() => location.hash);
try {
  await page.goto('http://localhost:8101/?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  await page.evaluate(async () => { const d = await import('/js/db.js'); await d.guardar('categorias', { id: 'k', nombre: 'Accesorios X', orden: 0 });
    for (const [i, n] of ['Estuche', 'Paño'].entries()) await d.guardar('productos', { id: 'p' + i, nombre: n, categoriaId: 'k', precio: 10000, activo: true, orden: i }); });
  await page.reload(); await page.click('.cat-fila:has-text("Accesorios X")'); await page.click('text=Estuche'); await foto('atras-1');
  assert.ok((await page.locator('.mostrador-cab .volver').boundingBox()).height >= 50);
  await page.click('.barra-ticket'); await page.waitForSelector('.tk-cab .volver'); await foto('atras-2');
  await page.click('.tk-l-info'); assert.equal(await page.locator('.modal input[type=text]').getAttribute('placeholder'), 'Ej. color, de pasta o de metal…'); await foto('nota'); await atras();
  // Con cliente, el nombre completo cabe y el botón de regresar se encoge
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(async () => { const d = await import('/js/db.js'); await d.guardarAjuste('carrito', { ...(await d.ajuste('carrito')), clienteNombre: 'Fernando Prueba Hernández Villanueva' }); });
  await page.reload(); await page.click('.barra-ticket'); await page.waitForSelector('.tk-cab.con-cliente');
  const n = page.locator('.tk-cliente'); assert.ok(await n.evaluate((e) => e.scrollWidth <= e.clientWidth)); assert.match(await n.innerText(), /Villanueva/);
  assert.ok((await page.locator('.tk-cab .volver').boundingBox()).width < (await n.boundingBox()).width); await foto('cliente');
  await page.click('.tk-cab .volver'); await page.click('.cat-fila:has-text("Accesorios X")'); await page.click('.barra-ticket');
  await page.click('.btn-cab.usuario'); await page.waitForSelector('.modal-fondo');
  // cuatro regresos seguidos, sin tocar la pantalla entre uno y otro
  await atras(); assert.equal(await page.locator('.modal-fondo').count(), 0); assert.ok(await hay('.tk-cab .volver'));
  await atras(); assert.equal(await hay('.tk-cab .volver'), false); assert.ok(await hay('.mostrador-cab .volver'));
  await atras(); assert.ok(await hay('.mostrador-cab h1')); assert.match(await page.locator('.barra-ticket').innerText(), /\(1\)/);
  paso('ventana → recibo → productos → Mostrador, y el recibo se conserva');
  await atras(); assert.ok(await hay('.toast:has-text("Regresa otra vez para salir")')); assert.equal(await page.evaluate(() => history.state.g), 0);
  paso('en el Mostrador avisa antes de salir');
  await page.click('.btn-menu'); await atras(); assert.equal(await hay('.menu'), false); assert.ok(await hay('.mostrador-cab h1'));
  await page.evaluate(() => { location.hash = 'ajustes'; }); await page.click('.fila-lista:has-text("Respaldo")'); await page.waitForSelector('h1:text-is("Respaldo")'); await foto('atras-3');
  await atras(); await page.waitForSelector('h1:text-is("Configuración")'); assert.equal(await hash(), '#ajustes');
  await atras(); await page.waitForSelector('.mostrador-cab h1'); assert.equal(await hash(), '#venta');
  paso('Respaldo → Configuración → Mostrador, y cierra el menú');
  await page.evaluate(() => { location.hash = 'reportes'; }); await page.waitForSelector('h1:text-is("Reportes")'); await foto('atras-4');
  await page.reload(); await page.waitForSelector('h1:text-is("Reportes")'); await page.click('h1'); await atras(); await page.waitForSelector('.mostrador-cab h1');
  await page.evaluate(() => { location.hash = 'reportes'; }); await page.click('button:text-is("← Mostrador")'); await page.waitForSelector('.mostrador-cab h1');
  paso('Reportes → Mostrador con el gesto y con el botón');
  await page.evaluate(async () => { const a = await import('/js/acceso.js'); await a.guardarPersonal([await a.crearEmpleado([], { nombre: 'Gus', rol: 'dueno', pin: '1111' })]); });
  await page.reload(); await page.waitForSelector('.pin'); await atras(); assert.ok(await hay('.pin'));
  paso('el gesto no se salta el PIN');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (atras)');
} catch (e) { await foto('atras-falla'); console.error('\n✗ FALLÓ:', e.message, errores); process.exitCode = 1; } finally { await browser.close(); srv.close(); }
