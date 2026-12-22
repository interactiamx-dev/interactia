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
      h('strong', {}, n.nombre),
      suc ? h('div', {}, suc.nombre) : null,
      direccion ? h('div', {}, direccion) : null,
      telefono ? h('div', {}, 'Tel. ' + telefono) : null,
      n.rfc ? h('div', {}, 'RFC ' + n.rfc) : null),
    h('hr'),
    fila(v.cotizacion ? 'COTIZACIÓN ' + v.folio : 'Recibo #' + v.folio, fmtFecha(v.fecha)),
    v.clienteNombre ? fila('Cliente', v.clienteNombre) : null,
    tipo ? fila('Tipo de pedido', tipo) : null,
    v.cuentaNombre ? fila('Cuenta', v.cuentaNombre) : null,
    estado,
    h('hr'),
    // Los artículos en $0 son referencias internas (ej. CR-W): no salen en el recibo
    v.lineas.filter((l) => l.precio > 0).map((l) => h('div', { class: 'tk-linea' },
      fila(`${num(l.cantidad)}${l.vendidoPor === 'peso' ? ' kg/l' : ''} × ${l.nombre}`, money(l.subtotal)),
      l.nota ? h('div', { class: 'tk-nota' }, '↳ ' + l.nota) : null)),
    h('hr'),
    fila('Subtotal', money(v.subtotal)),
    v.descuento ? fila('Descuento' + (v.descuentoInfo?.nombre ? ` (${v.descuentoInfo.nombre})` : ''), '−' + money(v.descuento)) : null,
    v.impuestos.map((i) => fila(`${i.nombre} ${i.tasa}%${i.modo === 'incluido' ? ' (incl.)' : ''}`, money(i.monto))),
    v.recargo ? fila(`Pago a ${v.plazos?.meses} meses`, money(v.recargo)) : null,
    fila('TOTAL', money(v.total), 'tk-total'),
    v.pagos.map((p) => fila(p.nombre, money(p.recibido ?? p.monto))),
    v.cambio ? fila('Cambio', money(v.cambio)) : null,
    v.saldo ? fila('SALDO POR COBRAR', money(v.saldo), 'tk-total') : null,
    v.saldo ? (v.programados?.length ? v.programados : v.programado ? [v.programado] : []).filter((x) => x.fecha || x.monto).map((x, i) => fila(`Pago programado ${i + 1}${x.fecha ? ' · ' + x.fecha.split('-').reverse().join('/') : ''}`, money(x.monto || 0))) : null,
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
