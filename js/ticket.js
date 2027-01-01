// Recibo (ticket) en pantalla y para imprimir.
import { h, money, fmtFecha, num, abrirModal, toast } from './util.js';
import { rebajaLinea, importeLinea } from './calc.js';

/** Renglón «… de regalo −$» o «Descuento 15 % −$» que va bajo el artículo. */
/** Importe del renglón en pantalla: con descuento propio sale el precio normal tachado y lo que se cobra. */
export const verImporte = (l, sub) => { const n = importeLinea(l, sub); return n === sub ? money(sub) : [h('s', { class: 'antes' }, money(sub)), ' ', money(n)]; };
const antesDe = (x) => [`Precio normal ${money(x.subtotal)}`, `${rebajaLinea(x, x.subtotal).texto} −${money(rebajaLinea(x, x.subtotal).monto)}`]; // ticket: de cuánto era
export const textoRebaja = (l, sub) => { const r = rebajaLinea(l, sub); return r && h('div', { class: 'regalo' }, `${r.texto} −${money(r.monto)}`); };

export function ticketNodo(v, cfg) {
  const n = cfg.app.negocio;
  const suc = (cfg.app.sucursales || []).find((s) => s.nombre === v.sucursal);
  const direccion = suc?.direccion || (suc ? '' : n.direccion);
  const telefono = suc?.telefono || n.telefono;
  const fila = (a, b, cls) => h('div', { class: 'tk-fila ' + (cls || '') }, h('span', {}, a), h('span', {}, b));
  const estado = ['completada', 'cotizacion'].includes(v.estado) ? null : v.estado === 'pendiente' ? h('div', { class: 'tk-estado' }, 'ANTICIPO') : h('div', { class: 'tk-estado' }, v.estado === 'reembolsada' ? 'REEMBOLSADO' : 'CANCELADO');
  const tipo = cfg.app.tipos_pedido?.opciones?.find((o) => o.id === v.tipoPedido)?.nombre;
  return h('div', { class: 'ticket' },
    h('div', { class: 'tk-centro' },
      n.logo_ticket || n.logo ? h('img', { class: 'tk-logo', src: n.logo_ticket || n.logo, alt: n.nombre }) : null,
      n.logo_ticket || n.logo ? null : h('strong', {}, n.nombre),
      suc ? h('div', {}, suc.nombre) : null,
      direccion ? h('div', { class: 'tk-dir' }, direccion) : null,
      telefono ? h('div', {}, 'Tel. ' + telefono) : null,
      n.rfc ? h('div', {}, 'RFC ' + n.rfc) : null,
      v.cotizacion ? h('div', { class: 'tk-pago-total' }, 'COTIZACIÓN') : v.estado === 'completada' ? h('div', { class: 'tk-pago-total' }, 'PAGO TOTAL') : null),
    h('hr'),
    fila(v.cotizacion ? 'COTIZACIÓN ' + v.folio : 'Recibo #' + v.folio, fmtFecha(v.fecha)),
    v.clienteNombre ? h('div', { class: 'tk-fila' }, h('span', {}, 'Cliente'), h('strong', {}, v.clienteNombre)) : null,
    tipo ? fila('Tipo de pedido', tipo) : null,
    v.cuentaNombre && v.cuentaNombre !== v.clienteNombre ? fila('Cuenta', v.cuentaNombre) : null,
    estado,
    h('hr'),
    // Los artículos en $0 son referencias internas (ej. CR-W): no salen en el recibo
    [...v.lineas].sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99)).filter((l) => l.precio > 0).map((l) => h('div', { class: 'tk-linea' },
      fila(`${num(l.cantidad)}${l.vendidoPor === 'peso' ? ' kg/l' : ''} × ${l.nombre}`, money(importeLinea(l, l.subtotal))),
      importeLinea(l, l.subtotal) !== l.subtotal ? antesDe(l).map((t) => h('div', { class: 'tk-nota' }, t)) : rebajaLinea(l, l.subtotal) ? fila(rebajaLinea(l, l.subtotal).texto, '−' + money(rebajaLinea(l, l.subtotal).monto), 'tk-nota') : null,
      l.nota ? h('div', { class: 'tk-nota' }, '↳ ' + l.nota) : null)),
    h('hr'),
    // Los regalos y descuentos propios ya salen restados junto a su artículo
    fila('Subtotal', money(v.subtotal - (v.regalos || 0))),
    v.descuento - (v.regalos || 0) ? fila('Descuento' + (v.descuentoInfo?.nombre ? ` (${v.descuentoInfo.nombre})` : ''), '−' + money(v.descuento - (v.regalos || 0))) : null,
    v.impuestos.map((i) => fila(`${i.nombre} ${i.tasa}%${i.modo === 'incluido' ? ' (incl.)' : ''}`, money(i.monto))),
    v.recargo ? fila(etiquetaRecargo(v), money(v.recargo)) : null,
    fila('TOTAL', money(v.total), 'tk-total'),
    v.recargo && v.plazos?.meses && !v.saldo && v.pagos.length === 1 ? fila(`${v.plazos.meses} pagos mensuales de`, money(Math.ceil(v.total / v.plazos.meses)), 'tk-total') : null,
    v.pagos.map((p) => [fila(nombrePago(p), money(p.recibido ?? p.monto)),
      p.plazo ? fila(`${p.plazo.meses} pagos mensuales de`, money(mensualidad(p)), 'tk-total') : null]),
    v.cambio ? fila('Cambio', money(v.cambio)) : null,
    v.saldo ? fila('SALDO POR COBRAR', money(v.saldo), 'tk-total') : null,
    v.saldo ? (v.programados?.length ? v.programados : v.programado ? [v.programado] : []).filter((x) => x.fecha || x.monto).map((x, i) => fila(`Pago programado ${i + 1}${x.fecha ? ' · ' + x.fecha.split('-').reverse().join('/') : ''}`, money(x.monto || 0))) : null,
    v.opcionesMeses?.length ? h('div', { class: 'tk-meses' }, h('hr'), h('div', { class: 'tk-centro tk-total' }, 'O PÁGALO A MESES'),
      v.opcionesMeses.map((o) => h('div', {}, fila(`${o.meses} pagos de`, money(o.mensual), 'tk-total'), fila('Total a ' + o.meses + ' meses', money(o.total)))), h('hr')) : null,
    v.cotizacion ? h('div', { class: 'tk-centro tk-total' }, `Vigencia: ${v.cotizacion.vigenciaDias} días`) : null,
    v.cotizacion?.hasta ? h('div', { class: 'tk-centro' }, 'Válida hasta ' + new Date(v.cotizacion.hasta).toLocaleDateString('es-MX')) : null,
    v.nota ? h('div', { class: 'tk-nota' }, v.nota) : null,
    h('hr'),
    h('div', { class: 'tk-centro' }, v.cotizacion ? '' : n.pie_ticket || ''));
}

// Papel de la impresora de tickets de este aparato: 58 u 80 mm. Se pregunta la primera vez que se imprime.
const PAPEL = 'interactia_papel', papel = () => (['58', '80'].includes(localStorage.getItem(PAPEL)) ? Number(localStorage.getItem(PAPEL)) : null);
const rotulo = () => (papel() ? `🖨 Papel: ${papel()} mm · Cambiar` : '🖨 Elegir papel: 58 u 80 mm');
export const elegirPapel = () => new Promise((res) => {
  let hecho = false; const fin = (mm) => { if (!hecho) { hecho = true; if (mm) { localStorage.setItem(PAPEL, mm); document.querySelectorAll('.tk-papel button').forEach((b) => { b.textContent = rotulo(); }); } res(mm); } };
  const m = abrirModal({ titulo: 'Papel de tu impresora', cuerpo: h('div', { class: 'lista' }, h('p', { class: 'sub' }, 'Mide el ancho del rollo. Se guarda en este aparato y puedes cambiarlo en “Ver ticket”.'),
    [[58, 'Rollo angosto'], [80, 'Rollo ancho']].map(([mm, t]) => h('button', { class: 'fila-lista' + (papel() === mm ? ' actual' : ''), type: 'button', onclick: () => { fin(mm); m.cerrar(); } }, h('div', { class: 'crece' }, h('strong', {}, `${mm} mm`), h('div', { class: 'sub' }, t))))), acciones: [{ texto: 'Cancelar', onClick: () => fin(null) }] });
  new MutationObserver((_, o) => { if (!m.el.isConnected) { o.disconnect(); fin(null); } }).observe(document.body, { childList: true }); // la × o el gesto de regresar
});
/** Renglón "Papel: 58 mm · Cambiar". */
export function enlacePapel() {
  return h('div', { class: 'tk-papel' }, h('button', { class: 'btn-enlace', type: 'button', onclick: () => elegirPapel() }, rotulo()));
}

/** PDF de una sola hoja, del ancho del rollo y del largo del ticket (la imagen ocupa toda la hoja). */
async function ticketPdf(nodo, mm) {
  const jpg = await ticketImagen(nodo, mm, 'image/jpeg'), { width, height } = await createImageBitmap(jpg);
  const w = (mm * 72 / 25.4).toFixed(2), a = (mm * 72 / 25.4 * height / width).toFixed(2), dibujo = `q ${w} 0 0 ${a} 0 0 cm /T Do Q`;
  const partes = ['%PDF-1.4\n'], donde = []; let largo = partes[0].length;
  const pon = (...xs) => xs.forEach((x) => { partes.push(x); largo += x.size ?? x.length; });
  [['<</Type/Catalog/Pages 2 0 R>>'], ['<</Type/Pages/Kids[3 0 R]/Count 1>>'],
    [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${a}]/Resources<</XObject<</T 4 0 R>>>>/Contents 5 0 R>>`],
    [`<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.size}>>\nstream\n`, jpg, '\nendstream'],
    [`<</Length ${dibujo.length}>>\nstream\n${dibujo}\nendstream`]].forEach((o, i) => { donde.push(largo); pon(`${i + 1} 0 obj\n`, ...o, '\nendobj\n'); });
  const indice = largo;
  pon(`xref\n0 6\n0000000000 65535 f \n${donde.map((d) => String(d).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${indice}\n%%EOF`);
  return new Blob(partes, { type: 'application/pdf' });
}

/** En celular y tableta: el ticket completo en la pantalla, al ancho del rollo, antes de mandarlo a la impresora. */
async function vistaImpresion(nodo, mm, compartir) {
  const nombre = `ticket-${mm}mm.pdf`, url = URL.createObjectURL(await ticketImagen(nodo, mm));
  const pdf = compartir ? new File([await ticketPdf(nodo, mm)], nombre, { type: 'application/pdf' }) : null;
  const m = abrirModal({ titulo: `Ticket de ${mm} mm`, cuerpo: h('div', {}, h('img', { class: 'vista-ticket', src: url, alt: `Ticket de ${mm} mm` }),
    h('p', { class: 'sub' }, 'Al tocar Imprimir, elige arriba tu impresora. Si dice “Guardar como PDF”, Android lo pone en una hoja carta.')),
  acciones: [
    { texto: 'Cambiar papel', onClick: async () => { const otro = await elegirPapel(); if (!otro || otro === mm) return false; vistaImpresion(nodo, otro, compartir); } },
    pdf && { texto: `PDF ${mm} mm`, onClick: async () => {
      try { if (navigator.canShare?.({ files: [pdf] })) { await navigator.share({ files: [pdf] }); return false; } } catch (e) { if (e?.name === 'AbortError') return false; }
      const a = h('a', { href: URL.createObjectURL(pdf), download: nombre }); document.body.append(a); a.click(); a.remove(); toast('PDF del ticket guardado', 'ok'); return false;
    } },
    { texto: '🖨 Imprimir', clase: 'primario', onClick: async () => { await alPapel(nodo, mm); return false; } }].filter(Boolean) });
  m.el.classList.add('completa');
}

/** Imprime el ticket. `compartir`: este usuario puede sacar el PDF (el vendedor no comparte tickets). */
export async function imprimirNodo(nodo, compartir = false) {
  const mm = papel() || await elegirPapel(); if (!mm) return;
  if (!matchMedia('(pointer: coarse)').matches) return alPapel(nodo, mm);
  try { await vistaImpresion(nodo, mm, compartir); } catch { await alPapel(nodo, mm); }
}

/** Manda a imprimir en una hoja del ancho del rollo y del largo justo del ticket. */
async function alPapel(nodo, mm) {
  let zona = document.getElementById('zona-impresion');
  if (!zona) { zona = h('div', { id: 'zona-impresion' }); document.body.append(zona); }
  zona.replaceChildren(nodo.cloneNode(true)); zona.className = `papel-${mm} midiendo`;
  await Promise.all([...zona.querySelectorAll('img')].map((i) => i.decode?.().catch(() => {})));
  const largo = Math.ceil(zona.getBoundingClientRect().height * 25.4 / 96) + 1; zona.className = `papel-${mm}`;
  let hoja = document.getElementById('hoja-ticket'); if (!hoja) { hoja = h('style', { id: 'hoja-ticket' }); document.head.append(hoja); }
  hoja.textContent = `@page { size: ${mm}mm ${Math.max(largo, mm + 1)}mm; margin: 0; }`; // más larga que ancha, para que no salga acostada
  document.body.classList.add('imprimiendo');
  const limpiar = () => { document.body.classList.remove('imprimiendo'); zona.replaceChildren(); };
  window.addEventListener('afterprint', limpiar, { once: true });
  window.print();
}

/** El recibo como texto sencillo (para WhatsApp o compartir). */
export function textoRecibo(v, cfg) {
  const n = cfg.app.negocio;
  const l = [`*${n.nombre}*${v.sucursal ? ' · ' + v.sucursal : ''}`, `${v.cotizacion ? 'Cotización ' : 'Recibo #'}${v.folio} · ${fmtFecha(v.fecha)}`];
  if (v.clienteNombre) l.push(`Cliente: ${v.clienteNombre}`);
  if (v.estado === 'pendiente') l.push('*ANTICIPO*');
  l.push('');
  for (const x of [...v.lineas].sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99)).filter((x) => x.precio > 0)) l.push(`${num(x.cantidad)} × ${x.nombre}  ${money(importeLinea(x, x.subtotal))}`, ...(importeLinea(x, x.subtotal) !== x.subtotal ? antesDe(x).map((t) => '   ' + t) : [rebajaLinea(x, x.subtotal)].filter(Boolean).map((r) => `   ${r.texto}  −${money(r.monto)}`)));
  l.push('');
  if (v.recargo) l.push(`${etiquetaRecargo(v)}: ${money(v.recargo)}`);
  l.push(`*TOTAL ${money(v.total)}*`);
  if (v.recargo && v.plazos?.meses && !v.saldo && v.pagos.length === 1) l.push(`${v.plazos.meses} pagos mensuales de ${money(Math.ceil(v.total / v.plazos.meses))}`);
  for (const p of v.pagos || []) {
    l.push(`${nombrePago(p)}: ${money(p.recibido ?? p.monto)}`);
    if (p.plazo) l.push(`*${p.plazo.meses} pagos mensuales de ${money(mensualidad(p))}*`);
  }
  if (v.opcionesMeses?.length) {
    l.push('', '*O PÁGALO A MESES*');
    for (const o of v.opcionesMeses) l.push(`*${o.meses} pagos de ${money(o.mensual)}* (total ${money(o.total)})`);
  }
  if (v.saldo) l.push(`*Saldo por cobrar: ${money(v.saldo)}*`);
  const prog = (v.programados?.length ? v.programados : v.programado ? [v.programado] : []).filter((x) => x.fecha || x.monto);
  if (v.saldo) prog.forEach((x, i) => l.push(`Pago programado ${i + 1}${x.fecha ? ' · ' + x.fecha.split('-').reverse().join('/') : ''}: ${money(x.monto || 0)}`));
  if (n.pie_ticket && !v.cotizacion) { l.push(''); l.push(n.pie_ticket); }
  return l.join('\n');
}

/** Parte un texto en renglones que sí caben (las palabras muy largas se cortan). */
function renglones(cx, texto, ancho) {
  const out = []; let linea = '';
  for (let palabra of String(texto).split(/\s+/).filter(Boolean)) {
    const junto = linea ? linea + ' ' + palabra : palabra;
    if (cx.measureText(junto).width <= ancho) { linea = junto; continue; }
    if (linea) out.push(linea);
    while (palabra.length > 1 && cx.measureText(palabra).width > ancho) {
      let n = palabra.length - 1; while (n > 1 && cx.measureText(palabra.slice(0, n)).width > ancho) n--;
      out.push(palabra.slice(0, n)); palabra = palabra.slice(n);
    }
    linea = palabra;
  }
  if (linea) out.push(linea);
  return out;
}

/**
 * Convierte el ticket en una imagen PNG. Regresa un Blob.
 * Se dibuja renglón por renglón midiendo el texto, así no se enciman las letras en ningún celular.
 */
export async function ticketImagen(nodo, mm, tipo = 'image/png') {
  // El rollo de 58 mm solo imprime 48: lleva más margen y menos letras por renglón
  const [ANCHO, MARGEN] = mm === 58 ? [316, 27] : [340, 18], UTIL = ANCHO - MARGEN * 2, BASE = 13, ESC = mm ? 3 : 2;
  const pasos = [], medir = document.createElement('canvas').getContext('2d');
  let y = MARGEN;
  const fuente = (e) => `${e.peso} ${e.tam}px ui-monospace,Menlo,Consolas,monospace`;
  const escribir = (texto, x, alin, e, arriba) => {
    pasos.push((cx) => { cx.font = fuente(e); cx.fillStyle = e.color; cx.textAlign = alin; cx.fillText(texto, x, arriba + e.tam); });
  };
  const bloque = (texto, e, centro, sangria = 0) => {
    medir.font = fuente(e);
    for (const r of renglones(medir, texto, UTIL - sangria)) { escribir(r, centro ? ANCHO / 2 : MARGEN + sangria, centro ? 'center' : 'left', e, y); y += e.tam * 1.35; }
  };
  const fila = (nodoFila, e) => {
    const [a, b] = nodoFila.children, eb = b.tagName === 'STRONG' ? { ...e, peso: 800 } : e, sangria = nodoFila.classList.contains('tk-nota') ? 14 : 0;
    medir.font = fuente(eb);
    const der = renglones(medir, b.textContent, UTIL * 0.6), anchoDer = Math.max(0, ...der.map((r) => medir.measureText(r).width));
    medir.font = fuente(e);
    const izq = renglones(medir, a.textContent, UTIL - anchoDer - 8 - sangria);
    izq.forEach((r, i) => escribir(r, MARGEN + sangria, 'left', e, y + i * e.tam * 1.35));
    der.forEach((r, i) => escribir(r, ANCHO - MARGEN, 'right', eb, y + i * eb.tam * 1.35));
    y += Math.max(izq.length * e.tam, der.length * eb.tam) * 1.35;
  };
  const recorrer = async (el, estilo, centro) => {
    const c = el.classList, e = { ...estilo };
    if (c.contains('tk-total')) Object.assign(e, { peso: 800, tam: BASE * 1.1 });
    if (c.contains('tk-pago-total')) { Object.assign(e, { peso: 900, tam: BASE * 1.6 }); y += 5; }
    if (c.contains('tk-estado')) { Object.assign(e, { peso: 800 }); y += 7; }
    if (c.contains('tk-nota')) e.color = '#444';
    if (el.tagName === 'STRONG') e.peso = 800;
    centro = centro || c.contains('tk-centro') || c.contains('tk-estado');
    if (el.tagName === 'HR') {
      y += 6; const yy = y; y += 7;
      pasos.push((cx) => { cx.strokeStyle = '#888'; cx.lineWidth = 1; cx.setLineDash([4, 3]); cx.beginPath(); cx.moveTo(MARGEN, yy); cx.lineTo(ANCHO - MARGEN, yy); cx.stroke(); cx.setLineDash([]); });
    } else if (el.tagName === 'IMG') {
      try {
        if (!el.complete || !el.naturalWidth) await el.decode();
        const r = Math.min(UTIL * 0.7 / el.naturalWidth, 70 / el.naturalHeight) || 1, w = el.naturalWidth * r, h2 = el.naturalHeight * r, yy = y;
        pasos.push((cx) => cx.drawImage(el, (ANCHO - w) / 2, yy, w, h2)); y += h2 + 6;
      } catch { bloque(el.alt, { ...e, peso: 800 }, true); }
    } else if (c.contains('tk-fila') && el.children.length === 2) fila(el, e);
    else if (!el.children.length) {
      const arriba = y;
      bloque(el.textContent, e, centro, c.contains('tk-nota') ? 14 : 0);
      if (c.contains('tk-estado')) { const alto = y - arriba; pasos.push((cx) => { cx.strokeStyle = '#000'; cx.lineWidth = 2; cx.strokeRect(MARGEN, arriba - 2, UTIL, alto + 4); }); y += 6; }
    } else for (const hijo of el.children) await recorrer(hijo, e, centro);
  };
  await recorrer(nodo, { peso: 400, tam: BASE, color: '#000' }, false);

  const cv = document.createElement('canvas'); cv.width = ANCHO * ESC; cv.height = Math.ceil((y + MARGEN) * ESC);
  const cx = cv.getContext('2d'); cx.scale(ESC, ESC); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
  for (const p of pasos) p(cx);
  return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('No se pudo crear la imagen'))), tipo, 0.95));
}

// Pagos a meses: cada pago lleva su plazo. Los recibos anteriores lo guardaban en toda la venta (v.plazos).
export const nombrePago = (p) => p.nombre + (p.plazo ? ` a ${p.plazo.meses} meses` : '');
const mensualidad = (p) => Math.ceil(p.monto / p.plazo.meses);
export const etiquetaRecargo = (v) => (v.plazos?.meses ? `Pago a ${v.plazos.meses} meses` : 'Comisión por pago a meses');
