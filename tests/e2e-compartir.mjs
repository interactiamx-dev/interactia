// Tres celulares y el servidor real en local: lo que cambia el dueño llega solo a los demás.
// Necesita una vez: cd servidor && npm install
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
const base = 'http://localhost:8091/', U = 'http://127.0.0.1:8796', dir = mkdtempSync(join(tmpdir(), 'interactia-')), paso = (t) => console.log('✓', t);
const web = await servir(8091);
const w = spawn('npx', ['wrangler', 'dev', '--local', '--port', '8796', '--inspector-port', '9296', '--ip', '127.0.0.1', '--persist-to', dir, '--var', 'LOCAL:1', '--var', 'ORIGENES:http://localhost:8091', '--show-interactive-dev-session=false'], { cwd: 'servidor', detached: true, stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
const browser = await chromium.launch(); const errores = [];
const hasta = async (f, que) => { for (let i = 0; i < 80; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 150)); } throw new Error('no llegó: ' + que); };
async function aparato(quien, precio, extra) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 }), p = await ctx.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (x) => errores.push(quien + ': ' + x.message));
  await p.goto(base + '?perfil=mxoptica'); await p.waitForSelector('.btn-cab.usuario');
  await p.evaluate(async ([precio, extra]) => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js');
    await d.guardar('categorias', { id: 'k', nombre: 'Accesorios', orden: 1 }); await d.guardar('productos', { id: 'p', nombre: 'Estuche QA', precio, costo: 1234, existencia: precio / 100, activo: true, categoriaId: 'k' });
    if (extra) await d.guardar('productos', { id: 'viejo', nombre: extra, precio: 100, costo: 0, activo: true, categoriaId: 'k' });
    await d.guardar('ventas', { id: 'v' + precio, folio: 1, fecha: new Date().toISOString(), estado: 'completada', lineas: [], pagos: [], total: 1, subtotal: 1 });
    await d.borrar('ajustes', 'inv_base'); // como un celular que viene de antes: existencias contadas sin movimientos
    const l = []; for (const [n, r, pin] of [['Gus', 'dueno', '1111'], ['Ana', 'vendedor', '2222']]) l.push({ ...(await a.crearEmpleado(l, { nombre: n, rol: r, pin })), id: n, sucursal: 'todas' }); await a.guardarPersonal(l);
  }, [precio, extra]);
  p.entrar = async (pin) => { await p.waitForSelector('.pin'); for (const n of pin) await p.click(`.pin-teclado button[aria-label="${n}"]`); await p.waitForSelector('.pin', { state: 'detached' }); };
  p.sinc = () => p.evaluate(async () => (await import('/js/sinc.js')).sincronizar());
  p.prods = () => p.evaluate(async () => Object.fromEntries((await (await import('/js/db.js')).todos('productos')).map((x) => [x.nombre, x])));
  p.db = (f, ...a) => p.evaluate(async ([f, a]) => (await import('/js/db.js'))[f](...a), [f, a]);
  p.unir = (codigo) => p.evaluate(async ([u, c]) => { const s = await import('/js/servidor.js'); if (c) await s.unirse(u, c); else await s.reclamar(u, 'MX', 'Celular de Gus'); }, [U, codigo]);
  return p;
}
try {
  await hasta(async () => (await fetch(U + '/estado').catch(() => ({}))).ok, 'servidor');
  const [gus, adi, ana] = await Promise.all([aparato('Gus', 5000), aparato('Adi', 100, 'Sobrante Adi'), aparato('Ana', 200, 'Sobrante Ana')]);
  await gus.unir(); const cod = (r) => gus.evaluate(async (r) => (await (await import('/js/servidor.js')).invitar(r, 'Celular ' + r)).codigo, r);
  await adi.unir(await cod('administrador')); await ana.unir(await cod('vendedor'));
  await ana.sinc(); assert.ok((await ana.prods())['Sobrante Ana'], 'antes de que el dueño comparta no se toca nada');
  await gus.sinc(); await Promise.all([adi.sinc(), ana.sinc()]);
  for (const p of [adi, ana]) { const x = await p.prods(); assert.deepEqual(Object.keys(x), ['Estuche QA']); assert.equal(x['Estuche QA'].precio, 5000); }
  await adi.sinc();
  assert.deepEqual((await adi.db('todos', 'ventas')).map((v) => v.id).sort(), ['v100', 'v200', 'v5000']);
  assert.equal((await adi.prods())['Estuche QA'].costo, 1234); assert.equal('costo' in (await ana.prods())['Estuche QA'], false); assert.equal((await ana.prods())['Estuche QA'].existencia, 50);
  paso('el catálogo del dueño llega a los tres; al vendedor sin costos, y las ventas de todos se juntan');

  // Como quedó un celular con la versión 0.9.58: conectado, pero sin ventas compartidas y con las suyas sin mandar
  await adi.evaluate(async () => { const d = await import('/js/db.js'), s = await d.ajuste('sinc'); delete s.alcance; for (const k of Object.keys(s.marcas)) if (k.startsWith('ventas/')) delete s.marcas[k];
    await d.transaccion(['ventas', 'ajustes'], async (tx) => { for (const id of ['v200', 'v5000']) await tx.borrar('ventas', id); await tx.guardar('ventas', { id: 'antes', folio: 9, fecha: '2026-12-20T00:00:00Z', estado: 'completada', lineas: [], pagos: [], total: 5 }); await tx.guardar('ajustes', { id: 'sinc', valor: s }); }, { silencio: true }); });
  await adi.reload(); await adi.waitForSelector('.pin'); await adi.sinc(); await gus.sinc();
  assert.equal((await adi.db('todos', 'ventas')).length, 4); assert.ok(await gus.db('obtener', 'ventas', 'antes'));
  paso('un celular que viene de la versión anterior manda sus ventas y recibe las demás');

  // De verdad, con pantallas: el dueño guarda y el otro celular lo ve sin tocar nada
  await Promise.all([gus, ana].map((p) => p.reload())); await gus.entrar('1111'); await ana.entrar('2222');
  await gus.db('guardar', 'productos', { ...(await gus.prods())['Estuche QA'], precio: 7700 });
  await gus.db('guardar', 'productos', { id: 'n', nombre: 'Gotas QA', precio: 900, costo: 5, activo: true, categoriaId: 'k' });
  await hasta(async () => !(await gus.evaluate(async () => { const s = (await (await import('/js/db.js')).ajuste('sinc')); return !s.marcas['productos/n']; })), 'envío solo del dueño');
  await ana.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await hasta(async () => (await ana.prods())['Gotas QA'] && (await ana.prods())['Estuche QA'].precio === 7700, 'cambio en Ana');
  await ana.click('.cat-fila:has-text("Accesorios")'); await ana.waitForSelector('.prod:has-text("$77.00")');
  paso('un precio nuevo y un artículo nuevo se mandan y llegan solos');

  await ana.db('guardar', 'productos', { ...(await ana.prods())['Estuche QA'], precio: 1 }); await ana.sinc(); assert.equal((await ana.prods())['Estuche QA'].precio, 7700);
  await ana.db('borrar', 'productos', 'n'); await ana.sinc(); assert.ok((await ana.prods())['Gotas QA']);
  paso('si en el celular del vendedor se cambia algo, regresa a como lo tiene el dueño');

  // Sin internet
  await adi.context().setOffline(true); await adi.db('guardar', 'productos', { ...(await adi.prods())['Estuche QA'], precio: 8800 }); await adi.sinc();
  await gus.db('borrar', 'productos', 'n'); await gus.sinc(); await adi.context().setOffline(false); await adi.sinc(); await Promise.all([gus.sinc(), ana.sinc()]);
  for (const p of [gus, adi, ana]) { const x = await p.prods(); assert.deepEqual(Object.keys(x), ['Estuche QA']); assert.equal(x['Estuche QA'].precio, 8800); }
  paso('lo cambiado sin internet se manda al volver, y lo eliminado se elimina en todos');

  // Personal: un vendedor dado de baja ya no puede entrar en ningún celular
  await ana.evaluate(() => { window.antes = 1; }); await gus.db('guardar', 'ajustes', { id: 'personal', valor: (await gus.db('ajuste', 'personal')).filter((e) => e.id === 'Gus') }); await gus.sinc(); await ana.sinc();
  assert.deepEqual((await ana.db('ajuste', 'personal')).map((e) => e.nombre), ['Gus']); assert.equal(await ana.evaluate(() => window.antes), 1);
  paso('el personal también se comparte, sin reiniciar la app a medio uso');

  // Respaldo: restaurar no pierde la conexión ni se lleva la marca interna
  const r = await gus.evaluate(async () => { const b = await import('/js/respaldo.js'), r = await b.armarRespaldo(); const tiene = r.datos.ajustes.some((a) => a.id === 'sinc'); r.datos.productos[0].precio = 4200; await b.restaurarRespaldo(r); return tiene; });
  assert.equal(r, false); await gus.sinc(); await ana.sinc(); assert.equal((await ana.prods())['Estuche QA'].precio, 4200);
  await gus.evaluate(() => { location.hash = '#ajustes/servidor'; }); await gus.waitForSelector('text=/Al día/'); if (process.env.FOTOS) await gus.screenshot({ path: process.env.FOTOS + '/compartir.png' });
  paso('restaurar un respaldo en el celular del dueño lo reparte a todos');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (compartir)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message, e.stack?.split('\n')[1], errores); process.exitCode = 1; }
finally { await browser.close(); web.close(); try { process.kill(-w.pid); } catch { /* ya cerró */ } rmSync(dir, { recursive: true, force: true }); }
