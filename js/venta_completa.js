// La venta completa: se abre igual desde Recibos y desde el historial de un cliente. El ticket va aparte, para compartirlo o imprimirlo.
import * as db from './db.js';
import { anularVenta, cobrarSaldo } from './servicios.js';
import { abrirCobro, contactoIconos } from './cobro.js';
import { expediente } from './views/clientes.js';
import { ticketNodo, imprimirNodo, enlacePapel, textoRecibo, ticketImagen, nombrePago, etiquetaRecargo } from './ticket.js';
import { sesion, esJefe, puedeVerRegistro } from './acceso.js';
import { conexion, pedirEnvio } from './servidor.js';
import { h, money, num, abrirModal, confirmar, toast, fmtFecha } from './util.js';

const jefeAqui = (cfg) => esJefe(cfg, sesion.usuario);
const diez = (c) => String(c?.telefono || '').replace(/\D/g, '').slice(-10);
const clienteDe = async (v) => (v.clienteId ? await db.obtener('clientes', v.clienteId) : null);
const nombreDe = (v) => v.clienteNombre || v.cuentaNombre || 'Sin cliente';

/** Manda el ticket como imagen. En el celular abre el menú de compartir (ahí se elige WhatsApp u otra app). */
export async function enviarTicket(cfg, venta, aWhatsApp) {
  const nombre = `recibo-${venta.folio}.png`, titulo = `Recibo #${venta.folio}`, texto = textoRecibo(venta, cfg);
  let archivo = null;
  try { archivo = new File([await ticketImagen(ticketNodo(venta, cfg))], nombre, { type: 'image/png' }); } catch { /* sin imagen: se manda texto */ }
  try {
    if (archivo && navigator.canShare?.({ files: [archivo] })) { await navigator.share({ files: [archivo], title: titulo, text: `${cfg.app.negocio.nombre} · ${titulo}` }); return; }
    if (!archivo && navigator.share) { await navigator.share({ title: titulo, text: texto }); return; }
  } catch (e) { if (e?.name === 'AbortError') return; }
  // Computadora: se guarda la imagen para adjuntarla
  if (archivo) { const a = h('a', { href: URL.createObjectURL(archivo), download: nombre }); document.body.append(a); a.click(); a.remove(); toast('Imagen del ticket guardada: adjúntala en el chat', 'ok'); }
  else { await navigator.clipboard?.writeText(texto); toast('Recibo copiado: pégalo donde quieras', 'ok'); }
  if (aWhatsApp) { const tel = diez(await clienteDe(venta)); window.open(`https://wa.me/${tel ? '52' + tel : ''}`, '_blank', 'noopener'); }
}

/** Con servidor, solo el aparato del administrador abre WhatsApp; los demás le piden el envío. */
export const pideEnvio = () => !!conexion() && conexion().rol !== 'administrador';
/** Le pide al administrador que mande el ticket. Regresa false si no se pudo pedir. */
export async function pedirWhatsApp(cfg, venta) {
  const c = await clienteDe(venta), tel = diez(c);
  if (tel.length !== 10) { toast('El cliente no tiene teléfono registrado', 'error'); return false; }
  try {
    const llego = await pedirEnvio({ ...venta, clienteNombre: c.nombre }, tel, await ticketImagen(ticketNodo(venta, cfg)));
    toast(llego ? 'Listo: el administrador o el dueño lo enviará por WhatsApp' : 'Sin internet: se pedirá solo al volver la conexión', llego ? 'ok' : 'aviso');
  } catch (e) { toast(e.message, 'error'); return false; }
}

function abrirTicket(cfg, v) {
  const sigue = (f) => async () => { await f(); return false; }; // el ticket se queda abierto
  // El vendedor no manda nada al cliente: su equipo no tiene el número del negocio
  abrirModal({ titulo: `Ticket #${v.folio}`, cuerpo: h('div', {}, ticketNodo(v, cfg), enlacePapel()), acciones: [
    pideEnvio() ? { texto: 'Pedir WhatsApp', clase: 'primario', onClick: sigue(() => pedirWhatsApp(cfg, v)) } : jefeAqui(cfg) && { texto: 'WhatsApp', onClick: sigue(() => enviarTicket(cfg, v, true)) },
    jefeAqui(cfg) && { texto: 'Compartir', clase: pideEnvio() ? '' : 'primario', onClick: sigue(() => enviarTicket(cfg, v, false)) },
    { texto: '🖨 Imprimir', onClick: sigue(() => imprimirNodo(ticketNodo(v, cfg))) },
    { texto: 'Cerrar' },
  ].filter(Boolean) });
}

/** Renglón de un recibo. Con `conCliente`, el nombre va primero. */
export function filaRecibo(cfg, v, onclick, conCliente = true) {
  const jefe = jefeAqui(cfg);
  return h('button', { class: 'fila-lista' + (['completada', 'pendiente'].includes(v.estado) ? '' : ' inactivo'), type: 'button', onclick },
    h('div', { class: 'crece' }, h('strong', {}, conCliente ? nombreDe(v) : `Recibo #${v.folio}`),
      h('div', { class: 'sub' }, [v.sobrepago && '⚠️ Cobrado dos veces', conCliente && `Recibo #${v.folio}`, fmtFecha(v.fecha), jefe && v.sucursal, jefe && v.empleado, v.estado !== 'completada' && v.estado.toUpperCase(), v.estado === 'pendiente' && 'saldo ' + money(v.saldo)].filter(Boolean).join(' · '))),
    h('strong', {}, money(v.total)));
}

/** Abre la venta completa. `alCambiar` se llama si se cobró, reembolsó o canceló. */
export async function abrirVenta(cfg, id, alCambiar = () => {}) {
  const v = await db.obtener('ventas', id);
  if (!v) return toast('Este recibo ya no está en este aparato', 'error');
  const c = await clienteDe(v), jefe = jefeAqui(cfg), par = c?.parentesco, viva = ['completada', 'pendiente'].includes(v.estado);
  const otras = v.clienteId ? (await db.todos('ventas')).filter((x) => x.clienteId === v.clienteId && x.id !== v.id && puedeVerRegistro(cfg, sesion.usuario, x)).sort((a, b) => b.fecha.localeCompare(a.fecha)) : [];
  const sub = (t, m, cls = '') => h('div', { class: 'ra-sub ' + cls }, h('span', {}, t), h('span', {}, m));
  const otra = (x) => { m.cerrar(); abrirVenta(cfg, x, alCambiar); };
  const anular = async (tipo, pregunta, si, listo) => {
    if (!(await confirmar(pregunta, { si, no: 'Volver', peligro: true }))) return;
    try { await anularVenta(v.id, tipo); } catch (e) { return toast(e.message, 'error'); }
    toast(listo, 'ok'); m.cerrar(); alCambiar();
  };
  const descuento = v.descuento - (v.regalos || 0), otroNombre = c?.nombre || v.clienteNombre || v.cuentaNombre;

  const cuerpo = h('div', { class: 'recibo-actual' },
    v.sobrepago ? h('p', { class: 'nota-aviso' }, `⚠️ Este saldo se cobró en dos celulares a la vez. Sobran ${money(v.sobrepago)}: revisa si hay que devolverlos.`) : null,
    h('div', { class: 'ra-suc' }, v.sucursal ? h('div', { class: 'ra-suc-sel' }, '📍 ' + v.sucursal) : null, h('div', { class: 'sub' }, [`Recibo #${v.folio}`, fmtFecha(v.fecha), v.empleado && 'Vendió ' + v.empleado].filter(Boolean).join(' · ')),
      v.estado === 'completada' ? null : h('strong', { class: 'texto-aviso' }, { pendiente: 'ANTICIPO', reembolsada: 'REEMBOLSADO', cancelada: 'CANCELADO' }[v.estado])),
    c ? h('div', { class: 'ra-cliente' }, h('div', { class: 'ra-cols' },
      h('div', {},
        c?.edad ? h('div', {}, c.edad + ' años') : null,
        contactoIconos(c?.telefono, jefe),
        c?.diabetes || c?.hipertension ? h('div', { class: 'ra-et' }, [c.diabetes && 'Diabetes', c.hipertension && 'Hipertensión'].filter(Boolean).join(' · ')) : null),
      par ? h('div', {}, h('div', { class: 'ra-et' }, par.relacion || 'Acompañante'), h('strong', {}, par.acompanante || ''), par.telefono ? h('div', {}, par.telefono) : null) : null),
      c.notas ? h('p', { class: 'sub' }, '📝 ' + c.notas) : null,
      expediente(cfg, c, () => { m.cerrar(); alCambiar(); abrirVenta(cfg, id, alCambiar); })) : null,
    h('div', { class: 'ra-lineas' }, [...v.lineas].sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99)).filter((l) => l.precio > 0).map((l) => h('div', { class: 'ra-linea' },
      h('span', {}, (l.cantidad !== 1 ? `${num(l.cantidad)} × ` : '') + l.nombre, l.regalo ? h('div', { class: 'regalo' }, `${l.nombre} de regalo −${money(l.subtotal)}`) : null, l.nota ? h('div', { class: 'sub' }, l.nota) : null), h('span', {}, money(l.subtotal))))),
    h('div', { class: 'ra-totales' },
      descuento ? sub('Descuento', '−' + money(descuento)) : null,
      (v.impuestos || []).filter((x) => x.modo !== 'incluido' && x.monto).map((x) => sub(`${x.nombre} ${x.tasa}%`, '+' + money(x.monto))),
      v.recargo ? sub(etiquetaRecargo(v), '+' + money(v.recargo)) : null,
      h('div', { class: 'ra-total' }, h('span', {}, 'Total'), h('strong', {}, money(v.total))),
      v.pagos.map((p) => sub(`${nombrePago(p)} · ${fmtFecha(p.fecha || v.fecha)}`, money(p.monto))),
      v.saldo && viva ? sub('Saldo por cobrar', money(v.saldo), 'texto-aviso') : null,
      v.nota ? h('p', { class: 'sub' }, '📝 ' + v.nota) : null),
    v.clienteId ? h('div', { class: 'ra-totales' }, h('h3', {}, 'Otras compras de este cliente'),
      otras.length ? h('div', { class: 'lista' }, otras.slice(0, 30).map((x) => filaRecibo(cfg, x, () => otra(x.id), false))) : h('p', { class: 'sub' }, 'Es su única compra.')) : null,
    // Devolver o cancelar es solo del dueño y del administrador, y desde su propio aparato (el servidor no lo acepta de un vendedor)
    jefe && viva ? h('div', { class: 'ra-totales' }, h('div', { class: 'ra-et' }, 'Solo dueño y administrador'),
      conexion()?.rol === 'vendedor' ? h('p', { class: 'sub' }, 'Para reembolsar o cancelar, usa el celular del dueño o del administrador.') : h('div', { class: 'fila-form' },
        h('button', { class: 'btn peligro', type: 'button', onclick: () => anular('reembolsada', `El cliente devolvió todo el recibo #${v.folio}. Se regresan los productos al inventario. ¿Reembolsar?`, 'Reembolsar', 'Recibo reembolsado. Entrega el dinero al cliente.') }, 'Reembolsar'),
        h('button', { class: 'btn peligro', type: 'button', onclick: () => anular('cancelada', `Cancelar el recibo #${v.folio} lo quita de los reportes (para errores o pruebas). No se puede deshacer. ¿Cancelar?`, 'Cancelar recibo', 'Recibo cancelado') }, 'Cancelar recibo'))) : null);

  const m = abrirModal({ titulo: otroNombre || `Recibo #${v.folio}`, cuerpo, acciones: [
    { texto: 'Cerrar' },
    { texto: '🧾 Ver ticket', clase: v.estado === 'pendiente' ? '' : 'primario', onClick: () => { abrirTicket(cfg, v); return false; } },
    v.estado === 'pendiente' ? { texto: 'Cobrar saldo', clase: 'primario', onClick: () => {
      abrirCobro({ cfg, meses: true, total: v.saldo, permitirAnticipo: false, titulo: 'Cobrar saldo', alRegistrar: async (pagos) => { await cobrarSaldo(cfg, v.id, pagos); toast('Saldo cobrado', 'ok'); m.cerrar(); alCambiar(); } });
      return false;
    } } : null,
  ].filter(Boolean) });
  m.el.querySelector('.modal').classList.add('modal-recibo');
}
