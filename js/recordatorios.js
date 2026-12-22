// Recordatorios de pagos de anticipos: el día del pago (desde las 10 am) la app avisa a quien la esté usando
// y deja listo el mensaje de WhatsApp para el cliente. Sin servidor: el aviso sale cuando la app está abierta.
import * as db from './db.js';
import { h, money, abrirModal, toast } from './util.js';
import { etiquetaSucursal } from './acceso.js';
import { puedeElegirSucursal } from './cobro.js';

const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const programados = (v) => (v.programados?.length ? v.programados : v.programado ? [v.programado] : []).filter((x) => x.fecha);

/** Pagos de anticipo que vencen hoy (o ya vencieron). Admin/dueño ven todas las sucursales; los demás, la suya. */
export async function pagosVencidos(cfg, usuario) {
  const hoy = hoyLocal();
  const todas = puedeElegirSucursal(cfg, usuario) || !(cfg.app.sucursales || []).length;
  const mia = etiquetaSucursal(cfg, usuario);
  const sinFiltro = todas || !usuario?.sucursal || usuario.sucursal === 'todas';
  const out = [];
  for (const v of (await db.todos('ventas')).filter((x) => x.estado === 'pendiente')) {
    if (!sinFiltro && v.sucursal && v.sucursal !== mia) continue;
    const venc = programados(v).filter((x) => x.fecha <= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha));
    if (venc.length) out.push({ venta: v, pago: venc[0] });
  }
  return out.sort((a, b) => a.pago.fecha.localeCompare(b.pago.fecha));
}

/** Enlace de WhatsApp con el mensaje listo para el cliente. */
export async function enlaceWhatsApp(cfg, v, pago) {
  const c = v.clienteId ? await db.obtener('clientes', v.clienteId) : null;
  const tel = String(c?.telefono || '').replace(/\D/g, '');
  const fecha = pago?.fecha ? pago.fecha.split('-').reverse().join('/') : '';
  const texto = `Hola ${v.clienteNombre || ''}, te saludamos de ${cfg.app.negocio.nombre}. Te recordamos tu pago programado${pago?.monto ? ' de ' + money(pago.monto) : ''}${fecha ? ' para el ' + fecha : ''} (recibo #${v.folio}). Saldo pendiente: ${money(v.saldo)}. ¡Gracias!`;
  return `https://wa.me/${tel.length === 10 ? '52' + tel : tel}?text=${encodeURIComponent(texto)}`;
}

export function abrirRecordatorios(cfg, lista) {
  const m = abrirModal({
    titulo: 'Pagos por cobrar hoy',
    cuerpo: h('div', { class: 'lista' }, lista.map(({ venta: v, pago }) => h('div', { class: 'fila-lista' },
      h('div', { class: 'fila-btn' }, h('strong', {}, v.clienteNombre || `Recibo #${v.folio}`),
        h('div', { class: 'sub' }, `${pago.fecha.split('-').reverse().join('/')} · ${money(pago.monto || v.saldo)} · debe ${money(v.saldo)}`)),
      h('button', { class: 'btn chico primario', type: 'button', onclick: async () => {
        const url = await enlaceWhatsApp(cfg, v, pago);
        window.open(url, '_blank', 'noopener');
      } }, 'WhatsApp')))),
    acciones: [{ texto: 'Cerrar' }],
  });
  return m;
}

/** Desde las 10 am, una vez al día en este aparato: avisa si hay pagos que vencen. */
export async function revisarRecordatorios(cfg, usuario, avisoEl) {
  if (new Date().getHours() < 10) return;
  const lista = await pagosVencidos(cfg, usuario);
  if (!lista.length) { avisoEl.hidden = true; return; }
  avisoEl.hidden = false;
  avisoEl.replaceChildren(`🔔 Hoy hay ${lista.length} pago(s) de anticipo por cobrar. `,
    h('button', { class: 'btn chico primario', type: 'button', onclick: () => abrirRecordatorios(cfg, lista) }, 'Ver y avisar al cliente'));
  const clave = 'recordatorio_' + hoyLocal() + '_' + (usuario?.id || '');
  if (!(await db.ajuste(clave, false))) {
    await db.guardarAjuste(clave, true);
    try { if (window.Notification?.permission === 'granted') new Notification(cfg.app.negocio.nombre, { body: `Hay ${lista.length} pago(s) de anticipo por cobrar hoy.` }); } catch {}
  }
}
