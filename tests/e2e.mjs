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
const ir = async (sec) => {
  await page.click('.btn-menu');
  
  if (sec === 'catalogo' || sec === 'inventario' || sec === 'clientes') { await page.click('.menu a[href="#ajustes"]'); await page.click(`.fila-lista:has-text("${{ catalogo: "Catálogo", inventario: "Inventario", clientes: "Clientes" }[sec]}")`); return; }
  await page.click(`.menu a[href="#${sec}"]`);
};
const cat = (n) => page.click(`.cat-fila:has-text("${n}")`);
const aj = async (sub) => { await ir('ajustes'); await page.evaluate((x) => { location.hash = '#ajustes/' + x; }, sub); };
const inicio = () => page.click('text=← Mostrador');

try {
  await page.goto(base + '?perfil=mxoptica');
  await page.waitForSelector('.venta');
  paso('la aplicación abre en Venta');

  // Datos de ejemplo
  await aj('datos');
  await page.click('text=Cargar datos de ejemplo');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.toast.ok');
  paso('datos de ejemplo cargados');

  // Producto nuevo con control de existencias
  await ir('catalogo');
  await page.click('.vista-cab .btn:has-text("Artículo")');
  const campo = (et) => page.locator('.modal label.campo', { hasText: et }).locator('input,select,textarea').first();
  await campo('Nombre').fill('Marco de prueba');
  await campo('Precio de venta').fill('100');
  await campo('Costo').fill('40');
  await page.locator('.modal label', { hasText: 'Llevar control de existencias' }).locator('input').check();
  await page.locator('.modal label', { hasText: 'Permitir cambiar la cantidad' }).locator('input').check();
  await campo('Existencia inicial').fill('5');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.toast.ok');
  paso('producto creado en catálogo');

  // Venta en efectivo con descuento
  await ir('venta');
  await cat('Sin categoría');
  await page.click('.prod:has-text("Marco de prueba")');
  await page.click('.prod:has-text("Marco de prueba")'); // el segundo toque lo quita
  assert.match(await page.locator('.tk-pie .tot.grande').innerText(), /0\.00/);
  await page.click('.prod:has-text("Marco de prueba")');
  await page.click('.tk-l .cant button[aria-label="Agregar uno"]');
  await inicio(); await cat('Bebidas');
  await page.click('.prod:has-text("Café americano")');
  assert.match(await page.locator('.tk-pie .tot.grande').innerText(), /235\.00/);
  await page.click('text=％ Descuento');
  await page.click('.modal .btn:has-text("10 %")');
  assert.match(await page.locator('.tk-pie .tot.grande').innerText(), /211\.50/);
  paso('ticket con descuento: $235.00 − 10 % = $211.50');
  await page.click('.btn.enorme:has-text("Cobrar")');
  await page.waitForSelector('.recibo-actual');
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar")');
  await page.locator('.cobro2 input[aria-label="Importe"]').fill('300');
  assert.match(await page.locator('.cobro2 .cambio').innerText(), /88\.50/);
  await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")');
  await page.waitForSelector('text=Venta registrada');
  assert.match(await page.locator('.modal').last().innerText(), /Recibo #1/);
  await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  paso('cobro en efectivo con cambio $88.50, recibo #1');

  // Inventario descontado
  await ir('inventario');
  await page.waitForSelector('.toast.ok');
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
  await ir('reportes');
  await page.click('.btn:has-text("Resumen y comisiones")');
  await page.waitForSelector('.tarjeta.destacada');
  assert.match(await page.locator('.tarjeta.destacada').innerText(), /211\.50|235\.00/);
  const netas = await page.locator('.tarjeta.destacada strong').innerText();
  await page.click('.modal-acciones .btn:text-is("Cerrar")');
  paso('reporte de hoy: ventas netas ' + netas);

  // Reembolso devuelve stock
  await page.click('.fila-lista:has-text("Recibo #1")');
  await page.click('.recibo-actual .btn:text-is("Reembolsar")');
  await page.click('.modal-acciones .btn:text-is("Reembolsar")');
  await page.waitForSelector('.toast.ok');
  paso('reembolso hecho');

  // Respaldo
  await aj('respaldo');
  await page.evaluate(() => { window.antesDeExportar = true; });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Exportar respaldo')]);
  const ruta = '/tmp/claude-0/s/206654790104/scratchpad/respaldo-prueba.json';
  await dl.saveAs(ruta);
  const resp = JSON.parse(await readFile(ruta, 'utf8'));
  assert.equal(resp.app, 'interactia');
  assert.equal(resp.datos.ventas.length, 1);
  assert.equal(resp.datos.ventas[0].estado, 'reembolsada');
  await page.waitForFunction(() => !window.antesDeExportar); await page.waitForSelector('.btn-cab.usuario'); // la app se recarga sola al terminar
  paso('respaldo exportado con ' + resp.datos.productos.length + ' productos y 1 venta');


  // ---- Acceso por PIN y modo oscuro ----
  await aj('empleados');
  await page.click('text=Crear mi PIN de dueño');
  await page.locator('.modal input[type=text]').fill('Gus');
  await page.locator('.modal input[type=password]').fill('1234');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('text=Anota tu código de recuperación');
  const codigo = (await page.locator('.cobro-total strong').innerText()).trim();
  await page.click('text=Ya lo anoté');
  await page.waitForSelector('.modal-titulo:has-text("Pregunta secreta")');
  const txt = page.locator('.modal input[type=text]');
  await txt.nth(0).fill('¿Cómo se llamaba mi primera escuela?');
  await txt.nth(1).fill('Benito Juárez');
  await txt.nth(2).fill('Benito Juárez');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.toast.ok:has-text("Pregunta secreta guardada")');
  // Puestos propios: crear "Optometrista" desde el lápiz
  await page.click('text=Agregar persona');
  await page.click('button[aria-label="Editar los puestos"]');
  await page.click('text=+ Nuevo puesto');
  await page.locator('.modal input[type=text]').last().fill('Optometrista');
  await page.locator('.modal:has(h2:text-is("Nuevo puesto")) input[type=checkbox]').nth(2).check();
  await page.click('.modal:has(h2:text-is("Nuevo puesto")) .primario');
  await page.waitForSelector('.modal:has(h2:text-is("Puestos")) .fila-lista:has-text("Optometrista")');
  await page.click('.modal:has(h2:text-is("Puestos")) .modal-acciones .primario');
  assert.equal(await page.locator('.modal select option:has-text("Optometrista")').count(), 1);
  await page.click('.modal-acciones:has-text("Cancelar") >> text=Cancelar');
  paso('el lápiz de Puesto permite crear el puesto Optometrista');
  await page.click('text=Agregar persona');
  await page.locator('.modal input[type=text]').fill('Ana');
  await page.locator('.modal select').first().selectOption('vendedor');
  await page.locator('.modal input[type=password]').fill('5678');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.fila-lista:has-text("Ana")');
  paso('personal dado de alta (dueño + vendedor) con código de recuperación ' + codigo);
  await page.reload();
  await page.waitForSelector('.pin');
  for (const d of '0000') await page.click(`.pin-teclado button:text-is("${d}")`);
  await page.waitForSelector('text=PIN incorrecto');
  paso('PIN incorrecto es rechazado');
  await page.waitForTimeout(500);
  for (const d of '5678') await page.click(`.pin-teclado button:text-is("${d}")`);
  await page.waitForSelector('.menu-accion', { state: 'attached' });
  assert.equal(await page.locator('.menu a[href="#ajustes"]').count(), 0);
  assert.equal(await page.locator('.menu a[href="#catalogo"]').count(), 0);
  assert.equal(await page.locator('.menu a[href="#venta"]').count(), 1);
  paso('vendedor entra por PIN y NO ve Ajustes ni Catálogo');
  await cat('Bebidas'); await page.click('.prod >> nth=0');
  await page.click('.btn.enorme:has-text("Cobrar")');
  await page.waitForSelector('.recibo-actual');
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar")');
  await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")');
  await page.waitForSelector('text=Venta registrada'); await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  await page.evaluate(() => document.querySelector('.menu-accion').click());
  await page.waitForSelector('.pin');
  for (const d of '1234') await page.click(`.pin-teclado button:text-is("${d}")`);
  await page.waitForSelector('.menu a[href="#ajustes"]', { state: 'attached' });
  paso('cambio de usuario: el dueño vuelve a ver Ajustes');
  await ir('reportes');
  await page.click('.fila-lista:has-text("Recibo #2")');
  assert.match(await page.locator('.modal').last().innerText(), /Recibo #2/);
  await page.click('.modal-acciones >> text=Cerrar');
  await ir('ajustes'); await page.click('[aria-label="Cambiar entre modo claro y oscuro"]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.tema), 'oscuro');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(17, 28, 32)');
  await page.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/oscuro.png' });
  paso('modo oscuro aplica el fondo #111C20');
  await page.click('[aria-label="Cambiar entre modo claro y oscuro"]');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(243, 251, 252)');
  await page.evaluate(() => document.querySelector('.menu-accion').click());
  await page.waitForSelector('.pin');
  await page.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/pin.png' });
  await page.click('text=¿Olvidé mi PIN?');
  await page.locator('.modal input[type=text]').fill(codigo);
  await page.locator('.modal input[type=password]').fill('9999');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.menu-accion', { state: 'attached' });
  paso('recuperación con el código: PIN del dueño cambiado y entra');
  // Recuperación con la pregunta secreta (sin el código)
  await page.evaluate(() => document.querySelector('.menu-accion').click());
  await page.waitForSelector('.pin');
  await page.click('text=¿Olvidé mi PIN?');
  await page.click('text=No tengo el código');
  await page.waitForSelector('.modal label:has-text("primera escuela")');
  await page.locator('.modal input[type=text]').fill('beníto  JUAREZ');
  await page.locator('.modal input[type=password]').fill('3456');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.menu-accion', { state: 'attached' });
  paso('recuperación con la pregunta secreta (sin acentos ni mayúsculas) cambia el PIN');
  await page.evaluate(() => document.querySelector('.menu-accion').click());
  await page.waitForSelector('.pin');
  await page.click('text=¿Olvidé mi PIN?');
  await page.locator('.modal input[type=text]').fill(codigo);
  await page.locator('.modal input[type=password]').fill('9999');
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.menu-accion', { state: 'attached' });

  // Sin internet
  await page.waitForTimeout(1500);
  await page.reload();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1000);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('.pin');
  for (const d of '9999') await page.click(`.pin-teclado button:text-is("${d}")`);
  await ir('venta');
  await page.waitForSelector('.venta');
  assert.match(await page.locator('.red').innerText(), /Sin internet/);
  await cat('Bebidas'); await page.click('.prod:has-text("Café americano")');
  await page.click('.btn.enorme:has-text("Cobrar")');
  await page.waitForSelector('.recibo-actual');
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar")');
  await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")');
  await page.waitForSelector('text=Venta registrada');
  assert.match(await page.locator('.modal').last().innerText(), /Recibo #3/);
  paso('modo sin internet: la app recarga, pide PIN y vende (recibo #3)');
  await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  await ctx.setOffline(false);

  // Catálogo inicial (idempotente) y vista en cuadros
  await aj('datos');
  await page.click('text=Cargar catálogo inicial');
  await page.waitForSelector('.toast.ok');
  await page.click('text=Cargar catálogo inicial');
  await page.waitForSelector('.toast:has-text("0 categoría")');
  paso('catálogo inicial carga las 5 categorías de Mostrador y no se duplica');
  // Colores y tonos (Entintado)
  await ir('venta'); await inicio().catch(() => {}); await cat('Micas');
  await page.click('.prod:has-text("Entintado")');
  await page.click('.modal .chip-var:has-text("Azul")');
  await page.click('.modal .chip-var:has-text("Tono 2")');
  await page.click('.modal-acciones .primario:has-text("Agregar")');
  await page.waitForSelector('.tk-lineas :text("Azul · Tono 2"), .ticket :text("Azul · Tono 2")');
  paso('Entintado pide color y tono; el recibo dice "Azul · Tono 2"');
  await aj('general');
  await page.locator('select[aria-label="Vista del Mostrador"]').selectOption('cuadros');
  await ir('venta');
  await page.waitForSelector('.categorias.cuadros .cat-fila:has-text("Armazones")');
  paso('vista del Mostrador en cuadros');

  // Celular
  const movil = await browser.newPage({ viewport: { width: 390, height: 780 } });
  await movil.goto(base + '?perfil=mxoptica');
  await movil.waitForSelector('.venta');
  await movil.click('.btn-menu');
  await movil.waitForSelector('.menu a:has-text("Recibos")');
  await movil.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/movil-menu.png' });
  await movil.keyboard.press('Escape');
  await movil.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/movil.png' });
  paso('vista de celular carga');
  await page.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/escritorio.png' });

  // Copia automática en Drive: sección visible y sin conectar (no se puede probar Google desde aquí)
  await aj('respaldo');
  await page.waitForSelector('text=Copia en Google Drive');
  assert.match(await page.locator('body').innerText(), /Sin conectar/);
  paso('Respaldo muestra la copia automática en Google Drive (sin conectar)');

  // Empezar en tiempo real: borra ventas/clientes de prueba, conserva catálogo y regresa existencias
  const estado = () => page.evaluate(async () => { const d = await import('/js/db.js'); const p = (await d.todos('productos')); return { ventas: (await d.todos('ventas')).length, clientes: (await d.todos('clientes')).length, productos: p.length, marco: p.find((x) => x.nombre === 'Marco de prueba')?.existencia, pers: (await d.ajuste('personal', [])).length, neto: (await d.todos('movimientos')).filter((m) => m.ref && m.productoId === p.find((x) => x.nombre === 'Marco de prueba')?.id).reduce((a, m) => a + m.cantidad, 0) }; });
  const antes0 = await estado();
  assert.ok(antes0.ventas > 0);
  await aj('datos');
  await page.click('text=Borrar pruebas y empezar');
  const [desc] = await Promise.all([page.waitForEvent('download'), page.click('.modal-acciones .peligro')]);
  await page.waitForSelector('.toast.ok:has-text("limpia")');
  await page.waitForLoadState('load'); await page.waitForTimeout(1500);
  if (await page.locator('.pin').count()) { await page.keyboard.type('9999'); }
  await page.waitForSelector('.menu-accion', { state: 'attached' });
  const despues0 = await estado();
  assert.equal(despues0.ventas, 0); assert.equal(despues0.clientes, 0);
  assert.equal(despues0.productos, antes0.productos); assert.equal(despues0.pers, antes0.pers);
  assert.equal(despues0.marco, antes0.marco - antes0.neto, 'las existencias regresan a antes de las ventas (el ajuste manual se conserva)');
  paso('empezar en tiempo real: borra ventas y clientes de prueba, conserva catálogo y personal, y regresa existencias');

  // Sucursales: se crean, se asignan a una persona y salen arriba junto a su nombre
  await aj('general');
  for (const n of ['Plaza Bravo', 'Centro']) {
    await page.click('text=+ Agregar sucursal');
    await page.locator('.modal input[type=text]').first().fill(n);
    await page.locator('.modal input[type=text]').nth(1).fill('Calle 1 #23, ' + n);
    await page.locator('.modal input[type=url]').fill('https://maps.app.goo.gl/abc');
    await page.locator('.modal textarea').fill('Lunes a sábado 10:00 a 19:00');
    await page.click('.modal-acciones .primario');
    await page.waitForSelector(`.fila-lista:has-text("${n}")`);
  }
  await aj('empleados');
  await page.click('button[aria-label="Editar a Ana"]');
  await page.locator('.modal select:has(option:text-is("Plaza Bravo"))').selectOption({ label: 'Plaza Bravo' });
  await page.click('.modal-acciones .primario');
  await page.waitForSelector('.fila-lista:has-text("Ana"):has-text("Plaza Bravo")');
  await page.evaluate(() => document.querySelector('.menu-accion').click());
  await page.waitForSelector('.pin');
  await page.keyboard.type('5678');
  await page.waitForSelector('.menu-accion', { state: 'attached' });
  assert.match(await page.locator('.franja').innerText(), /Plaza Bravo · Ana/);
  paso('la sucursal y el nombre salen bajo el logotipo (Plaza Bravo · Ana)');

  // Deslizar un renglón del ticket a la izquierda lo quita
  await ir('venta');
  await page.waitForSelector('.cat-fila');
  const antes = await page.locator('.tk-l').count();
  await cat('Micas'); await page.click('.prod >> nth=0');
  assert.equal(await page.locator('.tk-l').count(), antes + 1);
  const bx = await page.locator('.tk-l').last().boundingBox();
  await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2);
  await page.mouse.down(); await page.mouse.move(bx.x + bx.width / 2 - 60, bx.y + bx.height / 2, { steps: 4 });
  await page.mouse.move(bx.x + bx.width / 2 - 200, bx.y + bx.height / 2, { steps: 4 }); await page.mouse.up();
  await page.waitForFunction((n) => document.querySelectorAll('.tk-l').length === n, antes);
  paso('deslizar un renglón del ticket lo quita');

  // Cliente de óptica: botón de arriba a la derecha, graduación, parentesco y "Añadir al recibo"
  await page.goto(base + '#venta'); await page.waitForSelector('.btn-cab.usuario');
  await page.click('.btn-cab.usuario');
  await page.waitForSelector('.modal:has(h2:text-is("Añadir cliente al ticket"))');
  await page.click('button:text-is("AÑADIR CLIENTE NUEVO")');
  const mc = page.locator('.modal:has(h2:text-is("Agregar cliente"))');
  await mc.waitFor();
  await mc.locator('label:has(span:text-is("Nombre")) input').fill('luis lopez');
  await mc.locator('label:has(span:text-is("Edad")) input').fill('35');
  await mc.locator('label:has(span:text-is("Teléfono")) input').fill('5555555555');
  await mc.locator('label:has-text("Diabetes") input').check();
  await mc.locator('.btn-enlace:text-is("Agregar graduación")').click();
  const mg = page.locator('.modal:has(h2:text-is("Graduación"))');
  await mg.waitFor();
  const cajas = mg.locator('.grad-num');
  await cajas.nth(0).fill('150'); await cajas.nth(1).fill('75'); await cajas.nth(2).fill('92'); await cajas.nth(2).blur();
  assert.equal(await cajas.nth(0).inputValue(), '1.50'); assert.equal(await cajas.nth(1).inputValue(), '0.75'); assert.equal(await cajas.nth(2).inputValue(), '92');
  await cajas.nth(5).fill('2'); await cajas.nth(5).blur(); assert.equal(await cajas.nth(5).inputValue(), '2.00'); // un solo dígito se acomoda a 2.00
  await cajas.nth(5).fill('');
  await mg.locator('.grad-signo').first().click(); // OD esfera pasa a −
  await cajas.nth(4).fill('200'); // OI esfera +2.00
  await cajas.nth(7).fill('122'); await cajas.nth(7).blur(); assert.equal(await cajas.nth(3).inputValue(), '1.22'); // la adición se copia al otro ojo // adición 1.22 no es válida (solo .00 .25 .50 .75)
  await mg.locator('button:text-is("Guardar graduación")').click();
  assert.ok(await page.locator('.toast.error:has-text("solo se permite")').count());
  await cajas.nth(7).fill('225'); await cajas.nth(7).blur(); assert.equal(await cajas.nth(3).inputValue(), '2.25');
  // Aviso de privacidad: casilla e icono sin texto; el icono abre el aviso y no se pierde lo capturado
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/priv-grad.png' });
  await mg.locator('button[aria-label="Leer el aviso de privacidad"]').click();
  const mp = page.locator('.modal:has(h2:text-is("Aviso de privacidad"))'); await mp.locator('text=Tus derechos').waitFor();
  if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/priv-aviso.png' });
  await mp.locator('.modal-acciones button:text-is("Cerrar")').click(); assert.equal(await cajas.nth(7).inputValue(), '2.25');
  await mg.locator('.grad-priv input').check();
  await mg.locator('button:text-is("Guardar graduación")').click();
  await mc.locator('.btn-enlace:text-is("Editar graduación")').waitFor();
  await mc.locator('label:has-text("Parentesco") input').check();
  await mc.locator('label:has(span:text-is("Acompañante")) input').fill('Rosa');
  await mc.locator('select').selectOption('Hijo(a)');
  await mc.locator('button:text-is("Añadir al recibo")').click();
  await page.waitForSelector('.btn:has-text("👤 Luis Lopez")');
  const cli = await page.evaluate(async () => (await (await import('/js/db.js')).todos('clientes')).find((c) => c.nombre === 'Luis Lopez'));
  assert.equal(cli.edad, 35); assert.equal(cli.diabetes, true); assert.equal(cli.graduacion.od.esf, -1.5);
  assert.equal(cli.graduacion.od.cil, -0.75); assert.equal(cli.graduacion.od.eje, 92); assert.equal(cli.graduacion.od.add, 2.25); assert.equal(cli.graduacion.oi.add, 2.25); assert.equal(cli.graduacion.oi.esf, 2);
  assert.equal(cli.parentesco.relacion, 'Hijo(a)');
  assert.equal(cli.privacidad.version, '2026-12-26'); assert.ok(cli.privacidad.fecha);
  paso('Agregar cliente (óptica): datos, graduación OD/OI, parentesco y se añade al recibo');
  await page.click('.btn:has-text("👤 Luis Lopez")');
  await page.waitForSelector('.modal:has(h2:text-is("Añadir cliente al ticket"))');
  assert.ok(await page.locator('.cli-seccion:text-is("Clientes recientes")').count()); assert.ok(await page.locator('.cli-actual:has-text("Luis Lopez")').count());
  await page.click('.cli-actual .btn-icono');
  await page.waitForSelector('.modal:has(h2:text-is("Agregar cliente"))');
  assert.equal(await page.locator('.modal label:has(span:text-is("Nombre")) input').inputValue(), 'Luis Lopez');
  await page.click('.modal button:text-is("Quitar del recibo")');
  await page.waitForSelector('.btn:has-text("👤 Cliente")');
  paso('el cliente se puede quitar del recibo');

  // Con mica monofocal en el recibo, la adición no se habilita
  await page.evaluate(async () => { const d = await import('/js/db.js'); await d.guardar('productos', { id: 'monof1', nombre: 'Monofocal', precio: 10000, costo: 0, activo: true, creado: new Date().toISOString() }); location.hash = '#ajustes'; });
  await page.evaluate(() => { location.hash = '#venta'; });
  await page.evaluate(() => { localStorage.setItem('interactia_vista', 'todo'); location.hash = '#ajustes'; });
  await page.evaluate(() => { location.hash = '#venta'; });
  await page.waitForSelector('.prod:has-text("Monofocal")');
  await page.locator('.prod:has-text("Monofocal")').first().click();
  await page.click('.btn-cab.usuario');
  await page.click('button:text-is("AÑADIR CLIENTE NUEVO")');
  const mc2 = page.locator('.modal:has(h2:text-is("Agregar cliente"))'); await mc2.waitFor();
  await mc2.locator('.btn-enlace').click();
  const mg2 = page.locator('.modal:has(h2:text-is("Graduación"))'); await mg2.waitFor();
  assert.equal(await mg2.locator('.grad-num').nth(3).isDisabled(), true); assert.equal(await mg2.locator('.grad-num').nth(7).isDisabled(), true);
  assert.equal(await mg2.locator('.grad-num').nth(0).isDisabled(), false);
  await mg2.locator('button:text-is("Cancelar")').click(); await mc2.locator('button:text-is("Cancelar")').click();
  await page.evaluate(() => localStorage.removeItem('interactia_vista'));
  paso('con mica monofocal en el recibo la adición queda deshabilitada');

  // ---- Recibo actual, $0 oculto, cotización, plazos, anticipo y dividir
  const nuevaVenta = async () => { await page.evaluate(() => { location.hash = '#ajustes'; }); await page.evaluate(() => { location.hash = '#venta'; }); await page.waitForSelector('.prod:has-text("Marco QA")'); };
  await page.evaluate(async () => { const d = await import('/js/db.js'); const mk = (id, nombre, precio) => ({ id, nombre, precio, costo: 0, activo: true, creado: new Date().toISOString() }); await d.guardar('productos', mk('qa1', 'Marco QA', 50000)); await d.guardar('productos', mk('qa2', 'CR-W', 0)); localStorage.setItem('interactia_vista', 'todo'); });
  await nuevaVenta();
  if (await page.locator('.tk-l').count()) { await page.click('.btn:has-text("Vaciar")'); await page.click('.modal .btn.primario, .modal .btn.peligro').catch(() => {}); }
  await page.click('.prod:has-text("Marco QA")'); await page.click('.prod:has-text("CR-W")');
  assert.equal(await page.locator('.tk-l:has-text("CR-W")').count(), 0); assert.equal(await page.locator('.tk-l:has-text("Marco QA")').count(), 1);
  paso('un artículo en $0 (CR-W) no sale en el ticket');
  // cotización
  await page.click('.btn:has-text("Cotizaciones")');
  await page.click('.modal .btn:text-is("Guardar ticket como cotización")');
  await page.waitForSelector('.modal:has-text("Cotización guardada")');
  assert.match(await page.locator('.modal .ticket').innerText(), /Vigencia: 15 días/);
  assert.equal((await page.locator('.modal .ticket').innerText()).includes('CR-W'), false);
  const cot = await page.evaluate(async () => (await (await import('/js/db.js')).todos('cuentas')).find((c) => c.tipo === 'cotizacion'));
  assert.ok(cot && cot.vence > new Date(Date.now() + 55 * 86400000).toISOString() && cot.vence < new Date(Date.now() + 65 * 86400000).toISOString());
  await page.click('.modal .btn.primario:has-text("Listo")');
  const borradas = await page.evaluate(async () => { const d = await import('/js/db.js'); const s = await import('/js/servicios.js'); const c = (await d.todos('cuentas')).find((x) => x.tipo === 'cotizacion'); c.vence = '2020-01-01T00:00:00.000Z'; await d.guardar('cuentas', c); const n = await s.limpiarCotizaciones(); return [n, (await d.todos('cuentas')).filter((x) => x.tipo === 'cotizacion').length]; });
  assert.deepEqual(borradas, [1, 0]);
  paso('cotización con vigencia de 15 días; se conserva 2 meses y luego se borra sola');
  // recibo actual + plazos + anticipo
  await nuevaVenta();
  await page.click('.prod:has-text("Marco QA")'); await page.click('.prod:has-text("CR-W")');
  await page.click('.btn.enorme:has-text("Cobrar")'); await page.waitForSelector('.recibo-actual');
  assert.equal(await page.locator('.recibo-actual .ra-linea:has-text("CR-W")').count(), 0);
  assert.equal(await page.locator('.ra-suc').count(), 1);
  const esDueno = /Dueño|Gus|Admin/i.test(await page.locator('.franja').innerText());
  assert.equal(await page.locator('.ra-suc select').count(), esDueno ? 1 : 0, 'solo dueño y administrador eligen la sucursal');
  paso('Recibo actual: sin CR-W; selector de sucursal solo para dueño/administrador (' + (esDueno ? 'dueño' : 'vendedor') + ')');
  await page.click('.plazos-btn'); await page.waitForSelector('.plazos-lista');
  await page.click('.plazo-op:has-text("3 meses")'); await page.click('.modal-acciones .btn.primario:has-text("Usar este plazo")');
  assert.match(await page.locator('.ra-total').innerText(), /552\.49/);
  paso('pago a 3 meses: $500 pasa a $552.49 (comisión incluida)');
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar")');
  await page.waitForSelector('.cobro2');
  await page.click('.btn.anticipo');
  await page.locator('.cobro2 input[aria-label="Importe"]').first().fill('100');
  assert.equal(await page.locator('.cobro2 input[aria-label="Importe programado"]').inputValue(), '400.00');
  assert.match(await page.locator('.meses-det').innerText(), /110\.50/);
  await page.click('.modal-acciones .btn.primario:has-text("Registrar anticipo")');
  await page.waitForSelector('.modal:has-text("Anticipo registrado")');
  const vp = await page.evaluate(async () => (await (await import('/js/db.js')).todos('ventas')).find((v) => v.estado === 'pendiente'));
  assert.equal(vp.saldo, 40000); assert.equal(vp.total, 51050); assert.equal(vp.pagos[0].plazo.meses, 3); assert.equal(vp.pagos[0].monto, 11050);
  await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  paso('anticipo de $100 a 3 meses: la comisión es solo de ese pago y quedan $400 por cobrar');
  await page.evaluate(() => { location.hash = '#reportes'; });
  await page.click('.fila-lista:has-text("PENDIENTE")');
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar saldo")');
  await page.waitForSelector('.cobro2');
  await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")');
  await page.waitForFunction(async () => (await (await import('/js/db.js')).todos('ventas')).every((v) => v.estado !== 'pendiente'));
  paso('cobrar el saldo deja el recibo completado');
  // dividir: la diferencia se llena sola
  await nuevaVenta();
  await page.click('.prod:has-text("Marco QA")');
  await page.click('.btn.enorme:has-text("Cobrar")'); await page.waitForSelector('.recibo-actual');
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar")'); await page.waitForSelector('.cobro2');
  await page.click('.cobro-botones .btn:text-is("Dividir")');
  const imps = page.locator('.cobro2 input[aria-label="Importe"]');
  await imps.nth(0).fill('200');
  assert.equal(await imps.nth(1).inputValue(), '300.00');
  await page.locator('.cobro2 select').nth(1).selectOption('tarjeta');
  await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")');
  await page.waitForSelector('.modal:has-text("Venta registrada")');
  const vd = await page.evaluate(async () => (await (await import('/js/db.js')).todos('ventas')).sort((a, b) => b.folio - a.folio)[0]);
  assert.equal(vd.pagos.length, 2); assert.equal(vd.pagos[1].monto, 30000);
  await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  paso('dividir el pago: al escribir $200 el otro importe se llena con $300');
  // cada pago con su propio plazo
  const ultima = () => page.evaluate(async () => (await (await import('/js/db.js')).todos('ventas')).sort((a, b) => b.folio - a.folio)[0]);
  await nuevaVenta();
  await page.click('.prod:has-text("Marco QA")');
  await page.click('.btn.enorme:has-text("Cobrar")'); await page.waitForSelector('.recibo-actual');
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar")'); await page.waitForSelector('.cobro2');
  assert.equal(await page.locator('.meses').count(), 0, 'en efectivo no hay meses');
  await page.locator('.cobro2 select').first().selectOption('tarjeta');
  assert.equal(await page.locator('.meses').count(), 1);
  await page.click('.cobro-botones .btn:text-is("Dividir")');
  await imps.nth(0).fill('200');
  await page.locator('.meses').nth(0).locator('.mes-op:text-is("3")').click();
  await page.locator('.meses').nth(1).locator('.mes-op:text-is("12")').click();
  assert.equal(await imps.nth(0).inputValue(), '200.00'); assert.equal(await imps.nth(1).inputValue(), '300.00');
  assert.match(await page.locator('.total-com').innerText(), /591\.42/);
  await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")');
  await page.waitForSelector('.modal:has-text("Venta registrada")');
  const tkM = await page.locator('.modal .ticket').innerText();
  assert.match(tkM, /3 pagos mensuales de/); assert.match(tkM, /12 pagos mensuales de/);
  const vm = await ultima();
  assert.deepEqual(vm.pagos.map((x) => [x.monto, x.plazo.meses]), [[22100, 3], [37042, 12]].map((x) => x));
  assert.equal(vm.total, vm.pagos.reduce((a, x) => a + x.monto, 0)); assert.equal(vm.saldo, 0);
  await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  paso('dividir en dos plazos distintos: cada pago con su comisión y el total cuadra');
  // anticipo con IVA: al abrirlo el saldo debe conservar el IVA; el saldo se puede pagar a meses
  await nuevaVenta();
  await page.click('.prod:has-text("Marco QA")');
  await page.click('.btn.enorme:has-text("Cobrar")'); await page.waitForSelector('.recibo-actual');
  await page.click('.recibo-actual input[type=checkbox]'); await page.waitForFunction(() => /580/.test(document.querySelector('.ra-total').innerText));
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar")'); await page.waitForSelector('.cobro2');
  await page.click('.btn.anticipo'); await imps.first().fill('100');
  await page.click('.modal-acciones .btn.primario:has-text("Registrar anticipo")');
  await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  await page.click('.pend-btn.ant'); await page.click('.modal button.fila-btn');
  await page.waitForSelector('.recibo-actual:has-text("Saldo por cobrar")');
  assert.match(await page.locator('.ra-total').last().innerText(), /480\.00/);
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar saldo")'); await page.waitForSelector('.cobro2');
  await page.locator('.cobro2 select').first().selectOption('tarjeta'); await page.click('.mes-op:text-is("6")');
  await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")');
  await page.waitForSelector('.modal:has-text("Venta registrada")');
  const vi = await ultima();
  assert.equal(vi.estado, 'completada'); assert.equal(vi.impuestos[0].monto, 8000); assert.equal(vi.pagos[1].plazo.meses, 6);
  assert.equal(vi.total, vi.pagos.reduce((a, x) => a + x.monto, 0)); assert.equal(vi.total, 58000 + vi.recargo);
  await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  paso('anticipo con IVA: el saldo conserva el IVA y se puede pagar a meses');
  await page.evaluate(() => localStorage.removeItem('interactia_vista'));
  // Agregar cliente con tres botones
  await page.click('.btn-cab.usuario');
  await page.click('button:text-is("AÑADIR CLIENTE NUEVO")');
  const m3 = page.locator('.modal:has(h2:text-is("Agregar cliente"))'); await m3.waitFor();
  assert.equal(await m3.locator('.modal-acciones .btn').count(), 3);
  await m3.locator('label:has(span:text-is("Nombre")) input').fill('ana perez');
  await m3.locator('label:has(span:text-is("Teléfono")) input').fill('5511111111');
  await m3.locator('.modal-acciones .btn:text-is("Añadir cliente")').click();
  const ana = await page.evaluate(async () => (await (await import('/js/db.js')).todos('clientes')).find((c) => c.nombre === 'Ana Perez'));
  assert.ok(ana);
  paso('Agregar cliente tiene 3 botones; "Añadir cliente" lo guarda sin ponerlo en el recibo');

  // ---- Tickets simultáneos, cotizaciones y anticipos a la vista en el mostrador
  await page.evaluate(() => localStorage.setItem('interactia_vista', 'todo'));
  await nuevaVenta();
  if (await page.locator('.tk-l').count()) { await page.click('.btn:has-text("Vaciar")'); await page.click('.modal .btn.primario, .modal .btn.peligro').catch(() => {}); }
  await page.click('.prod:has-text("Marco QA")');
  await page.click('.btn:has-text("Mostrador 1")');
  await page.waitForSelector('.modal:has(h2:text-is("Mostradores adicionales"))');
  await page.click('.modal .btn.primario:text-is("+ Más mostrador")');
  await page.waitForSelector('.btn:has-text("Mostrador 2")');
  assert.equal(await page.locator('.tk-l').count(), 0);
  await page.click('.prod:has-text("Monofocal")');
  await page.click('.btn:has-text("Mostrador 2")');
  await page.click('.modal button.fila-btn:has-text("Mostrador 1")');
  await page.waitForSelector('.tk-l:has-text("Marco QA")');
  assert.equal(await page.locator('.tk-l:has-text("Monofocal")').count(), 0);
  paso('Mostradores adicionales: Mostrador 2 aparte; al volver al 1 cada uno conserva sus datos');
  await page.click('.btn:has-text("Mostrador 1")'); await page.click('.modal button.fila-btn:has-text("Mostrador 2")');
  await page.waitForSelector('.tk-l:has-text("Monofocal")');
  await page.click('.btn:has-text("Vaciar")'); await page.click('.modal .btn.primario, .modal .btn.peligro').catch(() => {});
  await page.click('.btn:has-text("Mostrador 2")'); await page.click('.modal button.fila-btn:has-text("Mostrador 1")');
  await page.waitForSelector('.tk-l:has-text("Marco QA")');
  await page.click('.btn:has-text("Cotizaciones")'); await page.click('.modal .btn:text-is("Guardar ticket como cotización")');
  await page.click('.modal .btn.primario:text-is("Listo")');
  await page.waitForSelector('.pend-btn.cot .pend-n:text-is("1")');
  assert.equal(await page.locator('.tk-l').count(), 0);
  await page.click('.pend-btn.cot');
  await page.click('.modal button.fila-btn');
  await page.waitForSelector('.tk-l:has-text("Marco QA")');
  paso('Cotizaciones: botón abajo en el mostrador, se ven en filas y al tocarlas se cargan al ticket');
  await page.click('.btn.enorme:has-text("Cobrar")'); await page.waitForSelector('.recibo-actual');
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar")'); await page.waitForSelector('.cobro2');
  await page.click('.btn.anticipo');
  await page.locator('.cobro2 input[aria-label="Importe"]').first().fill('100');
  await page.click('.modal-acciones .btn.primario:has-text("Registrar anticipo")');
  await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  await page.waitForSelector('.pend-btn.ant .pend-n:text-is("1")');
  await page.click('.pend-btn.ant'); await page.click('.modal button.fila-btn');
  await page.waitForSelector('.recibo-actual:has-text("Saldo por cobrar")');
  await page.click('.modal-acciones .btn.primario:has-text("Cobrar saldo")'); await page.waitForSelector('.cobro2');
  await page.click('.modal-acciones .btn.primario:has-text("Registrar pago total")');
  await page.click('.modal .btn.primario:is(:text-is("Compartir"), :text-is("Listo"))');
  await page.waitForSelector('.pend-btn.ant .pend-n:text-is("0")');
  paso('Anticipos: botón abajo, lista en filas y desde ahí se cobra el saldo');
  // armazón o micas obligan a poner cliente; accesorios permiten Cliente mostrador
  await page.evaluate(async () => { const d = await import('/js/db.js'); await d.guardar('categorias', { id: 'cArm', nombre: 'Armazones', orden: 1 }); await d.guardar('categorias', { id: 'cAcc', nombre: 'Accesorios', orden: 2 }); await d.guardar('productos', { id: 'qa3', nombre: 'Armazón QA', precio: 30000, costo: 0, activo: true, categoriaId: 'cArm', creado: new Date().toISOString() }); await d.guardar('productos', { id: 'qa4', nombre: 'Estuche QA', precio: 5000, costo: 0, activo: true, categoriaId: 'cAcc', creado: new Date().toISOString() }); });
  await nuevaVenta();
  await page.click('.prod:has-text("Armazón QA")');
  await page.click('.btn.enorme:has-text("Cobrar")');
  await page.waitForSelector('.modal:has(h2:text-is("Añadir cliente al ticket"))');
  assert.equal(await page.locator('button:text-is("CLIENTE MOSTRADOR")').count(), 0);
  await page.click('.modal .btn:text-is("Cerrar")');
  await page.click('.btn:has-text("Vaciar")'); await page.click('.modal .btn.primario, .modal .btn.peligro').catch(() => {});
  await page.click('.prod:has-text("Estuche QA")');
  await page.click('.btn:has-text("Cliente")');
  await page.click('button:text-is("CLIENTE MOSTRADOR")');
  await page.waitForSelector('.btn:has-text("Cliente mostrador")');
  paso('armazón/micas exigen cliente; con accesorios existe "Cliente mostrador"');
  await page.click('.btn:has-text("Vaciar")'); await page.click('.modal .btn.primario, .modal .btn.peligro').catch(() => {});
  await page.evaluate(() => localStorage.removeItem('interactia_vista'));

  // Cliente nuevo: el asistente de bienvenida deja una app limpia con artículos de ejemplo de su tipo
  const ctx2 = await browser.newContext({ viewport: { width: 412, height: 860 } });
  const nuevo = await ctx2.newPage();
  nuevo.on('pageerror', (e) => errores.push(e.message));
  await nuevo.goto(base);
  await nuevo.waitForSelector('.bienvenida');
  await nuevo.click('text=Empezar');
  await nuevo.waitForSelector('.pin-msg:has-text("Escribe el nombre")');
  await nuevo.locator('.bienvenida input[type=text]').fill('Taquería El Güero');
  await nuevo.click('.bienv-tipo[data-tipo="taqueria"]');
  await nuevo.click('text=Empezar');
  await nuevo.waitForSelector('.venta');
  assert.match(await nuevo.locator('.franja').innerText(), /Taquería El Güero/);
  assert.doesNotMatch(await nuevo.locator('body').innerText(), /MX Óptica/);
  await nuevo.click('.cat-fila:has-text("Tacos")');
  await nuevo.waitForSelector('.prod:has-text("Taco de pastor")');
  assert.equal(await nuevo.locator('.prod').count(), 5);
  // Icono de óptica en un artículo: se elige en el editor y se ve en el Mostrador
  await nuevo.evaluate(() => { location.hash = '#catalogo'; });
  await nuevo.click('button[aria-label="Ver artículos de Tacos"]');
  await nuevo.click('button[aria-label="Editar Taco de pastor"]');
  await nuevo.click('.icono-op[title="Etiqueta"]');
  await nuevo.click('.modal-acciones .primario');
  await nuevo.waitForSelector('.toast.ok');
  await nuevo.evaluate(() => { location.hash = '#venta'; });
  await nuevo.click('.cat-fila:has-text("Tacos")');
  await nuevo.waitForSelector('.prod:has-text("Taco de pastor") .art-ico svg');
  paso('un artículo puede tener icono y se ve en el Mostrador');
  await ctx2.close();
  paso('cliente nuevo: bienvenida, nombre, tipo Taquería y catálogo de ejemplo sin rastro de MX Óptica');

  assert.deepEqual(errores.filter((e) => !/net::ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e)), []);
  paso('sin errores en consola');
  console.log('\nTODO BIEN');
} catch (e) {
  console.error('\n✗ FALLÓ:', e.message);
  await page.screenshot({ path: '/tmp/claude-0/s/206654790104/scratchpad/fallo.png' }).catch(() => {});
  console.error('errores consola:', errores);
  process.exitCode = 1;
} finally { await browser.close(); srv.close(); }
