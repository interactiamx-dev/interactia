// Una marca nueva sale como fila en el Catálogo para ponerle precio y costo, y después se vende en el Mostrador.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict';
const srv = await servir(8102), browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
const page = await ctx.newPage(); page.setDefaultTimeout(8000);
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
const paso = (t) => console.log('✓', t);
const foto = async (n) => { if (process.env.FOTOS) await page.screenshot({ path: `${process.env.FOTOS}/${n}.png` }); };
try {
  await page.goto('http://localhost:8102/?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  await page.evaluate(async () => { const d = await import('/js/db.js'); await d.guardar('categorias', { id: 'arm', nombre: 'Armazones', color: '#007D90', orden: 0, ejes: [{ nombre: 'Línea', valores: [] }, { nombre: 'Marca', valores: [] }] }); });
  await page.evaluate(() => { location.hash = 'catalogo'; });
  await page.click('button[aria-label="Ver artículos de Armazones"]');
  await page.click('.tab-eje:text-is("Marca")');
  await page.click('button[aria-label="Editar Marca"]');
  await page.fill('.modal textarea', 'Marca Uno'); await page.click('.modal button:text-is("Guardar")');
  await page.waitForSelector('.fila-pend:has-text("Marca Uno")'); await foto('marca-1');
  assert.equal(await page.locator('.ejes .chip-var').count(), 0);
  paso('la marca nueva sale como fila "Falta precio y costo"');
  await page.click('.fila-pend .fila-btn');
  const m = page.locator('.modal:has(h2:text-is("Nuevo artículo"))'), campo = (t) => m.locator('label.campo').filter({ has: page.locator('span', { hasText: t }) }).locator('input,select').first();
  assert.equal(await campo('Nombre').inputValue(), 'Marca Uno'); assert.equal(await campo('Marca').inputValue(), 'Marca Uno'); assert.equal(await campo('Botón de la categoría').inputValue(), 'Marca');
  await campo('Precio de venta (MXN)').fill('900'); await campo('Costo interno opcional (MXN)').fill('300');
  await m.locator('button:text-is("Guardar")').click();
  await page.waitForSelector('.fila-art:has-text("Marca Uno")'); assert.equal(await page.locator('.fila-pend').count(), 0); await foto('marca-2');
  paso('con precio y costo queda como los demás artículos');
  await page.evaluate(() => { location.hash = 'venta'; });
  await page.click('.cat-fila:has-text("Armazones")'); await page.click('.tab-eje:text-is("Marca")'); await page.click('.modal button:has-text("Marca Uno")');
  await page.waitForSelector('text=$900.00');
  paso('en el Mostrador: Armazones → Marca → Marca Uno');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (marca)');
} catch (e) { await foto('marca-falla'); console.error('\n✗ FALLÓ:', e.message, errores); process.exitCode = 1; } finally { await browser.close(); srv.close(); }
