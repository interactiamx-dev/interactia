// Recibo (ticket) en pantalla y para imprimir.
import { h, money, fmtFecha, num } from './util.js';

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
      fila(`${num(l.cantidad)}${l.vendidoPor === 'peso' ? ' kg/l' : ''} × ${l.nombre}`, money(l.subtotal)),
      l.nota ? h('div', { class: 'tk-nota' }, '↳ ' + l.nota) : null)),
    h('hr'),
    fila('Subtotal', money(v.subtotal)),
    v.descuento ? fila('Descuento' + (v.descuentoInfo?.nombre ? ` (${v.descuentoInfo.nombre})` : ''), '−' + money(v.descuento)) : null,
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

export function imprimirNodo(nodo) {
  let zona = document.getElementById('zona-impresion');
  if (!zona) { zona = h('div', { id: 'zona-impresion' }); document.body.append(zona); }
  zona.replaceChildren(nodo.cloneNode(true));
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
  for (const x of [...v.lineas].sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99)).filter((x) => x.precio > 0)) l.push(`${num(x.cantidad)} × ${x.nombre}  ${money(x.subtotal)}`);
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

/** Convierte el ticket que se ve en pantalla en una imagen PNG (tal cual se ve). Regresa un Blob. */
export async function ticketImagen(nodo) {
  const w = nodo.offsetWidth, hh = nodo.offsetHeight, esc = 2, pad = 16;
  const copia = nodo.cloneNode(true);
  const orig = [nodo, ...nodo.querySelectorAll('*')], cop = [copia, ...copia.querySelectorAll('*')];
  orig.forEach((o, i) => { const cs = getComputedStyle(o); let t = ''; for (const k of cs) t += `${k}:${cs.getPropertyValue(k)};`; cop[i].setAttribute('style', t); });
  copia.style.margin = '0'; copia.style.border = '0'; copia.style.maxWidth = 'none';
  // El logotipo se incrusta como dato para que viaje dentro de la imagen
  for (const [i, o] of orig.entries()) {
    if (o.tagName !== 'IMG') continue;
    try {
      if (!o.complete) await o.decode();
      const c = document.createElement('canvas'); c.width = o.naturalWidth || 200; c.height = o.naturalHeight || 80;
      c.getContext('2d').drawImage(o, 0, 0); cop[i].setAttribute('src', c.toDataURL('image/png')); cop[i].style.filter = 'none';
    } catch { cop[i].remove(); }
  }
  copia.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hh}"><foreignObject x="0" y="0" width="100%" height="100%">${new XMLSerializer().serializeToString(copia)}</foreignObject></svg>`;
  const img = new Image();
  await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('No se pudo armar la imagen')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
  const cv = document.createElement('canvas'); cv.width = (w + pad * 2) * esc; cv.height = (hh + pad * 2) * esc;
  const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
  cx.drawImage(img, pad * esc, pad * esc, w * esc, hh * esc);
  return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('No se pudo crear la imagen'))), 'image/png'));
}

// Pagos a meses: cada pago lleva su plazo. Los recibos anteriores lo guardaban en toda la venta (v.plazos).
const nombrePago = (p) => p.nombre + (p.plazo ? ` a ${p.plazo.meses} meses` : '');
const mensualidad = (p) => Math.ceil(p.monto / p.plazo.meses);
const etiquetaRecargo = (v) => (v.plazos?.meses ? `Pago a ${v.plazos.meses} meses` : 'Comisión por pago a meses');
