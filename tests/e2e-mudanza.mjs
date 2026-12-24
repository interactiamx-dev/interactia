// La app entregada por el mismo servidor (mxoptica.interactia.app): un celular nuevo solo escribe el código y queda listo.
// Necesita una vez: cd servidor && npm install
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import assert from 'node:assert/strict';
import { servir } from '../tools/servir.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const viejo = 'http://localhost:8089/', nuevo = 'http://127.0.0.1:8798/', U = nuevo.slice(0, -1), dir = mkdtempSync(join(tmpdir(), 'interactia-')), paso = (t) => console.log('✓', t), errores = [];
const web = await servir(8089), w = spawn('npx', ['wrangler', 'dev', '--local', '--port', '8798', '--inspector-port', '9298', '--ip', '127.0.0.1', '--persist-to', dir, '--var', 'LOCAL:1', '--var', 'ORIGENES:http://localhost:8089,' + U, '--show-interactive-dev-session=false'], { cwd: 'servidor', detached: true, stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
const browser = await chromium.launch(), foto = (p, n) => (process.env.FOTOS ? p.screenshot({ path: `${process.env.FOTOS}/mudanza-${n}.png` }) : null);
const celular = async (n) => { const p = await (await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 })).newPage(); p.setDefaultTimeout(12000); p.on('pageerror', (e) => errores.push(n + ': ' + e.message)); return p; };
const db = (p, f, ...a) => p.evaluate(async ([f, a]) => (await import('/js/db.js'))[f](...a), [f, a]), pin = async (p, x) => { await p.waitForSelector('.pin'); for (const n of x) await p.click(`.pin-teclado button[aria-label="${n}"]`); await p.waitForSelector('.pin', { state: 'detached' }); };
try {
  for (let i = 0; i < 80 && !(await fetch(U + '/estado').catch(() => ({}))).ok; i++) await new Promise((r) => setTimeout(r, 150));
  // Celular actual, en la dirección vieja
  const a = await celular('viejo'); await a.goto(viejo + '?perfil=mxoptica'); await a.waitForSelector('.btn-cab.usuario');
  const codigo = await a.evaluate(async (U) => {
    const d = await import('/js/db.js'), c = await import('/js/acceso.js'), s = await import('/js/servidor.js');
    await d.guardar('categorias', { id: 'k', nombre: 'Accesorios', orden: 1 }); await d.guardar('productos', { id: 'p', nombre: 'Estuche QA', precio: 5000, costo: 100, activo: true, categoriaId: 'k' }); await d.guardar('clientes', { id: 'c1', nombre: 'Cli', telefono: '2290000000', creado: new Date().toISOString() });
    await d.guardarAjuste('negocio', { nombre: 'MX Óptica QA', logo: '' }); await c.guardarPersonal([await c.crearEmpleado([], { nombre: 'Gus', rol: 'dueno', pin: '1111' })]);
    await s.reclamar(U, 'MX', 'Celular de Gus'); await (await import('/js/sinc.js')).sincronizar(); return (await s.invitar('dueno', 'Gus nuevo')).codigo;
  }, U);
  // Celular nuevo, en la dirección nueva
  const b = await celular('nuevo'); await b.goto(nuevo); await b.waitForSelector('h1:text-is("Conecta este aparato")'); await foto(b, 'codigo');
  await b.fill('input[aria-label="Código"]', 'AAAABBBB'); await b.click('.btn:text-is("Conectar")'); await b.waitForSelector('.pin-msg:has-text("incorrecto")');
  await b.fill('input[aria-label="Código"]', codigo.replace(/(.{4})/, '$1 ').toLowerCase()); await b.click('.btn:text-is("Conectar")'); await pin(b, '1111'); await b.waitForSelector('.cat-fila, .cuadricula');
  assert.deepEqual([(await db(b, 'todos', 'productos'))[0].costo, (await db(b, 'todos', 'clientes')).length, (await db(b, 'ajuste', 'negocio')).nombre, await db(b, 'ajuste', 'perfil')], [100, 1, 'MX Óptica QA', 'mxoptica']);
  paso('celular nuevo: código, baja todo y pide el PIN de siempre');
  // Los dos siguen al día mientras dura el cambio
  await db(a, 'guardar', 'productos', { ...(await db(a, 'obtener', 'productos', 'p')), precio: 7700 }); for (const p of [a, b]) await p.evaluate(async () => (await import('/js/sinc.js')).sincronizar()); assert.equal((await db(b, 'obtener', 'productos', 'p')).precio, 7700);
  paso('la dirección vieja y la nueva comparten los datos');
  // Con la copia sin internet activa: el servidor siempre contesta fresco y la app abre sin señal
  await b.evaluate(() => navigator.serviceWorker.ready); await b.reload(); await pin(b, '1111'); await b.waitForFunction(() => !!navigator.serviceWorker.controller);
  const n = () => b.evaluate(async () => (await (await import('/js/servidor.js')).aparatos()).length); assert.equal(await n(), 2);
  await a.evaluate(async () => { const s = await import('/js/servidor.js'); const c = (await s.invitar('vendedor', 'Ana')).codigo; await fetch(s.conexion().url + '/unirse', { method: 'POST', body: JSON.stringify({ codigo: c }), headers: { 'Content-Type': 'application/json' } }); }); assert.equal(await n(), 3);
  assert.deepEqual(await b.evaluate(async () => { const o = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) o.push(new URL(r.url).pathname); return o.filter((x) => /estado|aparatos|recibos|yo$|^\/t\//.test(x)); }), []);
  await b.context().setOffline(true); await b.reload(); await pin(b, '1111'); await b.goto(nuevo + 'index.html'); await pin(b, '1111'); await b.goto(nuevo + 'otra'); await b.waitForSelector('.pin'); await b.context().setOffline(false);
  paso('las respuestas del servidor no se quedan guardadas y la app abre sin internet');
  for (const u of ['package.json', 'servidor/src/index.js', 'tests/e2e.mjs', '.git/config']) assert.equal((await fetch(nuevo + u)).status, 404, u);
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (mudanza)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message, e.stack?.split('\n').find((l) => l.includes('e2e-mudanza')), errores); process.exitCode = 1; }
finally { await browser.close(); web.close(); try { process.kill(-w.pid); } catch { /* ya cerró */ } rmSync(dir, { recursive: true, force: true }); }
