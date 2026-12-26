// Copia en Drive con un Google simulado: la ventana de Google SOLO se abre al tocar el botón de la copia.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { servir } from '../tools/servir.mjs';
import assert from 'node:assert/strict';

const srv = await servir(8097), base = 'http://localhost:8097/';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
const page = await ctx.newPage(); page.setDefaultTimeout(8000);
const paso = (t) => console.log('✓', t);
await ctx.addInitScript(() => {
  window.ventanas = 0; window.googleFalla = true;
  window.google = { accounts: { oauth2: { revoke() {}, initTokenClient: (o) => ({ requestAccessToken() {
    window.ventanas++;
    // como en el celular: la ventana tapa la app y al cerrarse la app vuelve a verse
    setTimeout(() => { if (window.googleFalla) o.error_callback({ type: 'popup_closed' }); else o.callback({ access_token: 'prueba', expires_in: 3600 }); document.dispatchEvent(new Event('visibilitychange')); }, 30);
  } }) } } };
});
await ctx.route('https://www.googleapis.com/**', (r) => r.fulfill({ json: { files: [{ id: 'f1', name: 'x' }], id: 'f1' } }));
const tocar = async (n) => { for (let i = 0; i < n; i++) { await page.locator('.contenido, main, body').first().click({ position: { x: 5, y: 300 } }); await page.waitForTimeout(120); } };
const abrir = async () => { await page.goto(base + '?perfil=mxoptica'); await page.waitForSelector('.btn-cab.usuario'); };
try {
  await abrir();
  // Primera conexión: el ID ya viene con la app, solo se toca Conectar
  await page.evaluate(() => { window.idUsado = ''; const o = window.google.accounts.oauth2.initTokenClient; window.google.accounts.oauth2.initTokenClient = (x) => { window.idUsado = x.client_id; return o(x); }; window.googleFalla = false; location.hash = '#ajustes/respaldo'; });
  await page.waitForSelector('text=Sin conectar'); assert.equal(await page.locator('text=ID de cliente').count(), 0); if (process.env.FOTOS) { await page.locator('button:has-text("Conectar con Google Drive")').scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.FOTOS + '/drive-conectar.png' }); }
  await page.click('button:has-text("Conectar con Google Drive")'); await page.waitForSelector('text=Última copia en Drive'); assert.match(await page.evaluate(() => window.idUsado), /^\d+-\w+\.apps\.googleusercontent\.com$/);
  paso('se conecta sin escribir el ID');
  await page.evaluate(async () => { const d = await import('/js/db.js'); await d.guardarAjuste('drive_client_id', 'prueba.apps.googleusercontent.com'); await d.guardarAjuste('drive', { conectado: true, ultima: '2026-01-01T00:00:00.000Z' }); });
  await page.reload(); await page.waitForTimeout(3600);
  await tocar(6);
  assert.equal(await page.evaluate(() => window.ventanas), 0, 'se abrió la ventana de Google sin pedirla');
  paso('tocar la pantalla 6 veces no abre ninguna ventana de Google');
  const barra = page.locator('.aviso-top:has-text("copia")');
  await barra.waitFor(); if (process.env.FOTOS) await page.screenshot({ path: process.env.FOTOS + '/drive.png' });
  await barra.locator('button:has-text("Guardar copia")').click(); await page.waitForSelector('.toast.error');
  assert.equal(await page.evaluate(() => window.ventanas), 1); await tocar(4);
  assert.equal(await page.evaluate(() => window.ventanas), 1);
  paso('si Google falla, avisa y no vuelve a abrirse sola');
  await page.evaluate(() => { window.googleFalla = false; });
  await barra.locator('button:has-text("Guardar copia")').click(); await page.waitForSelector('.toast.ok:has-text("Copia guardada")');
  assert.equal(await barra.isVisible(), false);
  const u = await page.evaluate(async () => (await (await import('/js/db.js')).ajuste('drive')).ultima); assert.ok(Date.now() - Date.parse(u) < 60000);
  paso('un toque en el botón guarda la copia y quita el aviso');
  await page.evaluate(async () => { await (await import('/js/db.js')).guardarAjuste('drive', { conectado: true, ultima: '2026-01-01T00:00:00.000Z' }); });
  await page.reload(); await barra.waitFor(); await barra.locator('button:has-text("Más tarde")').click();
  await page.reload(); await page.waitForTimeout(3600); assert.equal(await barra.isVisible(), false);
  paso('"Más tarde" quita el aviso por ese día');
  // con PIN: en la pantalla de PIN y con vendedor no sale; con el dueño sí
  await page.evaluate(async () => {
    const a = await import('/js/acceso.js'); const l = [await a.crearEmpleado([], { nombre: 'Gus', rol: 'dueno', pin: '1111' })];
    l.push(await a.crearEmpleado(l, { nombre: 'Ana', rol: 'vendedor', pin: '2222' })); await a.guardarPersonal(l); localStorage.removeItem('drive_mas_tarde');
  });
  const pin = async (d) => { for (const n of d) await page.click(`.pin-teclado button[aria-label="${n}"]`); await page.waitForSelector('.pin', { state: 'detached' }); };
  await page.reload(); await page.waitForSelector('.pin'); await page.waitForTimeout(3400);
  assert.equal(await page.locator('.aviso-top:has-text("copia")').evaluateAll((l) => l.filter((x) => !x.hidden).length), 0);
  await pin('2222'); await page.waitForTimeout(500); assert.equal(await barra.isVisible(), false);
  await page.reload(); await page.waitForSelector('.pin'); await pin('1111'); await barra.waitFor();
  assert.equal(await page.evaluate(() => window.ventanas), 0);
  paso('el aviso solo lo ve el dueño; ni el vendedor ni la pantalla de PIN');
  console.log('\nTODO BIEN (drive)');
} catch (e) { console.error('\n✗ FALLÓ:', e.message); process.exitCode = 1; } finally { await browser.close(); srv.close(); }
