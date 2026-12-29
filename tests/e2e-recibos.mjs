// Recibos: solo la lista (con el nombre del cliente), la venta completa con el historial, el ticket aparte y quién puede reembolsar.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict';
const srv = await servir(8103), browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
const page = await ctx.newPage(); page.setDefaultTimeout(8000);
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
const paso = (t) => console.log('✓', t);
const foto = async (n) => { if (process.env.FOTOS) await page.screenshot({ path: `${process.env.FOTOS}/${n}.png` }); };
const entrar = async (pin) => { await page.evaluate(() => { location.hash = 'venta'; }); await page.reload(); await page.waitForSelector('.pin'); for (const n of pin) await page.click(`.pin-teclado button[aria-label="${n}"]`); await page.waitForSelector('.pin', { state: 'detached' }); await page.waitForSelector('.mostrador-cab h1'); };
const ir = async (id, h1) => { await page.evaluate((x) => { location.hash = x; }, id); await page.waitForSelector(`h1:text-is("${h1}")`); };
const boton = (t) => page.locator('.modal').last().locator(`.modal-acciones .btn:text-is("${t}")`).click();
const recibos = () => page.locator('.vista .fila-lista').allInnerTexts();
try {
  await page.goto('http://localhost:8103/?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  await page.evaluate(async () => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js'), hace = (n) => new Date(Date.now() - n * 864e5).toISOString();
    await d.guardarAjuste('sucursales', [{ id: 's1', nombre: 'Plaza Bravo' }, { id: 's2', nombre: 'Plaza Maryn' }]);
    await d.guardar('clientes', { id: 'c1', nombre: 'María Prueba López Hernández', telefono: '2290000000', edad: 41, sucursal: 'Plaza Bravo', creado: hace(400), graduacion: { fecha: hace(200), od: { esf: -1.25, cil: -0.5, eje: 90 }, oi: { esf: -1, cil: 0, eje: 0 } } });
    const v = (id, folio, dias, s, x = {}) => d.guardar('ventas', { id, folio, fecha: hace(dias), estado: 'completada', lineas: [{ nombre: 'Armazón de prueba', cantidad: 1, precio: 90000, subtotal: 90000, neto: 90000, costo: 0, nota: 'Color negro, pasta' }, { nombre: 'Mica monofocal', cantidad: 1, precio: 60000, subtotal: 60000, neto: 60000, costo: 0 }], impuestos: [{ nombre: 'IVA', tasa: 16, modo: 'agregado', monto: 24000 }], subtotal: 150000, descuento: 0, pagos: [{ metodo: 'efectivo', nombre: 'Efectivo', monto: 174000 }], total: 174000, saldo: 0, clienteId: 'c1', clienteNombre: 'María Prueba López Hernández', sucursal: s, empleado: 'Ana', ...x });
    await v('v1', 'E-2', 0, 'Plaza Bravo'); await v('v0', 'E-1', 200, 'Plaza Bravo'); await v('v2', 'A-9', 0, 'Plaza Maryn', { clienteId: 'c2', clienteNombre: 'Otro Cliente' });
    await v('v3', 'E-3', 0, 'Plaza Bravo', { clienteId: null, clienteNombre: '', estado: 'pendiente', saldo: 50000, pagos: [{ metodo: 'efectivo', nombre: 'Efectivo', monto: 124000 }] });
    const l = []; for (const [nombre, rol, pin, sucursal] of [['Gus', 'dueno', '1111', 'todas'], ['Ana', 'vendedor', '2222', 's1']]) l.push({ ...(await a.crearEmpleado(l, { nombre, rol, pin })), sucursal });
    await a.guardarPersonal(l);
  });
  await entrar('2222'); await ir('reportes', 'Recibos'); await page.waitForSelector('.vista .fila-lista');
  assert.equal((await recibos()).length, 2); assert.equal(await page.locator('.fila-lista strong:text-is("María Prueba López Hernández")').count(), 1);
  assert.doesNotMatch(await page.locator('.vista').innerText(), /netas|promedio|Impuestos|método|más vendido|Resumen|Otro Cliente/); await foto('rec-lista');
  paso('vendedor: solo recibos de hoy de su sucursal, con el nombre del cliente');
  await page.fill('input[aria-label="Buscar recibo"]', 'maria'); assert.equal((await recibos()).length, 2); await page.fill('input[aria-label="Buscar recibo"]', '#e-1'); assert.equal((await recibos()).length, 1); await page.fill('input[aria-label="Buscar recibo"]', '');
  paso('busca por nombre o número en todas las fechas');

  await page.click('.fila-lista:has-text("Recibo #E-2")'); const m = page.locator('.modal-recibo');
  const completa = await m.innerText(); assert.match(completa, /Plaza Bravo/); assert.match(completa, /41 años/); assert.match(completa, /−1\.25/); assert.match(completa, /Color negro, pasta/); assert.match(completa, /IVA 16%/); assert.match(completa, /^María Prueba López Hernández/); assert.match(completa, /Otras compras[^]*E-1/); assert.doesNotMatch(completa, /Reembolsar|Cancelar recibo/); await foto('rec-venta');
  await boton('🧾 Ver ticket'); await page.waitForSelector('.modal .ticket'); assert.ok(!(await page.locator('.modal').last().innerText()).match(/Reembolsar|Cancelar/)); await foto('rec-ticket-solo'); await boton('Cerrar');
  await m.locator('.fila-lista:has-text("Recibo #E-1")').click(); await page.waitForSelector('.modal .ra-suc:has-text("Recibo #E-1")'); assert.equal(await page.locator('.modal').count(), 1); await boton('Cerrar');
  paso('la venta completa trae cliente, graduación, artículos e historial; el vendedor no reembolsa ni cancela');
  await ir('clientes', 'Clientes'); await page.click('.fila-lista:has-text("María Prueba")'); await page.locator('.modal .fila-lista:has-text("Recibo #E-2")').click(); await page.waitForSelector('.modal-recibo');
  assert.equal(await m.innerText(), completa); await foto('rec-cliente');
  paso('desde Clientes se abre lo mismo');
  // El vendedor actualiza el expediente: teléfono y graduación nueva; la anterior se conserva
  await m.locator('.btn:text-is("✎ Editar datos")').click(); const ed = page.locator('.modal:has(h2:text-is("Editar cliente"))'); await ed.locator('label:has(span:text-is("Teléfono")) input').fill('2291112233'); await ed.locator('label:has(span:text-is("Notas")) input').fill('Prefiere armazón ligero'); await foto('rec-editar'); await ed.locator('.btn:text-is("Guardar")').click();
  await page.waitForSelector('.modal-recibo:has-text("2291112233"):has-text("📝 Prefiere armazón ligero")'); await m.locator('.btn:text-is("+ Graduación nueva")').click(); const mg = page.locator('.modal:has(h2:text-is("Graduación"))');
  const nums = mg.locator('.grad-num'); assert.equal(await nums.nth(0).inputValue(), ''); await mg.locator('.grad-signo').first().click(); await nums.nth(0).fill('2'); await nums.nth(1).fill('1'); await nums.nth(2).fill('10'); await mg.locator('.btn:text-is("Guardar graduación")').click();
  await page.waitForSelector('.modal-recibo:has-text("Graduaciones anteriores (1)")'); await m.locator('summary').click(); assert.match(await m.innerText(), /−2\.00[^]*−1\.25/); await page.waitForSelector('.toast', { state: 'detached' }); await foto('rec-expediente');
  // Corregirla el mismo día no crea otra
  const cli = () => page.evaluate(async () => (await import('/js/db.js')).obtener('clientes', 'c1')); await m.locator('.btn:text-is("+ Graduación nueva")').click(); await nums.nth(0).fill('3'); await mg.locator('.btn:text-is("Guardar graduación")').click(); await page.waitForFunction(async () => (await (await import('/js/db.js')).obtener('clientes', 'c1')).graduacion.od.esf === 3);
  const c1 = await cli(); assert.equal(c1.graduaciones.length, 1); assert.equal(c1.graduaciones[0].od.esf, -1.25); assert.equal(c1.telefono, '2291112233'); assert.equal(c1.edad, 41); await boton('Cerrar');
  await page.locator('.modal').count() && await boton('Cerrar');
  paso('el vendedor cambia el teléfono y agrega graduación nueva; la anterior queda en el expediente');

  // Impresión: hoja del ancho del rollo y del largo del ticket
  await page.evaluate(() => { window.print = () => { window.impreso = (window.impreso || 0) + 1; }; }); await ir('reportes', 'Recibos'); await page.click('.fila-lista:has-text("Recibo #E-2")'); await boton('🧾 Ver ticket');
  await boton('🖨 Imprimir'); await page.click('.modal .fila-lista:has-text("58 mm")'); await page.waitForFunction(() => window.impreso === 1); await foto('rec-papel');
  const hoja = async (mm) => {
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, path: process.env.FOTOS ? `${process.env.FOTOS}/ticket-${mm}.pdf` : undefined }), t = pdf.toString('latin1'), [, w, a] = t.match(/MediaBox ?\[0 0 ([\d.]+) ([\d.]+)\]/);
    assert.equal((t.match(/\/Type ?\/Page\b/g) || []).length, 1, 'una sola hoja'); assert.ok(Math.abs(w * 25.4 / 72 - mm) < 1, `ancho ${w * 25.4 / 72}`); return a * 25.4 / 72;
  };
  assert.ok(await hoja(58) < 160); assert.match(await page.locator('.tk-papel').innerText(), /58 mm/);
  await page.evaluate(() => dispatchEvent(new Event('afterprint'))); await page.click('.tk-papel button'); await page.click('.modal .fila-lista:has-text("80 mm")'); await boton('🖨 Imprimir'); await page.waitForFunction(() => window.impreso === 2); assert.ok(await hoja(80) < 200);
  await page.evaluate(() => dispatchEvent(new Event('afterprint'))); await boton('Cerrar'); await boton('Cerrar');
  paso('el ticket sale en una sola hoja de 58 u 80 mm, y se recuerda el papel');

  await ir('ingresos', 'Ventas'); await page.selectOption('select[aria-label="Periodo"]', 'mes'); await ir('reportes', 'Recibos'); await ir('ingresos', 'Ventas'); assert.equal(await page.locator('select[aria-label="Periodo"]').inputValue(), 'hoy');
  paso('Ventas siempre abre en Hoy');

  await entrar('1111'); await ir('reportes', 'Recibos'); await page.waitForSelector('.fila-lista:has-text("Otro Cliente"):has-text("Plaza Maryn")'); await foto('rec-dueno');
  await page.click('.btn:has-text("Resumen y comisiones")'); await page.waitForSelector('.modal:has-text("Lo más vendido"):has-text("Ventas netas")'); await foto('rec-resumen'); await boton('Cerrar');
  await page.click('.fila-lista:has-text("Recibo #E-3")'); await page.waitForSelector('.modal-recibo:has-text("Saldo por cobrar")'); await m.locator('.btn:text-is("Cancelar recibo")').scrollIntoViewIfNeeded(); await foto('rec-dueno-venta');
  await boton('🧾 Ver ticket'); assert.deepEqual(await page.locator('.modal').last().locator('.modal-acciones .btn').allInnerTexts(), ['WhatsApp', 'Compartir', '🖨 Imprimir', 'Cerrar']); await foto('rec-dueno-ticket'); await boton('Cerrar');
  await m.locator('.btn:text-is("Cancelar recibo")').click(); await boton('Cancelar recibo'); await page.waitForSelector('.fila-lista.inactivo:has-text("CANCELADA")');
  paso('dueño: resumen aparte, comparte el ticket y puede cancelar');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (recibos)');
} catch (e) { await foto('rec-falla'); console.error('\n✗ FALLÓ:', e.message, errores); process.exitCode = 1; } finally { await browser.close(); srv.close(); }
