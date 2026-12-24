// Las versiones nuevas se ponen solas sin interrumpir, y el aviso de respaldo solo lo ve el dueño.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict';
const srv = await servir(8093), base = 'http://localhost:8093/', browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 } }); page.setDefaultTimeout(8000);
const errores = []; page.on('pageerror', (e) => errores.push(e.message));
const paso = (t) => console.log('✓', t);
const nueva = () => page.evaluate(() => { window.marca = 1; navigator.serviceWorker.dispatchEvent(new Event('controllerchange')); });
const sigue = () => page.evaluate(() => window.marca === 1);
const entrar = async (pin) => { for (const n of pin) await page.click(`.pin-teclado button[aria-label="${n}"]`); await page.waitForSelector('.pin', { state: 'detached' }); };
try {
  await page.clock.install();
  await page.goto(base + '?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario');
  await page.evaluate(async () => {
    const d = await import('/js/db.js'), a = await import('/js/acceso.js'); await navigator.serviceWorker.ready;
    await d.guardar('ventas', { id: 'v', folio: 1, fecha: new Date().toISOString(), estado: 'completada', lineas: [], pagos: [], total: 100, subtotal: 100 });
    const l = []; for (const [nombre, rol, pin] of [['Gus', 'dueno', '1111'], ['Ana', 'vendedor', '2222'], ['Adi', 'administrador', '3333']]) l.push({ ...(await a.crearEmpleado(l, { nombre, rol, pin })), sucursal: 'todas' });
    await a.guardarPersonal(l);
  });
  for (const [quien, pin, ve] of [['vendedor', '2222', false], ['administrador', '3333', false], ['dueño', '1111', true]]) {
    await page.reload(); await page.waitForSelector('.pin'); await entrar(pin); await page.waitForSelector('.cat-fila, .vacio, .cabecera-mostrador, h1');
    await page.clock.runFor(2000);
    assert.equal(await page.getByText('Aún no has hecho un respaldo').isVisible(), ve, quien);
  }
  paso('el aviso de respaldo solo lo ve el dueño');

  await nueva(); await page.clock.runFor(10000); assert.equal(await sigue(), true);
  assert.equal(await page.locator('text=Hay una versión nueva').count(), 0);
  paso('mientras se usa la app no se reinicia ni muestra aviso');
  await page.evaluate(() => { const m = document.createElement('div'); m.className = 'modal-fondo'; document.body.append(m); });
  await page.clock.fastForward(5 * 60000); await page.clock.runFor(6000); assert.equal(await sigue(), true);
  paso('con una ventana abierta (un cobro) tampoco, aunque pase el rato');
  const carga = page.waitForEvent('load'); await page.evaluate(() => document.querySelectorAll('.modal-fondo').forEach((m) => m.remove())); await page.clock.runFor(6000); await carga;
  paso('cerrada la ventana y sin tocar nada, se actualiza sola');
  await page.waitForSelector('.pin'); const otra = page.waitForEvent('load'); await nueva(); await otra;
  paso('en la pantalla del PIN se actualiza al momento');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (actualiza)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message, errores); process.exitCode = 1; }
finally { await browser.close(); srv.close(); }
