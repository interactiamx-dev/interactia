// Artículo de regalo: casilla en el catálogo, pregunta al vender, ticket, cotización y anticipo.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict'; import { writeFileSync } from 'node:fs';
const srv = await servir(8094), base = 'http://localhost:8094/', browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 }); page.setDefaultTimeout(8000);
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
const paso = (t) => console.log('✓', t), foto = (n) => (process.env.FOTOS ? page.screenshot({ path: `${process.env.FOTOS}/regalo-${n}.png` }) : null);
try {
  await page.goto(base + '?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  await page.evaluate(async () => {
    const d = await import('/js/db.js');
    await d.guardar('clientes', { id: 'c1', nombre: 'Ale Prueba', telefono: '2290000000', graduacion: { od: { esf: -1 }, oi: { esf: -1 } } });
    await d.guardar('categorias', { id: 'k', nombre: 'Accesorios', orden: 1 });
    await d.guardar('productos', { id: 'a', nombre: 'Estuche', precio: 80000, costo: 10000, activo: true, categoriaId: 'k' });
    await d.guardar('productos', { id: 'b', nombre: 'Paño', precio: 58000, costo: 0, activo: true, categoriaId: 'k' });
  });
  await page.goto(base + '#catalogo'); await page.reload(); await page.fill('.vista input[type=search]', 'Estuche'); await page.click('button[aria-label="Editar Estuche"]');
  await page.click('.modal label:has-text("Se puede dar de regalo")'); await foto('catalogo'); await page.click('.modal .btn:text-is("Guardar")'); await page.waitForSelector('.modal', { state: 'detached' });
  paso('el catálogo tiene la casilla "Se puede dar de regalo"');

  await page.goto(base + '#venta'); await page.click('.cat-fila:has-text("Accesorios")'); await page.click('.prod:has-text("Estuche")');
  await page.waitForSelector('.modal:has-text("¿Estuche de regalo?")'); await page.click('.modal .tab-eje:text-is("Sí")');
  await page.click('.prod:has-text("Paño")'); assert.equal(await page.locator('.modal').count(), 0);
  assert.match(await page.locator('.barra-ticket').innerText(), /\$580\.00/);
  paso('pregunta solo en el artículo marcado y el total no cobra el regalo');

  await page.click('.barra-ticket'); const tk = await page.locator('.venta-ticket').innerText();
  assert.match(tk, /Estuche de regalo −\$800\.00/); assert.doesNotMatch(tk, /Descuento\s*\(?.*−\$800/);
  await page.click('.btn:has-text("Cliente")'); await page.click('.fila-btn:has-text("Ale Prueba")'); await page.click('.btn.enorme:has-text("Cobrar")'); await page.waitForSelector('.recibo-actual');
  await foto('recibo'); assert.match(await page.locator('.ra-lineas').innerText(), /\$800\.00[\s\S]*\$580\.00/); assert.match(await page.locator('.ra-total').first().innerText(), /\$580\.00/);
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar")'); await page.waitForSelector('.cobro2'); await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")'); await page.waitForSelector('.modal:has-text("Venta registrada")');
  await foto('ticket'); const t = await page.locator('.ticket').innerText();
  assert.match(t, /Estuche\s+\$800\.00[\s\S]*Estuche de regalo\s+−\$800\.00[\s\S]*Subtotal\s+\$580\.00[\s\S]*TOTAL\s+\$580\.00/); assert.doesNotMatch(t, /Descuento/);
  const v = await page.evaluate(async () => (await (await import('/js/db.js')).todos('ventas'))[0]);
  assert.deepEqual([v.total, v.regalos, v.descuento, v.lineas[0].regalo, v.lineas[0].neto], [58000, 80000, 80000, true, 0]);
  if (process.env.FOTOS) writeFileSync(process.env.FOTOS + '/regalo-imagen.png', Buffer.from(await page.evaluate(async () => { const b = await (await import('/js/ticket.js')).ticketImagen(document.querySelector('.ticket')); return await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.readAsDataURL(b); }); }), 'base64'));
  paso('el ticket muestra el precio, la frase de regalo restándolo y el total correcto');
  // Armazones → Línea: pregunta con dos botones, sin haber marcado nada en el catálogo (celular del vendedor)
  await page.evaluate(async () => {
    const d = await import('/js/db.js'), c = { id: 'arm', nombre: 'Armazones', orden: 2, ejes: [{ nombre: 'Línea', valores: [] }, { nombre: 'Marca', valores: [] }] };
    await d.guardar('categorias', c);
    await d.guardar('productos', { id: 'l1', nombre: 'Armazón', precio: 50000, costo: 0, activo: true, categoriaId: c.id, tab: 'Línea' });
    await d.guardar('productos', { id: 'm1', nombre: 'Armazón de marca', precio: 90000, costo: 0, activo: true, categoriaId: c.id, tab: 'Marca' });
  });
  await page.goto(base + '#venta'); await page.reload(); await page.click('.cat-fila:has-text("Armazones")'); await page.click('.tab-eje:text-is("Línea")');
  await page.waitForSelector('.modal:has-text("¿Armazón de regalo?")'); assert.deepEqual(await page.locator('.modal .tab-eje').allInnerTexts(), ['Sí', 'No']); await foto('pregunta');
  await page.click('.modal .tab-eje:text-is("Sí")'); await page.click('.prod:has-text("$500.00")'); assert.equal(await page.locator('.modal').count(), 0);
  assert.match(await page.locator('.barra-ticket').innerText(), /\$0\.00/);
  await page.click('button:has-text("← Mostrador")'); await page.click('.cat-fila:has-text("Armazones")'); await page.click('.tab-eje:text-is("Línea")'); await page.click('.modal .tab-eje:text-is("No")');
  await page.click('.prod:has-text("$500.00")'); assert.match(await page.locator('.barra-ticket').innerText(), /\$500\.00/);
  await page.click('button:has-text("← Mostrador")'); await page.click('.cat-fila:has-text("Armazones")'); await page.click('.tab-eje:text-is("Marca")'); assert.equal(await page.locator('.modal').count(), 0);
  paso('Línea pregunta antes de elegir (Sí / No); Marca no pregunta');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (regalo)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message, errores); await foto('falla'); process.exitCode = 1; }
finally { await browser.close(); srv.close(); }
