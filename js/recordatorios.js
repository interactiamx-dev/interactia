// Recordatorios de pagos de anticipos: desde las 10 am llega una notificación por cada pago del día, con botón de WhatsApp.
// Sin servidor: sale con la app abierta o en segundo plano; con la app cerrada, cuando Android despierta a la app (ver sw.js).
import * as db from './db.js';
import { h, money, abrirModal, toast, varios } from './util.js';
import { esJefe, limiteSucursal } from './acceso.js';
import './aviso_pagos.js';

const A = self.AvisoPagos;
export const pagosVencidos = async (cfg, usuario) => A.vencidos(await db.todos('ventas'), limiteSucursal(cfg, usuario));

/** Enlace de WhatsApp con el mensaje listo para el cliente. */
export async function enlaceWhatsApp(cfg, v, pago) {
  const c = v.clienteId ? await db.obtener('clientes', v.clienteId) : null;
  return A.enlace(cfg.app.negocio.nombre, v, pago, c?.telefono);
}

// ---------- Notificaciones del aparato ----------
const hayNotificaciones = () => 'Notification' in window && 'serviceWorker' in navigator;
/** 'si' | 'no' (falta activarlas) | 'bloqueadas' | 'sin_soporte' */
export async function estadoAvisos() {
  if (!hayNotificaciones()) return 'sin_soporte';
  if (Notification.permission === 'denied') return 'bloqueadas';
  return Notification.permission === 'granted' && (await db.ajuste('avisos_conf'))?.activo ? 'si' : 'no';
}
async function guardarConf(cfg, usuario, activo) {
  await db.guardarAjuste('avisos_conf', { activo, negocio: cfg.app.negocio.nombre, sucursal: limiteSucursal(cfg, usuario), whatsapp: esJefe(cfg, usuario), persona: usuario?.id || '' });
}
/** Pide el permiso (tiene que venir de un toque) y deja la revisión con la app cerrada, si el celular lo permite. */
export async function activarAvisos(cfg, usuario) {
  if (!hayNotificaciones()) throw new Error('Este navegador no permite notificaciones. Usa la app instalada desde Chrome.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('No se dio el permiso de notificaciones');
  await guardarConf(cfg, usuario, true);
  await programarCerrada();
}
export async function desactivarAvisos(cfg, usuario) {
  await guardarConf(cfg, usuario, false);
  try { await (await navigator.serviceWorker.ready).periodicSync?.unregister('pagos-anticipo'); } catch { /* no estaba */ }
}
async function programarCerrada() {
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.periodicSync?.register('pagos-anticipo', { minInterval: 6 * 3600e3 });
    return !!reg.periodicSync;
  } catch { return false; } // solo lo permite la app instalada en Android/Chrome
}
export async function avisoDePrueba(cfg) {
  const v = { id: 'prueba', folio: 0, clienteNombre: 'Cliente de prueba', saldo: 150000, clienteId: null };
  await A.mostrar(await navigator.serviceWorker.ready, cfg.app.negocio.nombre, v, { fecha: A.hoy(), monto: 50000 }, null);
}

/** Dueño y Administrador tienen botón de WhatsApp; para el vendedor la lista es solo informativa. */
export function abrirRecordatorios(cfg, lista, usuario) {
  const m = abrirModal({
    titulo: 'Pagos por cobrar hoy',
    cuerpo: h('div', { class: 'lista' }, lista.map(({ venta: v, pago }) => h('div', { class: 'fila-lista' },
      h('div', { class: 'fila-btn' }, h('strong', {}, v.clienteNombre || `Recibo #${v.folio}`),
        h('div', { class: 'sub' }, `${pago.fecha.split('-').reverse().join('/')} · ${money(A.aPagar(v, pago))} · debe ${money(v.saldo)}`), esJefe(cfg, usuario) && v.sucursal ? h('div', { class: 'sub' }, '📍 ' + v.sucursal) : null),
      !esJefe(cfg, usuario) ? null : h('button', { class: 'btn chico primario', type: 'button', onclick: async () => {
        const url = await enlaceWhatsApp(cfg, v, pago);
        window.open(url, '_blank', 'noopener');
      } }, 'WhatsApp')))),
    acciones: [{ texto: 'Cerrar' }],
  });
  return m;
}

/** Desde las 10 am. Con notificaciones activas avisa por ahí; si no, muestra la franja con el botón para activarlas. */
export async function revisarRecordatorios(cfg, usuario, avisoEl) {
  const estado = await estadoAvisos();
  if (estado === 'si') {
    avisoEl.hidden = true;
    await guardarConf(cfg, usuario, true); programarCerrada();
    const reg = await navigator.serviceWorker.ready;
    // Aparato compartido: si entra un vendedor, se quitan los avisos que eran del dueño o administrador
    if (!esJefe(cfg, usuario)) for (const n of await reg.getNotifications()) if (n.data?.jefe) n.close();
    if (new Date().getHours() >= 10) await A.avisar(reg);
    return;
  }
  const lista = new Date().getHours() >= 10 ? await pagosVencidos(cfg, usuario) : [];
  if (!lista.length) { avisoEl.hidden = true; return; }
  avisoEl.replaceChildren(h('div', {}, `🔔 Hoy hay ${varios(lista.length, 'pago')} de anticipo por cobrar.`), h('div', { class: 'aviso-btns' },
    estado === 'no' ? h('button', { class: 'btn chico primario', type: 'button', onclick: async () => {
      try { await activarAvisos(cfg, usuario); await revisarRecordatorios(cfg, usuario, avisoEl); toast('Notificaciones activadas', 'ok'); } catch (e) { toast(e.message, 'error'); await revisarRecordatorios(cfg, usuario, avisoEl); }
    } }, 'Activar notificaciones') : null,
    h('button', { class: 'btn chico' + (estado === 'no' ? '' : ' primario'), type: 'button', onclick: () => abrirRecordatorios(cfg, lista, usuario) }, 'Ver pagos')));
  avisoEl.hidden = false;
}
