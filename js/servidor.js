// Conexión con el servidor (carpeta servidor/): recibos por enviar y avisos con la app cerrada.
// La clave de este aparato vive en localStorage, así no se va dentro de los respaldos.
import * as db from './db.js';
import { h, money, uid, abrirModal, toast, fmtFecha } from './util.js';
import { esJefe, limiteSucursal, sesion } from './acceso.js';
import './aviso_pagos.js';

const CLAVE = 'interactia_servidor', A = self.AvisoPagos;
export const conexion = () => { try { return JSON.parse(localStorage.getItem(CLAVE)); } catch { return null; } };
const guardarConexion = (c) => (c ? localStorage.setItem(CLAVE, JSON.stringify(c)) : localStorage.removeItem(CLAVE));
export const veRecibos = (cfg, usuario) => esJefe(cfg, usuario) && ['dueno', 'administrador'].includes(conexion()?.rol);

class SinRed extends Error {}
export async function pedir(metodo, ruta, cuerpo, url = conexion()?.url, token = conexion()?.token) {
  let r;
  try { r = await fetch(url + ruta, { method: metodo, cache: 'no-store', signal: AbortSignal.timeout(20000), headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) }, body: cuerpo && JSON.stringify(cuerpo) }); }
  catch { throw new SinRed('No hay conexión con el servidor'); }
  const b = await r.json().catch(() => null);
  if (r.status === 401 && token) { guardarConexion(null); throw new Error('Este aparato ya no está autorizado. Pide un código nuevo al dueño.'); }
  if (r.status >= 500 || r.status === 429 && ruta === '/recibos') throw new SinRed(b?.error || 'El servidor no respondió');
  if (!r.ok || !b) throw new Error(b?.error || 'Esa dirección no es la del servidor');
  return b;
}

// ---------- Alta de aparatos ----------
export function limpiarUrl(t) {
  let u; try { u = new URL(/^https?:/i.test(t.trim()) ? t.trim() : 'https://' + t.trim()); } catch { throw new Error('Escribe la dirección del servidor'); }
  if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('La dirección debe empezar con https');
  return u.origin;
}
export async function revisarServidor(url) { const e = await pedir('GET', '/estado', null, url, null); if (e.servidor !== 'interactia') throw new Error('Esa dirección no es la del servidor'); return e; }
/** Si esta página la entrega el propio servidor (mxoptica.interactia.app), sus datos; si no, null. */
export async function servidorPropio() {
  if (location.hostname.endsWith('.github.io') || !navigator.onLine) return null;
  try { const r = await fetch('/estado', { cache: 'no-store', signal: AbortSignal.timeout(8000) }), e = r.ok ? await r.json() : null; return e?.servidor === 'interactia' ? { ...e, url: location.origin } : null; } catch { return null; }
}
export async function reclamar(url, negocio, nombre) { guardarConexion({ url, ...(await pedir('POST', '/reclamar', { negocio, nombre }, url, null)) }); }
export async function unirse(url, codigo) { guardarConexion({ url, ...(await pedir('POST', '/unirse', { codigo }, url, null)) }); }
export const invitar = (rol, nombre) => pedir('POST', '/invitar', { rol, nombre });
export const aparatos = () => pedir('GET', '/aparatos');
export const probarAparato = (id) => pedir('POST', `/aparatos/${id}/probar`);
export const sucursalAparato = (id, sucursal) => pedir('PUT', `/aparatos/${id}/sucursal`, { sucursal });
export const quitarAparato = (id) => pedir('DELETE', '/aparatos/' + id);
export async function salir() { await pedir('DELETE', '/yo'); guardarConexion(null); }

// ---------- Avisos con la app cerrada ----------
const aBytes = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function sincronizarAvisos() {
  const c = conexion(), activos = self.Notification?.permission === 'granted' && (await db.ajuste('avisos_conf'))?.activo;
  const reg = await navigator.serviceWorker?.ready; if (!reg?.pushManager) return;
  if (!activos) { if (c.sus) { await pedir('DELETE', '/avisos'); guardarConexion({ ...conexion(), sus: null }); } return; }
  const vapid = c.vapid || (await pedir('GET', '/yo')).vapid;
  let s = await reg.pushManager.getSubscription();
  if (s && c.vapid !== vapid && !c.sus) { await s.unsubscribe(); s = null; } // venía de otro servidor
  s ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(vapid) });
  const j = s.toJSON();
  if (c.sus !== j.endpoint) { await pedir('PUT', '/avisos', { endpoint: j.endpoint, keys: j.keys }); guardarConexion({ ...conexion(), vapid, sus: j.endpoint }); }
}
/** El servidor solo recibe las fechas; el nombre y el saldo los pone este aparato al llegar el aviso. */
async function sincronizarFechas(cfg, usuario) {
  const suc = limiteSucursal(cfg, usuario);
  const fechas = [...new Set((await db.todos('ventas')).filter((v) => v.estado === 'pendiente' && (!suc || v.sucursal === suc)).flatMap((v) => A.programados(v).map((p) => p.fecha)))].sort().slice(0, 400);
  const marca = fechas.join(); if (conexion().fechas === marca) return;
  await pedir('PUT', '/fechas', { fechas }); guardarConexion({ ...conexion(), fechas: marca });
}

// ---------- Pedir el envío de un recibo (vendedor y dueño) ----------
const aBase64 = (blob) => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result.split(',')[1]); f.onerror = rej; f.readAsDataURL(blob); });
/** Se guarda primero en este aparato: si no hay internet, se manda solo al volver. Devuelve true si ya llegó al servidor. */
export async function pedirEnvio(venta, telefono, imagen) {
  const cola = await db.ajuste('cola_recibos', []);
  cola.push({ clave: uid(), cliente: venta.clienteNombre || 'Cliente', telefono, folio: String(venta.folio), total: venta.total, sucursal: venta.sucursal || '', empleado: venta.empleado || '', imagen: await aBase64(imagen) });
  await db.guardarAjuste('cola_recibos', cola);
  return enviarCola();
}
let enviando = null;
function enviarCola() {
  return enviando ||= (async () => {
    for (;;) {
      const [x] = await db.ajuste('cola_recibos', []); if (!x) return true;
      let error = null;
      try { await pedir('POST', '/recibos', x); } catch (e) { if (e instanceof SinRed || !conexion()) return false; error = e; }
      await db.guardarAjuste('cola_recibos', (await db.ajuste('cola_recibos', [])).filter((y) => y.clave !== x.clave));
      if (error) toast(`Recibo #${x.folio}: ${error.message}`, 'error');
    }
  })().finally(() => { enviando = null; });
}

// ---------- Recibos por enviar: los manda el administrador; el dueño solo ve si ya se enviaron ----------
/** true = quien está en la app solo se informa. Sin administrador conectado, el dueño sí los manda. */
export const soloInforma = () => sesion.usuario?.rol === 'dueno' && porEnviar.some((r) => r.hayAdmin);
export let porEnviar = [];
export async function refrescarRecibos() { porEnviar = await pedir('GET', '/recibos'); dispatchEvent(new Event('recibos-por-enviar')); }
export async function abrirRecibos(cfg) {
  try { await refrescarRecibos(); } catch (e) { toast(e.message, 'error'); return; }
  // Al tocar "Enviar WhatsApp" queda como enviado y se le quita al otro (dueño o administrador)
  const informa = soloInforma(), vistos = new Map(porEnviar.map((r) => [r.id, r]));
  const hechos = new Map(), cuerpo = h('div', { class: 'lista' });
  const enviar = async (r) => {
    window.open(A.enlaceRecibo({ ...r, negocio: cfg.app.negocio.nombre }), '_blank', 'noopener');
    if (hechos.has(r.id)) return;
    hechos.set(r.id, r); pintar();
    try {
      await pedir('POST', `/recibos/${r.id}/enviado`); porEnviar = porEnviar.filter((x) => x.id !== r.id);
      (await navigator.serviceWorker?.ready)?.getNotifications({ tag: 'recibo-' + r.id }).then((l) => l.forEach((n) => n.close())); dispatchEvent(new Event('recibos-por-enviar'));
    } catch (er) { hechos.delete(r.id); pintar(); toast(er.message, 'error'); }
  };
  const pintar = () => {
    if (informa) {
      porEnviar.forEach((r) => vistos.set(r.id, r)); const faltan = new Set(porEnviar.map((r) => r.id));
      // Lo ya enviado se queda unos segundos como «Enviado» y se quita
      for (const id of vistos.keys()) if (!faltan.has(id) && !hechos.has(id)) { hechos.set(id, true); setTimeout(() => { vistos.delete(id); if (cuerpo.isConnected) pintar(); }, 6000); }
      if (!vistos.size) return cuerpo.replaceChildren(h('p', { class: 'vacio' }, 'Todos los recibos ya se enviaron.'));
      return cuerpo.replaceChildren(...[...vistos.values()].map((r) => h('div', { class: 'fila-lista estatica' },
        h('div', { class: 'crece' }, h('strong', {}, r.cliente), h('div', { class: 'sub' }, `Recibo #${r.folio} · ${money(r.total)}`), h('div', { class: 'sub' }, [r.sucursal, r.empleado, fmtFecha(r.creado)].filter(Boolean).join(' · '))),
        faltan.has(r.id) ? h('strong', { class: 'texto-aviso' }, 'No enviado') : h('strong', { class: 'texto-ok' }, '✓ Enviado'))));
    }
    const lista = [...hechos.values(), ...porEnviar.filter((r) => !hechos.has(r.id))];
    cuerpo.replaceChildren(...(lista.length ? lista.map((r) => h('div', { class: 'fila-lista estatica por-enviar' },
      h('div', { class: 'crece' }, h('strong', {}, r.cliente), h('div', { class: 'sub' }, `Recibo #${r.folio} · ${money(r.total)}`), h('div', { class: 'sub' }, [r.sucursal, r.empleado, fmtFecha(r.creado)].filter(Boolean).join(' · '))),
      h('div', { class: 'aviso-btns' },
        hechos.has(r.id) ? h('strong', { class: 'texto-ok' }, '✓ Enviado') : h('button', { class: 'btn chico', type: 'button', onclick: () => window.open(r.enlace, '_blank', 'noopener') }, 'Ver ticket'),
        h('button', { class: 'btn chico' + (hechos.has(r.id) ? '' : ' primario'), type: 'button', onclick: () => enviar(r) }, hechos.has(r.id) ? 'Abrir otra vez' : 'Enviar WhatsApp')))) : [h('p', { class: 'vacio' }, 'No hay recibos por enviar.')]));
  };
  // Si el otro lo manda mientras la lista está abierta, desaparece de aquí
  const alCambiar = () => { if (cuerpo.isConnected) pintar(); else removeEventListener('recibos-por-enviar', alCambiar); };
  addEventListener('recibos-por-enviar', alCambiar);
  pintar(); abrirModal({ titulo: informa ? 'Envío de recibos' : 'Recibos por enviar', cuerpo, acciones: [{ texto: 'Cerrar' }] });
}

/** Al abrir la app, al volver a ella o al volver el internet. Nunca interrumpe la venta: si falla, lo intenta después. */
export async function ponerAlDia(cfg, usuario) {
  if (!conexion() || !navigator.onLine) return;
  for (const f of [enviarCola, sincronizarAvisos, () => sincronizarFechas(cfg, usuario), () => (veRecibos(cfg, usuario) ? refrescarRecibos() : null)]) {
    try { if (conexion()) await f(); } catch (e) { console.warn('Servidor:', e.message); }
  }
}
