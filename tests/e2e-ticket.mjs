// Ticket en el celular: a color, completo en pantalla al ancho del rollo, y PDF de 58 u 80 mm (nunca carta).
import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; const { chromium } = createRequire(import.meta.url)('playwright'); import { servir } from '../tools/servir.mjs';
import { writeFileSync } from 'node:fs';
const P = 8099, F = process.env.FOTOS, s = await servir(P), b = await chromium.launch();
try {
  const x = await b.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await x.newPage(); p.setDefaultTimeout(8000);
  const errores = []; p.on('pageerror', (e) => errores.push(e.message));
  await p.addInitScript(() => { window.print = () => { window.impreso = (window.impreso || 0) + 1; }; navigator.canShare = () => true; navigator.share = async (d) => { window.compartido = d.files[0]; }; });
  await p.goto(`http://localhost:${P}/?perfil=mxoptica`); await p.waitForSelector('.btn-cab.usuario');
  const abre = (jefe) => p.evaluate(async (jefe) => {
    const t = await import('/js/ticket.js'), cfg = { app: { negocio: { nombre: 'MX Óptica', logo: 'icons/logo.png', pie_ticket: '¡Gracias por su compra!' }, sucursales: [{ nombre: 'Plaza Uno', direccion: 'Calle de Ejemplo 123, Centro', telefono: '5500000000' }] } };
    const v = { folio: 'D-1', fecha: '2027-01-01T20:21:00Z', estado: 'completada', sucursal: 'Plaza Uno', clienteNombre: 'Arturo Prueba', lineas: [{ nombre: 'Marca Uno', cantidad: 1, precio: 230000, subtotal: 230000, promo: 15, descuento: 34500, neto: 195500 }], subtotal: 195500, descuento: 0, impuestos: [{ nombre: 'IVA', tasa: 16, monto: 31280 }], total: 226780, pagos: [{ nombre: 'Efectivo', monto: 226780 }] };
    window.nodo = t.ticketNodo(v, cfg); await Promise.all([...window.nodo.querySelectorAll('img')].map((i) => i.decode())); document.body.append(window.nodo); window.filtro = getComputedStyle(window.nodo.querySelector('.tk-logo')).filter; window.nodo.remove();
    t.imprimirNodo(window.nodo, jefe);
  }, jefe);
  const boton = (t) => p.locator('.modal').last().locator(`.modal-acciones .btn:text-is("${t}")`).click();
  // ¿La imagen lleva color? (algún punto donde rojo y azul difieren mucho)
  const color = () => p.evaluate(async () => { const i = document.querySelector('.vista-ticket'); await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const q = c.getContext('2d'); q.drawImage(i, 0, 0); const d = q.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k + 2] - d[k] > 60) n++; return n; });
  const pdf = async (mm) => {
    await boton(`PDF ${mm} mm`); await p.waitForFunction((n) => window.compartido?.name === n, `ticket-${mm}mm.pdf`);
    const t = Buffer.from(await p.evaluate(async () => [...new Uint8Array(await window.compartido.arrayBuffer())])), q = t.toString('latin1'), [, w, a] = q.match(/MediaBox\[0 0 ([\d.]+) ([\d.]+)\]/);
    if (F) writeFileSync(`${F}/compartido-${mm}.pdf`, t);
    assert.ok(Math.abs(w * 25.4 / 72 - mm) < 0.2); assert.ok(a * 25.4 / 72 < 200);
    const xr = Number(q.match(/startxref\n(\d+)/)[1]); assert.equal(q.slice(xr, xr + 4), 'xref'); q.slice(xr).match(/\d{10} 00000 n/g).forEach((l, i) => assert.ok(q.slice(Number(l.slice(0, 10))).startsWith(`${i + 1} 0 obj`)));
  };
  await abre(true); await p.click('.modal .fila-lista:has-text("58 mm")'); await p.waitForSelector('.vista-ticket');
  assert.equal(await p.evaluate(() => window.filtro), 'none'); assert.ok(await color() > 500);
  console.log('✓ el logotipo sale a color, en pantalla y en la imagen');
  const caja = await p.locator('.vista-ticket').boundingBox(); assert.ok(caja.width > 350 && caja.y + caja.height < 915, JSON.stringify(caja)); if (F) await p.screenshot({ path: `${F}/ticket-58.png` });
  await pdf(58); console.log('✓ 58 mm: el ticket se ve completo en la pantalla y el PDF mide 58 mm');
  await boton('Cambiar papel'); await p.click('.modal .fila-lista:has-text("80 mm")'); await p.waitForSelector('.vista-ticket[alt="Ticket de 80 mm"]'); await p.waitForTimeout(150); assert.equal(await p.locator('.vista-ticket').count(), 1); if (F) await p.screenshot({ path: `${F}/ticket-80.png` });
  await pdf(80); console.log('✓ 80 mm: igual');
  await boton('🖨 Imprimir'); await p.waitForFunction(() => window.impreso === 1); await p.evaluate(() => { dispatchEvent(new Event('afterprint')); document.querySelector('.modal-fondo').remove(); });
  await abre(false); await p.waitForSelector('.vista-ticket'); assert.equal(await p.locator('.modal-acciones .btn:has-text("PDF")').count(), 0); console.log('✓ el vendedor solo imprime: no puede sacar el PDF');
  assert.deepEqual(errores, []); console.log('\nTODO BIEN (ticket)');
} catch (e) { console.log('\n✗ FALLÓ:', e.message); process.exitCode = 1; }
await b.close(); s.close();
