// Acceso por PIN (candado local del equipo). Sirve para saber quién vende y limitar secciones
// según el rol. No sustituye a una seguridad de servidor: protege contra el uso casual.
import * as db from './db.js';
import { h, uid, norm } from './util.js';

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export async function hashPin(pin, sal) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sal + ':' + pin)));
}
export const nuevaSal = () => uid() + uid();

export const cargarPersonal = () => db.ajuste('personal', []);
export const guardarPersonal = (lista) => db.guardarAjuste('personal', lista);

export async function crearEmpleado(lista, { nombre, rol, pin }) {
  if (await buscarPorPin(lista, pin)) throw new Error('Ese PIN ya lo usa otra persona. Elige otro.');
  const sal = nuevaSal();
  return { id: uid(), nombre: nombre.trim(), rol, sal, pin: await hashPin(pin, sal) };
}
export async function buscarPorPin(lista, pin) {
  for (const e of lista) if ((await hashPin(pin, e.sal)) === e.pin) return e;
  return null;
}
export async function nuevoCodigoRecuperacion() {
  const alfabeto = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const codigo = [...bytes].map((b) => alfabeto[b % alfabeto.length]).join('');
  const sal = nuevaSal();
  await db.guardarAjuste('recuperacion', { sal, hash: await hashPin(codigo, sal) });
  return codigo.slice(0, 4) + '-' + codigo.slice(4);
}
export async function codigoValido(texto) {
  const r = await db.ajuste('recuperacion', null);
  return !!r && (await hashPin(texto.replace(/[^A-Za-z0-9]/g, '').toUpperCase(), r.sal)) === r.hash;
}

// Pregunta secreta del dueño: segunda forma de recuperar el PIN si se pierde el código.
const limpiarRespuesta = (t) => norm(t).replace(/[^a-z0-9ñ ]/g, '').replace(/\s+/g, ' ').trim();
export async function guardarPregunta(texto, respuesta) {
  const sal = nuevaSal();
  await db.guardarAjuste('pregunta', { texto: texto.trim(), sal, hash: await hashPin(limpiarRespuesta(respuesta), sal) });
}
export const leerPregunta = async () => (await db.ajuste('pregunta', null))?.texto || null;
export async function respuestaValida(respuesta) {
  const r = await db.ajuste('pregunta', null);
  return !!r && (await hashPin(limpiarRespuesta(respuesta), r.sal)) === r.hash;
}

/** Texto de la sucursal de una persona ("Plaza Bravo", "Ambas sucursales"). null si el negocio no usa sucursales. */
export function etiquetaSucursal(cfg, persona) {
  const lista = cfg.app.sucursales || [];
  if (!lista.length) return null;
  const s = persona?.sucursal;
  if (!s || s === 'todas') return lista.length > 1 ? 'Ambas sucursales' : lista[0].nombre;
  return lista.find((x) => x.id === s)?.nombre || 'Sin sucursal';
}

/** Dueño y Administrador: ven lo de todas las sucursales y personas. */
export function esJefe(cfg, usuario) {
  return !usuario || usuario.rol === 'dueno' || /admin/i.test(cfg.ui.roles?.[usuario.rol]?.nombre || usuario.rol || '');
}
/** Sucursal a la que se limita la persona; null = sin límite (jefes, o negocio de una sola sucursal). */
export function limiteSucursal(cfg, usuario) {
  if (esJefe(cfg, usuario) || !(cfg.app.sucursales || []).length || !usuario.sucursal || usuario.sucursal === 'todas') return null;
  return etiquetaSucursal(cfg, usuario);
}
/** Quién está usando este aparato (lo pone app.js al entrar con PIN). */
export const sesion = { cfg: null, usuario: null };
const miSucursal = () => (sesion.usuario ? limiteSucursal(sesion.cfg, sesion.usuario) : null);
/** Clientes que puede ver quien está usando la app: el vendedor, solo los de su sucursal. */
export async function misClientes() { const s = miSucursal(); return (await db.todos('clientes')).filter((c) => !s || !c.sucursal || c.sucursal === s); }
export const sucursalNueva = () => miSucursal();
export const eligeSucursal = () => (sesion.cfg?.app.sucursales || []).length > 1 && esJefe(sesion.cfg, sesion.usuario);
/** Sucursal en pequeño junto a un cliente: solo para dueño y administrador. */
export const deSucursal = (c) => (eligeSucursal() ? '📍 ' + (c.sucursal || 'Sin sucursal') : '');
/** ¿Puede ver esta venta, anticipo o cotización? El vendedor solo ve lo de su sucursal. */
export const puedeVerRegistro = (cfg, usuario, r) => { const s = limiteSucursal(cfg, usuario); return !s || r.sucursal === s; };

export const puedeVer = (cfg, usuario, seccion) => {
  if (!usuario) return true;
  if (seccion === 'ingresos') return esJefe(cfg, usuario); // cuánto entra y cuánto cobra la terminal: dueño y administrador
  if (seccion === 'caja') seccion = 'venta'; // quien vende maneja la caja
  const m = cfg.ui.roles?.[usuario.rol]?.menu;
  return m === 'todos' || (Array.isArray(m) && m.includes(seccion));
};

/** Pantalla de PIN. Devuelve el empleado que entró. */
export function pedirAcceso(cfg, lista, { alRecuperar } = {}) {
  const a = cfg.flujos.acceso || {};
  const largo = a.largo_pin || 4;
  const maxFallos = a.intentos_antes_de_esperar || 5;
  const espera = a.segundos_de_espera || 30;
  return new Promise((resolver) => {
    let pin = '', fallos = 0, hasta = 0, ocupado = false;
    const puntos = h('div', { class: 'pin-puntos', 'aria-hidden': 'true' });
    const msg = h('div', { class: 'pin-msg', role: 'alert' });
    const pintar = () => puntos.replaceChildren(...Array.from({ length: largo }, (_, i) => h('i', { class: i < pin.length ? 'lleno' : '' })));
    async function revisar() {
      ocupado = true;
      const e = await buscarPorPin(lista, pin);
      if (e) { quitar(); resolver(e); return; }
      fallos++;
      puntos.classList.add('error'); setTimeout(() => puntos.classList.remove('error'), 350);
      pin = '';
      if (fallos >= maxFallos) { hasta = Date.now() + espera * 1000; fallos = 0; msg.textContent = `Demasiados intentos. Espera ${espera} segundos.`; }
      else msg.textContent = 'PIN incorrecto';
      ocupado = false; setTimeout(pintar, 350);
    }
    function tecla(t) {
      if (ocupado) return;
      if (Date.now() < hasta) { msg.textContent = `Espera ${Math.ceil((hasta - Date.now()) / 1000)} s`; return; }
      msg.textContent = '';
      if (t === 'borrar') pin = pin.slice(0, -1);
      else if (pin.length < largo) pin += t;
      pintar();
      if (pin.length === largo) revisar();
    }
    const tec = (t, txt) => h('button', { type: 'button', 'aria-label': t === 'borrar' ? 'Borrar' : t, onclick: () => tecla(t) }, txt ?? t);
    const alTeclado = (e) => { if (/^\d$/.test(e.key)) tecla(e.key); else if (e.key === 'Backspace') tecla('borrar'); };
    const el = h('div', { class: 'pin', role: 'dialog', 'aria-label': 'Ingresa tu PIN' },
      h('div', { class: 'pin-marca' }, h('img', { src: 'icons/icon-192.png', alt: '' }), h('strong', {}, cfg.app.negocio.nombre)),
      puntos, msg,
      h('div', { class: 'pin-teclado' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => tec(n)), h('span'), tec('0'), tec('borrar', '⌫')),
      alRecuperar ? h('button', { class: 'pin-olvide', type: 'button', onclick: () => alRecuperar(el, (e) => { quitar(); resolver(e); }) }, '¿Olvidé mi PIN?') : null);
    const quitar = () => { removeEventListener('keydown', alTeclado); el.remove(); };
    addEventListener('keydown', alTeclado);
    document.body.append(el);
    pintar();
  });
}
