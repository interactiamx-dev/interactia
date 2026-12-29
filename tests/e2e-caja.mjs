// Turno y caja, comisiones por persona, y flecha y casita en todas las secciones de Configuración.
import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { servir } from '../tools/servir.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const srv = await servir(8090), base = 'http://localhost:8090/', browser = await chromium.launch(), FOTOS = process.env.FOTOS;
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, serviceWorkers: 'block' }), page = await ctx.newPage(); page.setDefaultTimeout(8000);
const errores = []; page.on('pageerror', (e) => errores.push(e.message)); const paso = (t) => console.log('✓', t);
const foto = async (n) => { if (FOTOS) { await page.waitForTimeout(300); await page.screenshot({ path: `${FOTOS}/caja-${n}.png` }); } };
const entrar = async (pin) => { await page.waitForSelector('.pin'); for (const n of pin) await page.click(`.pin-teclado button[aria-label="${n}"]`); await page.waitForSelector('.pin', { state: 'detached' }); };
const ir = async (r, t) => { await page.evaluate((r) => { location.hash = '#' + r; }, r); await page.waitForSelector(`.vista-cab h1:text-is("${t}")`); };
const campo = (t) => page.locator('.modal label.campo', { hasText: t }).locator('input,select').first(), boton = (t) => page.locator('.modal-acciones').last().locator(`.btn:text-is("${t}")`).click();
const vender = (quien, precio, metodo = 'efectivo', extra = {}) => page.evaluate(async ([quien, precio, metodo, extra]) => {
  const [c, s, a] = await Promise.all(['config', 'servicios', 'acceso'].map((m) => import(`/js/${m}.js`))), u = (await a.cargarPersonal()).find((e) => e.nombre === quien);
  return s.registrarVenta(await c.cargarConfig(), { clienteNombre: metodo === 'tarjeta' ? 'Clienta QA' : '', lineas: [{ nombre: 'Lente', cantidad: 1, precio, vendidoPor: 'pieza' }], sucursalId: 's1' }, [{ metodo, monto: extra.monto || precio }], u, extra);
}, [quien, precio, metodo, extra]);
try {
  await page.goto(base + '?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  await page.evaluate(async () => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js'); await d.guardarAjuste('sucursales', [{ id: 's1', nombre: 'Plaza Bravo' }, { id: 's2', nombre: 'Centro' }]);
    const l = []; for (const [n, r, pin, suc] of [['Gus', 'dueno', '1111', 'todas'], ['Ana', 'vendedor', '2222', 's1'], ['Eli', 'administrador', '3333', 'todas']]) l.push({ ...(await a.crearEmpleado(l, { nombre: n, rol: r, pin })), sucursal: suc }); await a.guardarPersonal(l);
  });
  await page.evaluate(async () => (await import('/js/db.js')).guardar('clientes', { id: 'cc', nombre: 'Clienta Caja', telefono: '4420000000', creado: new Date().toISOString() }));
  await page.reload(); await entrar('1111');

  for (const [r, t] of [['ajustes/proveedores', 'Proveedores'], ['ajustes/pagos', 'Formas de pago'], ['ajustes/caja', 'Entradas y salidas'], ['ajustes/empleados', 'Empleados'], ['ajustes/general', 'General'], ['ajustes/avisos', 'Notificaciones'], ['ajustes/servidor', 'Equipos conectados'], ['ajustes/respaldo', 'Respaldo'], ['ajustes/datos', 'Opciones de la demo'], ['catalogo', 'Catálogo'], ['inventario', 'Inventario'], ['clientes', 'Clientes']]) {
    await ir(r, t); const c = await page.locator('.cab-nav button[aria-label="Ir al Mostrador"]').boundingBox(), h1 = await page.locator('.vista-cab h1').first().boundingBox(); assert.ok(c.x > 340 && c.x + c.width <= 412 && Math.abs(c.y - h1.y) < 30, t);
    await page.click('button[aria-label="Volver a Configuración"]'); await page.waitForSelector('h1:text-is("Configuración")');
  }
  await ir('clientes', 'Clientes'); await foto('clientes'); await page.click('.cab-nav button[aria-label="Ir al Mostrador"]'); await page.waitForFunction(() => location.hash === '#venta');
  paso('flecha y casita arriba a la derecha en las 12 secciones');

  await ir('ajustes/empleados', 'Empleados'); await page.click('button[aria-label="Editar a Ana"]'); await page.selectOption('select[aria-label="Comisión"]', 'montos');
  const niv = (i, t) => page.locator('.com-tramo').nth(i).locator('label.campo', { hasText: t }).locator('input');
  await niv(0, 'Vende desde').fill('1500'); await niv(0, 'Se le paga').fill('50'); await page.click('.modal .btn:text-is("+ Agregar nivel")'); await niv(1, 'Vende desde').fill('4000'); await boton('Guardar');
  await page.waitForSelector('.toast.error:has-text("cuánto se le paga")'); await niv(1, 'Se le paga').fill('100'); await niv(1, 'Se le paga').blur(); await page.locator('select[aria-label="Cómo se calcula"]').scrollIntoViewIfNeeded(); await page.waitForSelector('.toast', { state: 'detached' }); await foto('comision'); await boton('Guardar');
  await page.waitForSelector('.fila-lista:has-text("Ana"):has-text("desde $1,500.00: $50.00, desde $4,000.00: $100.00 (por venta)")');
  await page.click('button[aria-label="Editar a Eli"]'); await page.selectOption('select[aria-label="Comisión"]', 'porcentaje'); await page.fill('input[aria-label="Porcentaje de comisión"]', '5'); await boton('Guardar'); await page.waitForSelector('.fila-lista:has-text("Eli"):has-text("5 % (por venta)")');
  await page.click('button[aria-label="Editar a Gus"]'); assert.equal(await page.locator('select[aria-label="Comisión"]').count(), 0); await boton('Cancelar');
  paso('el dueño pone la comisión en el personal: por niveles o porcentaje');

  await ir('caja', 'Turno y caja'); await page.click('.vista-caja .btn:text-is("Abrir turno")'); await boton('Abrir turno'); await page.waitForSelector('.toast.error:has-text("con cuánto")'); await page.waitForSelector('.toast', { state: 'detached' }); await campo('¿Con cuánto').click(); await page.keyboard.type('700'); await foto('abrir'); await boton('Abrir turno');
  await page.waitForSelector('.tot:has-text("Debe haber en caja"):has-text("$700.00")'); await page.click('.btn:has-text("Cambiar fondo")'); await campo('¿Con cuánto').click(); assert.equal(await campo('¿Con cuánto').inputValue(), '700'); await campo('¿Con cuánto').fill('500'); await boton('Guardar'); await page.waitForSelector('.tot:has-text("Debe haber en caja"):has-text("$500.00")'); await page.waitForSelector('.toast', { state: 'detached' }); await foto('fondo'); await page.waitForSelector('text=Turno abierto');
  await vender('Ana', 150000); await vender('Ana', 400000, 'tarjeta'); await vender('Ana', 300000, 'efectivo', { anticipo: true, monto: 100000 }); await vender('Eli', 100000);
  await page.click('.btn:text-is("− Salida")'); await page.click('text=Editar opciones'); await page.waitForSelector('h1:text-is("Entradas y salidas")');
  const sec = page.locator('[data-motivos="salida"]'); await sec.locator('.fila-lista', { hasText: 'Distribuidor' }).locator('.btn:text-is("Editar")').click(); await campo('Nombre').fill('Distribuidor QA'); await boton('Guardar'); await page.waitForSelector('text=Distribuidor QA');
  await page.locator('.btn:text-is("+ Agregar")').first().click(); await campo('Nombre').fill(' cambio '); await boton('Guardar'); await page.waitForSelector('.toast.error:has-text("ya está")'); await campo('Nombre').fill('Garrafón'); await boton('Guardar'); await page.waitForSelector('[data-motivos="salida"] :text("Garrafón")');
  await sec.locator('.fila-lista', { hasText: 'Retiro del dueño' }).locator('.btn:text-is("Quitar")').click(); await page.locator('.modal-acciones .btn:text-is("Quitar")').click(); await page.waitForFunction(() => !document.querySelector('[data-motivos="salida"]').textContent.includes('Retiro del dueño')); await page.waitForSelector('.toast', { state: 'detached' }); await foto('opciones');
  await ir('caja', 'Turno y caja'); await page.click('.btn:text-is("− Salida")'); await page.waitForSelector('.modal select'); assert.deepEqual((await page.locator('.modal select option').allInnerTexts()).slice(1), ['Cambio', 'Distribuidor QA', 'Tallado', 'Retiro del administrador', 'Garrafón']);
  await campo('Cantidad').click(); assert.equal(await campo('Cantidad').inputValue(), ''); await page.keyboard.type('200'); await boton('Guardar'); await page.waitForSelector('.toast.error:has-text("para qué")');
  assert.equal(await campo('Cantidad').inputValue(), '200.00'); await campo('Cantidad').click(); assert.equal(await campo('Cantidad').inputValue(), '200'); await page.locator('.modal select').focus(); assert.equal(await campo('Cantidad').inputValue(), '200.00'); await page.selectOption('.modal select', 'Retiro del administrador'); await page.locator('.modal select').focus();
  const cs = await page.locator('.modal select').boundingBox(), ce = await page.locator('.modal .editar-opciones').boundingBox(); assert.ok(ce.y - (cs.y + cs.height) >= 10, 'Editar opciones no se encima'); await page.waitForSelector('.toast', { state: 'detached' }); await foto('retiro'); await page.selectOption('.modal select', 'Distribuidor QA'); await page.waitForSelector('.modal:has-text("¿de qué cliente es?")'); await foto('cliente'); await boton('Cerrar'); await boton('Guardar'); await page.waitForSelector('.toast.error:has-text("cliente")');
  await page.click('.modal .btn:has-text("Elegir cliente")'); await page.click('.modal .fila-lista:has-text("Clienta Caja")'); await page.waitForSelector('.modal .btn:has-text("Clienta Caja")'); await page.waitForSelector('.toast', { state: 'detached' }); await foto('salida'); await boton('Guardar'); await page.waitForSelector('.fila-lista:has-text("Distribuidor QA"):has-text("Clienta Caja")');
  await page.waitForSelector('.tot:has-text("Debe haber en caja"):has-text("$3,800.00")'); await page.waitForSelector('.toast', { state: 'detached' }); await foto('turno');
  await page.click('.btn:text-is("− Salida")'); await campo('Cantidad').fill('9000'); await page.selectOption('.modal select', 'Garrafón'); await boton('Guardar'); await page.waitForSelector('.toast.error'); await boton('Cancelar');
  paso('turno: fondo, cobros en efectivo, anticipo y salida dan lo que debe haber');

  await ir('reportes', 'Recibos'); await page.click('.btn:has-text("Resumen y comisiones")'); await page.waitForSelector('.fila-lista:has-text("Ana"):has-text("2 ventas"):has-text("$150.00")'); await page.waitForSelector('.fila-lista:has-text("Eli"):has-text("$50.00")');
  await page.click('.fila-lista:has-text("Ana"):has-text("2 ventas")'); await page.waitForSelector('.modal:has-text("Total a pagar"):has-text("$150.00")'); await page.waitForSelector('.toast', { state: 'detached' }); await foto('comisiones'); await boton('Cerrar'); await boton('Cerrar');
  paso('reporte de comisiones: el anticipo sin liquidar todavía no cuenta');

  await ir('ajustes/pagos', 'Formas de pago'); await page.locator('.fila-lista', { hasText: 'Tarjeta' }).locator('.btn:text-is("Editar")').click(); await campo('Comisión que te cobra').fill('3.5'); await boton('Guardar'); await page.waitForSelector('.fila-lista:has-text("Te cobra 3.5 % + IVA (4.06 %)")');
  await vender('Ana', 200000, 'tarjeta'); await page.click('.btn-menu'); assert.deepEqual((await page.locator('.menu a').allInnerTexts()).slice(0, 4), ['Mostrador', 'Ventas', 'Recibos', 'Turno y caja']); await foto('menu'); await page.click('.menu a[href="#ingresos"]'); await page.waitForSelector('h1:text-is("Ventas")');
  // $4,000 se cobraron cuando la terminal no tenía comisión escrita: toma la actual; $2,000 ya la llevan guardada
  await page.waitForSelector('.ingreso:has-text("Tarjeta"):has-text("$6,000.00"):has-text("−$243.60"):has-text("$5,756.40")'); await page.waitForSelector('.ingreso:has-text("Efectivo"):has-text("$3,500.00")'); await page.waitForSelector('.ingreso:has-text("Transferencia"):has-text("$0.00")');
  await page.waitForSelector('.tarjeta.destacada:has-text("$9,256.40")'); await page.waitForSelector('.toast', { state: 'detached' }); await foto('ventas'); await page.click('.ingreso:has-text("Tarjeta")'); await page.waitForSelector('.modal:has-text("recibes $1,918.80")'); assert.equal(await page.locator('.modal .fila-lista strong:text-is("Clienta QA")').count(), 2); await foto('tarjeta'); await boton('Cerrar');
  await page.click('.chip:text-is("Centro")'); await page.waitForSelector('.tarjeta.destacada:has-text("$0.00")');
  paso('pestaña Ventas: lo cobrado, la comisión de la terminal y lo que se recibe por forma de pago');

  await page.reload(); await entrar('3333'); await ir('caja', 'Turno y caja'); for (const [b, o, q] of [['− Salida', 'Retiro del administrador', '100'], ['+ Entrada', 'Cambio', '100']]) { await page.click(`.btn:text-is("${b}")`); await campo('Cantidad').fill(q); await page.selectOption('.modal select', o); await boton('Guardar'); await page.waitForSelector(`.fila-lista:has-text("${o}"):has-text("Eli")`); }
  await page.reload(); await entrar('2222'); await ir('ingresos', 'Ventas'); await page.waitForSelector('.corte:has-text("Cobrado en efectivo"):has-text("$3,500.00")'); assert.equal(await page.locator('.chips').count(), 0);
  await page.waitForSelector('.corte .fila-lista:has-text("Dueño"):has-text("−$200.00")'); assert.equal(await page.locator('.corte .fila-lista strong:text-is("Administrador")').count(), 2); assert.equal(await page.locator('text=Clienta Caja').count(), 0); await foto('ventas-vendedor');
  // Cobrado completo, sin comisión, y al tocar salen los clientes
  await page.waitForSelector('.tarjeta.destacada:has-text("Total cobrado"):has-text("$9,500.00")'); await page.waitForSelector('.ingreso:has-text("Tarjeta"):has-text("$6,000.00")'); await page.waitForSelector('.corte .tot:has-text("Debe haber en caja"):has-text("$3,800.00")');
  await page.click('.ingreso:has-text("Tarjeta")'); await page.waitForSelector('.modal:has-text("Clienta QA"):has-text("Total cobrado"):has-text("$6,000.00")'); await foto('vend-tarjeta'); assert.ok(!/recibes|comisi|terminal/i.test(await page.locator('body').innerText())); await boton('Cerrar');
  paso('el vendedor ve Ventas de su sucursal sin comisiones, con lo que sacaron el dueño y el administrador');
  await ir('caja', 'Turno y caja'); await page.waitForSelector('text=Turno abierto'); await page.waitForSelector('.tot:has-text("Debe haber en caja"):has-text("$3,800.00")'); await page.waitForSelector('.tot:has-text("Total cobrado"):has-text("$9,500.00")'); await page.click('.tot-btn:has-text("Tarjeta")'); await page.waitForSelector('.modal:has-text("Clienta QA"):has-text("$6,000.00")'); await boton('Cerrar'); assert.equal(await page.locator('.chips').count(), 0); await page.click('.btn:text-is("+ Entrada")'); await page.waitForSelector('.modal select option:text-is("Dinero del dueño")', { state: 'attached' }); assert.equal(await page.locator('text=Editar opciones').count(), 0); await boton('Cancelar');
  // Lo del dueño y del administrador: al vendedor solo le sale quién y cuánto, y no puede usar sus opciones
  await page.waitForSelector('.fila-lista strong:text-is("Dueño")'); assert.equal(await page.locator('.fila-lista strong:text-is("Administrador")').count(), 2); assert.equal(await page.locator('.vista-caja :text("Eli")').count(), 0); assert.equal(await page.locator('text=Clienta Caja').count(), 0); assert.equal(await page.locator('text=Distribuidor QA').count(), 0);
  await page.click('.btn:text-is("− Salida")'); await page.waitForSelector('.modal select'); assert.ok(!(await page.locator('.modal select option').allInnerTexts()).some((x) => /Retiro/.test(x))); await boton('Cancelar'); await foto('vendedor');
  await page.click('.btn:text-is("Cerrar turno y hacer corte")'); await page.waitForSelector('.modal:has-text("Debe haber en caja"):has-text("$3,800.00")'); await boton('Cerrar turno'); await page.waitForSelector('.toast.error'); await campo('Efectivo que contaste').fill('3750'); await boton('Cerrar turno');
  await page.waitForSelector('.modal:has-text("Faltan $50.00"):has-text("Cerró Ana")'); await page.waitForSelector('.toast', { state: 'detached' }); await foto('corte'); await boton('Cerrar'); await page.waitForSelector('text=Caja cerrada'); await page.waitForSelector('.fila-lista:has-text("Faltan $50.00")');
  await ir('reportes', 'Recibos'); await page.waitForSelector('.vista .fila-lista:has-text("Recibo #")'); assert.equal(await page.locator('text=/comisiones/i').count(), 0);
  await ir('caja', 'Turno y caja'); await page.click('.vista-caja .btn:text-is("Abrir turno")'); await campo('¿Con cuánto').fill('0'); await boton('Abrir turno'); await page.waitForSelector('text=Turno abierto'); assert.equal(await page.locator('text=Cambiar fondo').count(), 0);
  paso('el vendedor ve lo que debe haber, lo cobrado por forma de pago y la diferencia al cerrar; no ve comisiones');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (caja)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message, e.stack?.split('\n').find((l) => l.includes('e2e-caja')), errores); if (FOTOS) await page.screenshot({ path: FOTOS + '/caja-falla.png' }); process.exitCode = 1; }
finally { await browser.close(); srv.close(); }
