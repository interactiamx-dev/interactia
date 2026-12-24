// Datos compartidos entre los celulares del negocio: catálogo, proveedores y configuración.
// Cada aparato recuerda una marca de lo último que compartió ("sinc"); lo que ya no coincide es lo que cambió aquí.
// Todo funciona sin internet: al volver la conexión se manda lo pendiente.
import * as db from './db.js';
import { conexion, pedir } from './servidor.js';
import { toast } from './util.js';

const TABLAS = ['productos', 'categorias', 'proveedores', 'ajustes'];
const AJUSTES = ['negocio', 'formas_pago', 'descuentos', 'roles', 'sucursales', 'personal'];
const PESO = 900_000, CUANTOS = 200;
const compartida = (t, id) => TABLAS.includes(t) && (t !== 'ajustes' || AJUSTES.includes(id));

const canon = (v) => (Array.isArray(v) ? v.map((x) => canon(x) ?? null) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, canon(v[k])])) : v);
/** Marca corta del contenido. La existencia no cuenta: cada venta la mueve y el inventario compartido es otra etapa. */
export function marca(t, d) {
  const { existencia, ...resto } = d; const s = JSON.stringify(canon(t === 'productos' ? resto : d));
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(36) + '.' + (a >>> 0).toString(36);
}

async function leerSinc() {
  const s = await db.ajuste('sinc', null), id = conexion()?.id;
  return s && s.aparato === id ? s : { aparato: id, v: 0, listo: false, marcas: {} };
}
export const estadoSinc = async () => { const s = await leerSinc(); return { listo: s.listo, ultima: s.ultima || null }; };

async function pendientes(marcas) {
  const out = [], vistos = new Set();
  for (const t of TABLAS) for (const d of await db.todos(t)) {
    if (!compartida(t, d.id)) continue;
    const k = t + '/' + d.id, m = marca(t, d); vistos.add(k);
    if (marcas[k] !== m) out.push({ t, id: d.id, d, m });
  }
  for (const k of Object.keys(marcas)) if (!vistos.has(k)) { const i = k.indexOf('/'); out.push({ t: k.slice(0, i), id: k.slice(i + 1), d: null, m: null }); }
  return out;
}
function lote(lista) {
  const l = []; let peso = 0;
  for (const c of lista) { const n = JSON.stringify(c.d).length; if (l.length && (peso + n > PESO || l.length >= CUANTOS)) break; l.push(c); peso += n; }
  return l;
}

/** Guarda en este aparato lo que llegó. Todo junto con las marcas: si se apaga a la mitad, no queda a medias. */
async function aplicar(s, r, enviadosTodos, reemplazar) {
  const no = new Set(r.rechazados.map((c) => c.t + '/' + c.id)), enviados = enviadosTodos.filter((c) => !no.has(c.t + '/' + c.id));
  const tocadas = new Set();
  await db.transaccion(TABLAS, async (tx) => {
    for (const c of enviados) { const k = c.t + '/' + c.id; if (c.d) s.marcas[k] = c.m; else delete s.marcas[k]; }
    const poner = async ({ t, id, d }, forzar) => {
      if (!compartida(t, id)) return;
      const k = t + '/' + id, local = await tx.obtener(t, id), m = local && marca(t, local);
      // Si aquí también se cambió y todavía no se manda, se queda lo de aquí y sale en la siguiente vuelta
      if (!forzar && !reemplazar && (local ? m !== s.marcas[k] : k in s.marcas)) { if (!(d && m === marca(t, d))) return; }
      if (!d) { delete s.marcas[k]; if (local) { await tx.borrar(t, id); tocadas.add(t); } return; }
      const nuevo = t === 'productos' && local ? { ...d, existencia: local.existencia } : d;
      s.marcas[k] = marca(t, nuevo);
      if (m !== s.marcas[k]) { await tx.guardar(t, nuevo); tocadas.add(t); }
    };
    for (const c of r.cambios) await poner(c, false);
    for (const c of r.rechazados) { if (c.conservar) s.marcas[c.t + '/' + c.id] = enviadosTodos.find((x) => x.t === c.t && x.id === c.id)?.m; else await poner(c, true); }
    // Primera vez en un aparato que no es el punto de partida: lo que el negocio no tiene, se quita
    if (reemplazar && !r.mas) for (const t of TABLAS) for (const d of await tx.todos(t)) if (compartida(t, d.id) && !(`${t}/${d.id}` in s.marcas)) { await tx.borrar(t, d.id); tocadas.add(t); }
    await tx.guardar('ajustes', { id: 'sinc', valor: s });
  });
  return tocadas;
}

async function vuelta() {
  const tocadas = new Set(), avisos = new Set(), rol = conexion().rol;
  let s = await leerSinc(), llegando = false; // llegando = primera descarga en curso
  for (let i = 0; i < 400; i++) {
    let lista = [];
    if (s.listo) lista = await pendientes(s.marcas);
    else if (!llegando) {
      const e = await pedir('POST', '/sinc', { desde: 0, cambios: [] }); // ¿ya hay datos del negocio?
      if (e.listo) { llegando = true; s.marcas = {}; s.v = 0; } else {
        if (rol !== 'dueno') break; // falta que el dueño comparta los suyos
        lista = await pendientes(s.marcas);
        if (!Object.keys(s.marcas).length && !lista.some((c) => c.t === 'productos')) break; // un celular vacío no puede ser el punto de partida
      }
    }
    const va = lote(lista), fin = !s.listo && !llegando && va.length === lista.length;
    const r = await pedir('POST', '/sinc', { desde: s.v, cambios: va.map(({ t, id, d }) => ({ t, id, d })), fin });
    if (!conexion() || conexion().id !== s.aparato) break; // lo desconectaron mientras tanto
    r.rechazados.forEach((c) => avisos.add(c.motivo));
    s.v = r.listo ? r.v : 0; if (r.listo && (!llegando || !r.mas)) s.listo = true;
    if (s.listo && !r.mas) s.ultima = new Date().toISOString();
    for (const t of await aplicar(s, r, va, llegando)) tocadas.add(t);
    if (s.listo) llegando = false;
    if (!r.mas && va.length === lista.length && s.listo) break;
  }
  avisos.forEach((m) => toast(m, 'error'));
  if (tocadas.size) dispatchEvent(new CustomEvent('datos-compartidos', { detail: [...tocadas] }));
}
let corriendo = null, otra = false;
/** Manda lo que cambió aquí y trae lo de los demás. Nunca interrumpe: si falla, se intenta después. */
export function sincronizar() {
  if (!conexion() || !navigator.onLine) return Promise.resolve();
  if (corriendo) { otra = true; return corriendo; }
  return corriendo = vuelta().catch((e) => console.warn('Datos compartidos:', e.message)).finally(() => { corriendo = null; if (otra) { otra = false; sincronizar(); } });
}

let reloj;
/** Arranca los envíos: al guardar algo compartido, al volver a la app o al internet, y cada minuto con la app a la vista. */
export function iniciarSinc() {
  addEventListener('datos-guardados', (e) => { if (!compartida(e.detail.t, e.detail.id) && !(e.detail.id === undefined && TABLAS.includes(e.detail.t))) return; clearTimeout(reloj); reloj = setTimeout(sincronizar, 1500); });
  addEventListener('online', sincronizar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  setInterval(() => { if (!document.hidden) sincronizar(); }, 60000);
  setTimeout(sincronizar, 1500);
}
