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
const entrar = async (pin) => { await page.reload(); await page.waitForSelector('.pin'); for (const n of pin) await page.click(`.pin-teclado button[aria-label="${n}"]`); await page.waitForSelector('.pin', { state: 'detached' }); };
const ir = async (id, h1) => { await page.evaluate((x) => { location.hash = x; }, id); await page.waitForSelector(`h1:text-is("${h1}")`); };
const boton = (t) => page.locator('.modal').last().locator(`.modal-acciones .btn:text-is("${t}")`).click();
const recibos = () => page.locator('.vista .fila-lista').allInnerTexts();
try {
  await page.goto('http://localhost:8103/?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  await page.evaluate(async () => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js'), hace = (n) => new Date(Date.now() - n * 864e5).toISOString();
    await d.guardarAjuste('sucursales', [{ id: 's1', nombre: 'Plaza Bravo' }, { id: 's2', nombre: 'Plaza Maryn' }]);
    await d.guardar('clientes', { id: 'c1', nombre: 'María Prueba López Hernández', telefono: '2290000000', edad: 41, sucursal: 'Plaza Bravo', creado: hace(400), graduacion: { od: { esf: -1.25, cil: -0.5, eje: 90 }, oi: { esf: -1, cil: 0, eje: 0 } } });
    const v = (id, folio, dias, s, x = {}) => d.guardar('ventas', { id, folio, fecha: hace(dias), estado: 'completada', lineas: [{ nombre: 'Armazón de prueba', cantidad: 1, precio: 90000, subtotal: 90000, neto: 90000, costo: 0, nota: 'Color negro, pasta' }, { nombre: 'Mica monofocal', cantidad: 1, precio: 60000, subtotal: 60000, neto: 60000, costo: 0 }], impuestos: [], subtotal: 150000, descuento: 0, pagos: [{ metodo: 'efectivo', nombre: 'Efectivo', monto: 150000 }], total: 150000, saldo: 0, clienteId: 'c1', clienteNombre: 'María Prueba López Hernández', sucursal: s, empleado: 'Ana', ...x });
    await v('v1', 'E-2', 0, 'Plaza Bravo'); await v('v0', 'E-1', 200, 'Plaza Bravo'); await v('v2', 'A-9', 0, 'Plaza Maryn', { clienteId: 'c2', clienteNombre: 'Otro Cliente' });
    await v('v3', 'E-3', 0, 'Plaza Bravo', { clienteId: null, clienteNombre: '', estado: 'pendiente', saldo: 50000, pagos: [{ metodo: 'efectivo', nombre: 'Efectivo', monto: 100000 }] });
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
  const completa = await m.innerText(); assert.match(completa, /Plaza Bravo/); assert.match(completa, /41 años/); assert.match(completa, /−1\.25/); assert.match(completa, /Color negro, pasta/); assert.match(completa, /Otras compras[^]*E-1/); assert.doesNotMatch(completa, /Reembolsar|Cancelar recibo/); await foto('rec-venta');
  await boton('🧾 Ver ticket'); await page.waitForSelector('.modal .ticket'); assert.ok(!(await page.locator('.modal').last().innerText()).match(/Reembolsar|Cancelar/)); await foto('rec-ticket-solo'); await boton('Cerrar');
  await m.locator('.fila-lista:has-text("Recibo #E-1")').click(); await page.waitForSelector('.modal h2:text-is("Recibo #E-1")'); assert.equal(await page.locator('.modal').count(), 1); await boton('Cerrar');
  paso('la venta completa trae cliente, graduación, artículos e historial; el vendedor no reembolsa ni cancela');
  await ir('clientes', 'Clientes'); await page.click('.fila-lista:has-text("María Prueba")'); await page.locator('.modal .fila-lista:has-text("Recibo #E-2")').click(); await page.waitForSelector('.modal-recibo');
  assert.equal(await m.innerText(), completa); await foto('rec-cliente'); await boton('Cerrar');
  paso('desde Clientes se abre lo mismo');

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
