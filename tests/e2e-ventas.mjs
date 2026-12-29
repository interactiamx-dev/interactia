// Tres celulares venden a la vez, con y sin internet: nada se pierde ni se repite, y cada sucursal ve lo suyo.
// Necesita una vez: cd servidor && npm install
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
const base = 'http://localhost:8092/', U = 'http://127.0.0.1:8797', dir = mkdtempSync(join(tmpdir(), 'interactia-')), paso = (t) => console.log('✓', t);
const web = await servir(8092);
const w = spawn('npx', ['wrangler', 'dev', '--local', '--port', '8797', '--inspector-port', '9297', '--ip', '127.0.0.1', '--persist-to', dir, '--var', 'LOCAL:1', '--var', 'ORIGENES:http://localhost:8092', '--show-interactive-dev-session=false'], { cwd: 'servidor', detached: true, stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
const browser = await chromium.launch(); const errores = [];
const hasta = async (f, que) => { for (let i = 0; i < 80; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 150)); } throw new Error('no llegó: ' + que); };
async function aparato(quien, precio, extra) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 }), p = await ctx.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (x) => errores.push(quien + ': ' + x.message));
  await p.goto(base + '?perfil=mxoptica'); await p.waitForSelector('.btn-cab.usuario');
  await p.evaluate(async ([precio, extra]) => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js');
    await d.guardar('categorias', { id: 'k', nombre: 'Accesorios', orden: 1 }); await d.guardar('productos', { id: 'p', nombre: 'Estuche QA', precio, costo: 1234, existencia: precio / 100, activo: true, categoriaId: 'k' });
    if (extra) await d.guardar('productos', { id: 'viejo', nombre: extra, precio: 100, costo: 0, activo: true, categoriaId: 'k' });
    await d.guardarAjuste('sucursales', [{ id: 's1', nombre: 'Plaza Bravo' }, { id: 's2', nombre: 'Centro' }]);
    await d.borrar('ajustes', 'inv_base'); // como un celular que viene de antes: existencias contadas sin movimientos
    const l = []; for (const [n, r, pin, suc] of [['Gus', 'dueno', '1111', 'todas'], ['Ana', 'vendedor', '2222', 's1'], ['Bet', 'vendedor', '3333', 's2']]) l.push({ ...(await a.crearEmpleado(l, { nombre: n, rol: r, pin })), id: n, sucursal: suc }); await a.guardarPersonal(l);
  }, [precio, extra]);
  p.entrar = async (pin) => { await p.waitForSelector('.pin'); for (const n of pin) await p.click(`.pin-teclado button[aria-label="${n}"]`); await p.waitForSelector('.pin', { state: 'detached' }); };
  p.sinc = () => p.evaluate(async () => (await import('/js/sinc.js')).sincronizar());
  p.prods = () => p.evaluate(async () => Object.fromEntries((await (await import('/js/db.js')).todos('productos')).map((x) => [x.nombre, x])));
  p.db = (f, ...a) => p.evaluate(async ([f, a]) => (await import('/js/db.js'))[f](...a), [f, a]);
  p.unir = (codigo) => p.evaluate(async ([u, c]) => { const s = await import('/js/servidor.js'); if (c) await s.unirse(u, c); else await s.reclamar(u, 'MX', 'Celular de Gus'); }, [U, codigo]);
  p.ventas = () => p.db('todos', 'ventas');
  // La misma función que usa el botón de cobrar
  p.vender = (nombre, monto, anticipo) => p.evaluate(async ([nombre, monto, anticipo]) => {
    const [c, s, a, d] = await Promise.all(['config', 'servicios', 'acceso', 'db'].map((m) => import(`/js/${m}.js`))), cfg = await c.cargarConfig(), u = (await a.cargarPersonal()).find((e) => e.nombre === nombre), x = (await d.todos('productos'))[0];
    return s.registrarVenta(cfg, { lineas: [{ productoId: x.id, nombre: x.nombre, cantidad: 1, precio: x.precio, costo: x.costo || 0, vendidoPor: 'pieza' }], clienteId: 'c1', clienteNombre: 'Cli' }, [{ metodo: 'efectivo', monto }], u, anticipo ? { anticipo: true, programados: [] } : {});
  }, [nombre, monto, anticipo]);
  p.saldo = (id) => p.evaluate(async (id) => { const [c, s] = await Promise.all(['config', 'servicios'].map((m) => import(`/js/${m}.js`))); const v = await (await import('/js/db.js')).obtener('ventas', id); return s.cobrarSaldo(await c.cargarConfig(), id, [{ metodo: 'efectivo', monto: v.saldo }]); }, id);
  return p;
}
try {
  await hasta(async () => (await fetch(U + '/estado').catch(() => ({}))).ok, 'servidor');
  const [gus, ana, bet] = await Promise.all([aparato('Gus', 5000), aparato('Ana', 5000), aparato('Bet', 5000)]), foto = (p, n) => (process.env.FOTOS ? p.screenshot({ path: `${process.env.FOTOS}/ventas-${n}.png` }) : null);
  await gus.unir(); const cod = (n) => gus.evaluate(async (n) => (await (await import('/js/servidor.js')).invitar('vendedor', n)).codigo, n);
  await ana.unir(await cod('Celular de Ana')); await bet.unir(await cod('Celular de Bet')); await gus.sinc(); await Promise.all([ana.sinc(), bet.sinc()]);
  const todos = async () => { for (let i = 0; i < 2; i++) await Promise.all([gus, ana, bet].map((p) => p.sinc())); };

  // La dueña de la lista: el dueño elige la sucursal de cada aparato en su pantalla
  await gus.reload(); await gus.entrar('1111'); await gus.evaluate(() => { location.hash = '#ajustes/servidor'; });
  for (const [n, s] of [['Ana', 's1'], ['Bet', 's2']]) { await gus.selectOption(`select[aria-label="Sucursal de Celular de ${n}"]`, s); await gus.waitForSelector('.toast.ok:has-text("Sucursal guardada")'); await gus.waitForSelector('.toast', { state: 'detached' }); }
  assert.equal(await gus.locator('select[aria-label="Sucursal de Celular de Ana"]').inputValue(), 's1'); await foto(gus, 'aparatos');

  await Promise.all([ana, bet].map((p) => p.context().setOffline(true)));
  const [va, vb] = await Promise.all([ana.vender('Ana', 5000), bet.vender('Bet', 5000)]); const vg = await gus.vender('Gus', 5000);
  assert.deepEqual([vg.folio, va.folio, vb.folio], ['A-1', 'B-1', 'C-1']); await Promise.all([ana, bet].map((p) => p.context().setOffline(false))); await todos();
  const g = await gus.ventas(); assert.deepEqual(g.map((v) => v.folio).sort(), ['A-1', 'B-1', 'C-1']); assert.ok(g.every((v) => v.lineas[0].costo === 1234));
  assert.deepEqual((await ana.ventas()).map((v) => v.folio), ['B-1']); assert.deepEqual((await bet.ventas()).map((v) => v.folio), ['C-1']);
  paso('venden a la vez sin internet: folios distintos, el dueño ve todo con costos y cada vendedor solo su sucursal');

  await gus.evaluate(() => { location.hash = '#reportes'; }); await gus.waitForSelector('.fila-lista:has-text("Recibo #B-1"):has-text("Plaza Bravo")'); await gus.click('.btn:has-text("Resumen y comisiones")'); await gus.waitForSelector('.modal .tarjeta:has-text("$150.00")'); await foto(gus, 'reporte'); await gus.click('.modal-acciones .btn:text-is("Cerrar")');
  paso('el reporte del dueño suma las ventas de los tres celulares');

  await ana.db('guardar', 'clientes', { id: 'c1', nombre: 'Cli', telefono: '2290000000', creado: new Date().toISOString() }); await todos(); await todos(); assert.equal((await bet.db('todos', 'clientes')).length, 0); assert.equal((await gus.db('todos', 'clientes'))[0].sucursal, 'Plaza Bravo'); assert.equal((await ana.db('todos', 'clientes'))[0].sucursal, 'Plaza Bravo');
  await gus.evaluate(() => { location.hash = '#clientes'; }); await gus.click('.fila-lista:has-text("Cli"):has-text("📍 Plaza Bravo")'); await gus.click('.modal .btn:text-is("✎ Editar datos")'); await gus.waitForSelector('.modal select:has(option:text-is("Centro"))'); await foto(gus, 'cliente'); await gus.click('.modal-acciones .btn:text-is("Cancelar")'); await gus.click('.modal-acciones .btn:text-is("Cerrar")'); await foto(gus, 'clientes');
  await ana.evaluate(async () => { const [c, s] = await Promise.all(['config', 'servicios'].map((m) => import(`/js/${m}.js`))); return s.guardarCotizacion(await c.cargarConfig(), { lineas: [{ nombre: 'x', cantidad: 1, precio: 100 }], sucursalId: 's1' }); });
  await ana.db('guardar', 'cuentas', { id: 'abierto', tipo: 'ticket', lineas: [], fecha: new Date().toISOString() }); await todos();
  assert.deepEqual((await gus.db('todos', 'cuentas')).map((c) => c.folioCot), ['B-1']); assert.equal((await bet.db('todos', 'cuentas')).length, 0);
  paso('clientes y cotizaciones por sucursal, con su etiqueta para el dueño; el recibo abierto en el mostrador se queda en su celular');

  // El mismo anticipo cobrado en dos celulares sin internet
  const an = await ana.vender('Ana', 2000, true); await todos(); assert.equal((await gus.ventas()).find((v) => v.id === an.id).saldo, 3000);
  await Promise.all([gus, ana].map((p) => p.context().setOffline(true))); await Promise.all([gus.saldo(an.id), ana.saldo(an.id)]); await Promise.all([gus, ana].map((p) => p.context().setOffline(false))); await todos();
  for (const p of [gus, ana]) { const v = (await p.ventas()).find((x) => x.id === an.id); assert.equal(v.pagos.length, 3); assert.equal(v.estado, 'completada'); assert.equal(v.sobrepago, 3000); }
  await gus.evaluate(() => { location.hash = '#venta'; }); await gus.waitForSelector('.cat-fila'); await gus.evaluate(() => { location.hash = '#reportes'; }); await gus.click('.fila-lista:has-text("Cobrado dos veces")'); await gus.waitForSelector('.modal:has-text("Sobran $30.00")'); await foto(gus, 'doble'); await gus.click('.modal-acciones .btn:text-is("Cerrar")');
  paso('cobro doble: no se pierde ningún pago y se avisa cuánto sobra');

  // Un aparato que cambia de sucursal
  await gus.evaluate(async () => { const s = await import('/js/servidor.js'); const a = (await s.aparatos()).find((x) => x.nombre === 'Celular de Bet'); await s.sucursalAparato(a.id, 's1'); }); await todos();
  assert.deepEqual((await bet.ventas()).map((v) => v.folio).sort(), ['B-1', 'B-2', 'C-1']);
  paso('al cambiarle la sucursal a un aparato, recibe lo de su nueva sucursal');

  // Se desconecta, cobra y se vuelve a conectar
  const an2 = await ana.vender('Ana', 1000, true); await todos(); await ana.evaluate(() => localStorage.removeItem('interactia_servidor')); await ana.saldo(an2.id); const suelta = await ana.vender('Ana', 5000);
  await ana.unir(await cod('Celular nuevo de Ana')); await todos(); await gus.sinc(); const f = await gus.ventas(); assert.equal(f.find((v) => v.id === an2.id).estado, 'completada'); assert.ok(f.some((v) => v.id === suelta.id));
  paso('lo vendido y cobrado mientras un aparato estuvo desconectado también llega');

  await gus.evaluate(async () => { const s = await import('/js/servidor.js'); const l = await s.aparatos(); await s.sucursalAparato(l.find((x) => x.nombre === 'Celular nuevo de Ana').id, 's1'); await s.sucursalAparato(l.find((x) => x.nombre === 'Celular de Bet').id, 's2'); });
  // Inventario: cada sucursal el suyo, vendiendo a la vez sin internet
  const inv = (p) => p.evaluate(async () => { const x = (await (await import('/js/db.js')).todos('productos'))[0]; return { t: x.existencia, ...x.stock }; });
  const serv = (p, f, ...a) => p.evaluate(async ([f, a]) => { await (await import('/js/servicios.js'))[f](...a); }, [f, a]);
  const arrancar = await gus.db('todos', 'movimientos'); assert.equal(arrancar.filter((m) => m.tipo === 'base').length, 1);
  await gus.evaluate(async () => { const d = await import('/js/db.js'), p = (await d.todos('productos'))[0]; await d.guardar('productos', { ...p, seguirInventario: true }); });
  const pid = (await gus.db('todos', 'productos'))[0].id; assert.equal((await inv(gus))[''], 50);
  await serv(gus, 'pasarExistencia', pid, '', 'Plaza Bravo', 30); await serv(gus, 'pasarExistencia', pid, '', 'Centro', 20); await todos();
  assert.deepEqual(await inv(gus), { t: 50, '': 0, 'Plaza Bravo': 30, Centro: 20 }); assert.deepEqual([(await inv(ana)).t, (await inv(ana)).Centro], [30, undefined]);
  await Promise.all([gus, ana, bet].map((p) => p.context().setOffline(true))); const vi = await ana.vender('Ana', 5000); await bet.vender('Bet', 5000); await serv(gus, 'ajustarExistencia', pid, 'sumar', 5, 'Compra', 'Plaza Bravo');
  await Promise.all([gus, ana, bet].map((p) => p.context().setOffline(false))); await todos(); assert.deepEqual(await inv(gus), { t: 53, '': 0, 'Plaza Bravo': 34, Centro: 19 }); assert.equal((await inv(ana))['Plaza Bravo'], 34);
  // Los dos cancelan el mismo recibo sin internet: la pieza regresa una sola vez
  await Promise.all([gus, ana].map((p) => p.context().setOffline(true))); await Promise.all([gus, ana].map((p) => serv(p, 'anularVenta', vi.id, 'cancelada'))); await Promise.all([gus, ana].map((p) => p.context().setOffline(false))); await todos();
  for (const p of [gus, ana]) assert.equal((await inv(p))['Plaza Bravo'], 35);
  await gus.evaluate(() => { location.hash = '#inventario'; }); await gus.waitForSelector('.fila-lista:has-text("Plaza Bravo: 35 · Centro: 19")'); await foto(gus, 'inventario');
  await gus.click('.fila-lista .btn:text-is("Pasar")'); await gus.fill('.modal input[type=number]', '2'); await foto(gus, 'pasar'); await gus.click('.modal-acciones .btn:text-is("Pasar")'); await gus.waitForSelector('.fila-lista:has-text("Plaza Bravo: 33 · Centro: 21")');
  await gus.click('.chip:text-is("Centro")'); await gus.click('.chip:text-is("Historial")'); await gus.waitForSelector('.fila-lista:has-text("Llegó de Plaza Bravo")'); await foto(gus, 'historial'); await todos();
  paso('inventario por sucursal: vender y surtir a la vez cuadra, y cancelar dos veces regresa una sola pieza');

  // Existencia escrita en el artículo: por sucursal, y si se vende mientras se edita la venta no se pierde
  await gus.evaluate(() => { location.hash = '#catalogo'; }); await gus.fill('main input[type=search]', 'Estuche QA'); await gus.click('button[aria-label="Editar Estuche QA"]');
  const ex = (s) => gus.locator('.modal label.campo', { hasText: 'Existencia actual · ' + s }).locator('input'); assert.deepEqual([await ex('Plaza Bravo').inputValue(), await ex('Centro').inputValue()], ['33', '21']);
  await ex('Plaza Bravo').fill('40'); await ex('Centro').scrollIntoViewIfNeeded(); await foto(gus, 'existencia'); await serv(gus, 'ajustarExistencia', pid, 'restar', 1, 'Venta mientras edita', 'Plaza Bravo');
  await gus.click('.modal-acciones .btn:text-is("Guardar")'); await gus.waitForSelector('.modal', { state: 'detached' }); assert.deepEqual([(await inv(gus))['Plaza Bravo'], (await inv(gus)).Centro], [39, 21]);
  assert.ok((await gus.db('todos', 'movimientos')).some((m) => m.motivo === 'Cambio desde Catálogo' && m.cantidad === 7)); await serv(gus, 'ajustarExistencia', pid, 'fijar', 33, 'Regresa', 'Plaza Bravo'); await todos();
  paso('la existencia se escribe en el artículo, por sucursal, y queda en el historial');

  // Orden de clientes: el de la venta más reciente primero, no alfabético
  await gus.db('guardar', 'clientes', { id: 'c2', nombre: 'Aaa', telefono: '2291111111', creado: '2026-01-01T00:00:00Z' }); await gus.db('guardar', 'clientes', { id: 'c3', nombre: 'Bbb', telefono: '2292222222', creado: '2026-02-01T00:00:00Z' });
  await gus.db('guardar', 'ventas', { ...(await gus.ventas())[0], id: 'vc3', clienteId: 'c3', clienteNombre: 'Bbb', fecha: '2026-03-01T00:00:00Z' });
  await gus.evaluate(() => { location.hash = '#clientes'; }); await gus.waitForSelector('.fila-lista:has-text("Bbb")'); assert.deepEqual(await gus.locator('main .fila-lista .crece > strong').allInnerTexts(), ['Cli', 'Bbb', 'Aaa']); await foto(gus, 'orden');
  paso('clientes ordenados por su venta más reciente');
  for (const id of ['c2', 'c3']) await gus.db('borrar', 'clientes', id); await todos(); const cuantas = (await gus.ventas()).length;

  // Respaldo viejo en el celular del dueño: no borra ventas
  await gus.evaluate(async () => { const b = await import('/js/respaldo.js'), r = await b.armarRespaldo(); r.datos.ventas = []; r.datos.clientes = []; await b.restaurarRespaldo(r); }); await todos(); assert.equal((await gus.ventas()).length, cuantas); assert.equal((await gus.db('todos', 'clientes')).length, 1);
  paso('restaurar un respaldo no borra ventas ni clientes');

  // Empezar en tiempo real limpia los tres y reinicia la numeración
  await bet.context().setOffline(true); await bet.vender('Bet', 5000); await gus.evaluate(async () => (await import('/js/respaldo.js')).limpiarPruebas()); await todos(); await bet.context().setOffline(false); await todos();
  for (const p of [gus, ana, bet]) { assert.equal((await p.ventas()).length, 0); assert.equal((await p.db('todos', 'clientes')).length, 0); }
  assert.deepEqual([(await inv(gus))['Plaza Bravo'], (await inv(gus)).Centro, (await inv(bet)).Centro], [33, 22, 22]);
  assert.deepEqual([(await gus.vender('Gus', 5000)).folio, (await bet.vender('Bet', 5000)).folio], ['A-1', 'C-1']); await todos(); assert.equal((await gus.ventas()).length, 2);
  paso('empezar en tiempo real limpia todos los celulares, aun el que estaba sin internet');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (ventas)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message, e.stack?.split('\n').find((l) => l.includes('e2e-ventas')), errores); process.exitCode = 1; }
finally { await browser.close(); web.close(); try { process.kill(-w.pid); } catch { /* ya cerró */ } rmSync(dir, { recursive: true, force: true }); }
