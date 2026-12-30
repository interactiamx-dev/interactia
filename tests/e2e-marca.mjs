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
  // Descuento que el vendedor puede ofrecer
  await page.evaluate(() => { location.hash = 'catalogo'; }); await page.click('button[aria-label="Ver artículos de Armazones"]'); await page.click('.tab-eje:text-is("Marca")'); await page.click('button[aria-label="Editar Marca Uno"]');
  const e = page.locator('.modal:has(h2:text-is("Editar artículo"))'), pct = e.locator('label.campo', { hasText: 'Descuento que puede ofrecer' }).locator('input');
  await pct.fill('95'); await e.locator('button:text-is("Guardar")').click(); await page.waitForSelector('.toast.error:has-text("0 a 90")'); await pct.fill('15'); await page.waitForSelector('.toast', { state: 'detached' }); await foto('promo-1-catalogo'); await e.locator('button:text-is("Guardar")').click(); await e.waitFor({ state: 'detached' });
  paso('en Catálogo se pone el porcentaje de descuento');
  const total = async (t) => { await page.waitForFunction((t) => document.querySelector('.barra-ticket strong')?.textContent === t, t); };
  const tocar = () => page.click('.prod:has-text("Marca Uno")'), mp = page.locator('.modal:has(.promo)'), cas = mp.locator('input[type=checkbox]'), agrega = (x) => mp.locator(`.modal-acciones .btn:text-is("${x}")`).click();
  await page.evaluate(() => { location.hash = 'venta'; }); await page.click('.cat-fila:has-text("Armazones")'); await page.click('.tab-eje:text-is("Marca")'); await page.click('.modal button:has-text("Marca Uno")');
  await tocar(); await page.waitForSelector('.promo-msg:has-text("Tiene 15 % de descuento")'); assert.equal(await cas.isChecked(), false); assert.match(await mp.innerText(), /Precio normal\s*\$900\.00\s*Con descuento\s*\$765\.00 \(ahorra \$135\.00\)[^]*Se cobra\s*\$900\.00/); await foto('promo-2-mensaje');
  await agrega('Cancelar'); assert.equal(await page.locator('.prod.elegido').count(), 0);
  await tocar(); await agrega('Agregar'); await total('$900.00'); await tocar(); await page.waitForFunction(() => !document.querySelector('.prod.elegido'));
  await tocar(); await cas.check(); assert.match(await mp.innerText(), /Se cobra\s*\$765\.00/); await foto('promo-3-aplicado'); await agrega('Agregar'); await total('$765.00');
  const boton = async (re) => { await page.waitForFunction((r) => new RegExp(r).test(document.querySelector('.prod.elegido .prod-precio')?.innerText), re.source); }; await boton(/^\$900\.00\s*\$765\.00$/); await foto('promo-5-mostrador');
  paso('al tocar el armazón sale el mensaje; sin casilla se cobra normal y con casilla baja');
  await page.click('.barra-ticket'); await page.waitForSelector('.tk-l:has-text("Descuento 15 % −$135.00")'); assert.match(await page.innerText('.tk-l-total'), /^\$900\.00\s*\$765\.00$/); assert.equal(await page.innerText('.tk-l-total s'), '$900.00'); await foto('promo-4-recibo');
  await page.click('.tk-l-info'); const el = page.locator('.modal .promo-casilla input'); assert.equal(await el.isChecked(), true); await el.uncheck(); await page.click('.modal button:text-is("Guardar")'); await total('$900.00'); await boton(/^\$900\.00$/);
  await page.click('.tk-l-info'); await el.check(); await page.click('.modal button:text-is("Guardar")'); await total('$765.00'); await boton(/^\$900\.00\s*\$765\.00$/);
  paso('en el recibo se puede poner o quitar después');
  const v = await page.evaluate(async () => {
    const [d, c, s, t, k] = await Promise.all(['db', 'config', 'servicios', 'ticket', 'calc'].map((m) => import(`/js/${m}.js`))), cfg = await c.cargarConfig(), car = await d.ajuste('carrito');
    const cot = t.textoRecibo(s.cotizacionComoRecibo(cfg, { ...car, folioCot: 1, fecha: new Date().toISOString() }), cfg), ven = await s.registrarVenta(cfg, car, [{ metodo: 'efectivo', monto: 76500 }], null);
    return { cot, texto: t.textoRecibo(ven, cfg), nodo: t.ticketNodo(ven, cfg).innerText || t.ticketNodo(ven, cfg).textContent, total: ven.total, l: ven.lineas[0], r: k.resumirVentas([ven]) };
  });
  assert.deepEqual([v.total, v.l.promo, v.l.neto, v.r.descuentos, v.r.regalos, v.r.netas, v.r.utilidad], [76500, 15, 76500, 13500, 0, 76500, 46500]); for (const x of [v.cot, v.texto, v.nodo]) assert.match(x, /Marca Uno\s*\$765\.00\s*Precio normal \$900\.00\s*Descuento 15 % −\$135\.00/); // el renglón ya sale rebajado
  paso('ticket, cotización y utilidad usan el precio con descuento');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (marca)');
} catch (e) { await foto('marca-falla'); console.error('\n✗ FALLÓ:', e.message, errores); process.exitCode = 1; } finally { await browser.close(); srv.close(); }
