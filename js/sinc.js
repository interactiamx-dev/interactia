// Datos compartidos entre los celulares del negocio: catálogo, configuración, clientes, ventas, anticipos y cotizaciones.
// Cada aparato recuerda una marca de lo último que compartió ("sinc"); lo que ya no coincide es lo que cambió aquí.
// Todo funciona sin internet: al volver la conexión se manda lo pendiente.
import * as db from './db.js';
import { conexion, pedir } from './servidor.js';
import { toast } from './util.js';
import { prepararExistencias, recalcular } from './existencias.js';

const TABLAS = ['productos', 'categorias', 'proveedores', 'ajustes', 'clientes', 'ventas', 'cuentas', 'movimientos', 'turnos'], DEL_DIA = ['clientes', 'ventas', 'cuentas', 'movimientos', 'turnos'], ESQUEMA = 5;
const AJUSTES = ['negocio', 'formas_pago', 'descuentos', 'roles', 'sucursales', 'personal', 'arranque', 'comisiones', 'motivos_caja'];
const PESO = 900_000, CUANTOS = 200;
// De "cuentas" solo las cotizaciones: los recibos abiertos en el mostrador son de cada aparato
const compartida = (t, id, d) => TABLAS.includes(t) && (t !== 'ajustes' || AJUSTES.includes(id)) && (t !== 'cuentas' || !d || d.tipo === 'cotizacion');

const canon = (v) => (Array.isArray(v) ? v.map((x) => canon(x) ?? null) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, canon(v[k])])) : v);
/** Marca corta del contenido. La existencia no cuenta ni se manda: cada aparato la saca de los movimientos. */
export function marca(t, d) {
  const { existencia, stock, ...resto } = d; const s = JSON.stringify(canon(t === 'productos' ? resto : d));
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(36) + '.' + (a >>> 0).toString(36);
}

async function leerSinc() {
  const s = await db.ajuste('sinc', null), id = conexion()?.id;
  return s && s.aparato === id ? s : { aparato: id, v: 0, listo: false, marcas: {} };
}
export const estadoSinc = async () => { const s = await leerSinc(); return { listo: s.listo, ultima: localStorage.getItem('sinc_ultima') }; };

// Lo que se tocó desde la última revisión; null = revisar todo (al abrir la app o tras un cambio en bloque)
let sucios = null;
async function pendientes(marcas) {
  if (sucios) {
    const out = [];
    for (const k of [...sucios]) {
      const i = k.indexOf('/'), t = k.slice(0, i), id = k.slice(i + 1), d = await db.obtener(t, id), si = d && compartida(t, id, d), m = si && marca(t, d);
      if (si ? marcas[k] !== m : k in marcas) out.push({ t, id, d: si ? d : null, m: si ? m : null }); else sucios.delete(k);
    }
    return out;
  }
  sucios = new Set();
  const out = [], vistos = new Set();
  for (const t of TABLAS) for (const d of await db.todos(t)) {
    if (!compartida(t, d.id, d)) continue;
    const k = t + '/' + d.id, m = marca(t, d); vistos.add(k);
    if (marcas[k] !== m) out.push({ t, id: d.id, d, m });
  }
  for (const k of Object.keys(marcas)) if (!vistos.has(k)) { const i = k.indexOf('/'); out.push({ t: k.slice(0, i), id: k.slice(i + 1), d: null, m: null }); }
  out.forEach((c) => sucios.add(c.t + '/' + c.id));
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
  const tocadas = new Set(), sumar = new Set();
  if (!enviadosTodos.length && !r.cambios.length && !r.rechazados.length && !reemplazar && s.v === s.guardado) return tocadas;
  s.guardado = s.v;
  await db.transaccion(TABLAS, async (tx) => {
    for (const c of enviados) { const k = c.t + '/' + c.id; if (c.d) s.marcas[k] = c.m; else delete s.marcas[k]; }
    const poner = async ({ t, id, d }, forzar) => {
      if (!compartida(t, id)) return;
      const k = t + '/' + id, local = await tx.obtener(t, id), m = local && marca(t, local);
      // Si aquí también se cambió y todavía no se manda, se queda lo de aquí y sale en la siguiente vuelta
      if (!forzar && !reemplazar && (local ? m !== s.marcas[k] : k in s.marcas)) { if (!(d && m === marca(t, d))) return; }
      if (t === 'movimientos') sumar.add((d || local)?.productoId); if (t === 'productos' && !local) sumar.add(id);
      if (!d) { delete s.marcas[k]; if (local) { await tx.borrar(t, id); tocadas.add(t); } return; }
      // Se vuelve a conectar con ventas movidas mientras estuvo fuera: se queda la de aquí y el servidor une los pagos
      if (reemplazar && t === 'ventas' && local && m !== marca(t, d)) { s.marcas[k] = marca(t, d); return; }
      const nuevo = t === 'productos' ? { ...d, existencia: local?.existencia || 0, stock: local?.stock || {} } : d;
      s.marcas[k] = marca(t, nuevo);
      if (m !== s.marcas[k]) { await tx.guardar(t, nuevo); tocadas.add(t); }
    };
    for (const c of r.cambios) await poner(c, false);
    for (const c of r.rechazados) { if (c.conservar) s.marcas[c.t + '/' + c.id] = enviadosTodos.find((x) => x.t === c.t && x.id === c.id)?.m; else await poner(c, true); }
    // Primera vez en un aparato que no es el punto de partida: lo que el negocio no tiene, se quita
    if (reemplazar && !r.mas) for (const t of TABLAS) if (!DEL_DIA.includes(t)) for (const d of await tx.todos(t)) if (compartida(t, d.id) && !(`${t}/${d.id}` in s.marcas)) { await tx.borrar(t, d.id); tocadas.add(t); }
    if (sumar.size) { await recalcular(tx, sumar); tocadas.add('productos'); }
    if (r.letra) await tx.guardar('ajustes', { id: 'letra', valor: r.letra });
    // El dueño empezó en tiempo real: este aparato vuelve a numerar desde sus ventas de verdad
    const inicio = r.cambios.find((c) => c.t === 'ajustes' && c.id === 'arranque')?.d?.valor;
    if (inicio && tocadas.has('ajustes')) for (const [t, campo, id] of [['ventas', 'folio', 'folio'], ['cuentas', 'folioCot', 'folio_cot']]) {
      const n = (await tx.todos(t)).filter((x) => x.fecha >= inicio && String(x[campo]).startsWith(r.letra + '-')).map((x) => Number(String(x[campo]).split('-')[1]) || 0);
      await tx.guardar('ajustes', { id, valor: Math.max(0, ...n) });
    }
    await tx.guardar('ajustes', { id: 'sinc', valor: s });
  }, { silencio: true });
  return tocadas;
}

async function repasar(s) {
  const vistos = new Set(), tocadas = new Set(), meta = s.v; let desde = 0, r;
  do {
    r = await pedir('POST', '/sinc', { desde, cambios: [] }); desde = r.v;
    for (const c of r.cambios) vistos.add(c.t + '/' + c.id);
    if (!r.mas) {
      for (const k of Object.keys(s.marcas)) { const i = k.indexOf('/'), t = k.slice(0, i); if (DEL_DIA.includes(t) && !vistos.has(k)) r.cambios.push({ t, id: k.slice(i + 1), d: null }); }
      s.v = Math.max(meta, r.v); s.alcance = r.alcance; s.esquema = ESQUEMA; s.guardado = null;
    }
    (await aplicar(s, r, [], false)).forEach((t) => tocadas.add(t));
  } while (r.mas);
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
      if (e.listo) { llegando = true; s.marcas = {}; s.v = 0; sucios = null; } else {
        if (rol !== 'dueno') break; // falta que el dueño comparta los suyos
        lista = await pendientes(s.marcas);
        if (!Object.keys(s.marcas).length && !lista.some((c) => c.t === 'productos')) break; // un celular vacío no puede ser el punto de partida
      }
    }
    const va = lote(lista), fin = !s.listo && !llegando && va.length === lista.length;
    const r = await pedir('POST', '/sinc', { desde: s.v, cambios: va.map(({ t, id, d }) => { if (t !== 'productos' || !d) return { t, id, d }; const { existencia, stock, ...x } = d; return { t, id, d: x }; }), fin });
    if (!conexion() || conexion().id !== s.aparato) break; // lo desconectaron mientras tanto
    r.rechazados.forEach((c) => c.motivo && avisos.add(c.motivo));
    s.v = r.listo ? r.v : 0; if (r.listo && (!llegando || !r.mas)) s.listo = true;
    if (s.listo && !r.mas) localStorage.setItem('sinc_ultima', new Date().toISOString());
    if (llegando && s.listo) { s.alcance = r.alcance; s.esquema = ESQUEMA; }
    for (const t of await aplicar(s, r, va, llegando)) tocadas.add(t);
    if (llegando && s.listo) { llegando = false; continue; } // y ahora manda lo que solo está aquí
    if (!r.mas && va.length === lista.length && s.listo) {
      // Cambió la sucursal de este aparato: se vuelve a pedir todo y se quita lo que ya no le toca
      if (r.alcance !== undefined && (r.alcance !== s.alcance || s.esquema !== ESQUEMA)) (await repasar(s)).forEach((t) => tocadas.add(t));
      break;
    }
  }
  avisos.forEach((m) => toast(m, 'error'));
  if (tocadas.size) dispatchEvent(new CustomEvent('datos-compartidos', { detail: [...tocadas] }));
}
let corriendo = null, otra = false;
/** Manda lo que cambió aquí y trae lo de los demás. Nunca interrumpe: si falla, se intenta después. */
export function sincronizar() {
  if (!conexion() || !navigator.onLine) return Promise.resolve();
  if (corriendo) { otra = true; return corriendo; }
  return corriendo = prepararExistencias().then(vuelta).catch((e) => console.warn('Datos compartidos:', e.message)).finally(() => { corriendo = null; if (otra) { otra = false; sincronizar(); } });
}

let reloj;
/** Arranca los envíos: al guardar algo compartido, al volver a la app o al internet, y cada minuto con la app a la vista. */
export function iniciarSinc() {
  addEventListener('datos-guardados', ({ detail: { t, id } }) => {
    if (id === undefined ? !TABLAS.includes(t) : !compartida(t, id)) return;
    if (id === undefined) sucios = null; else sucios?.add(t + '/' + id);
    clearTimeout(reloj); reloj = setTimeout(sincronizar, 1500); });
  addEventListener('online', sincronizar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
  setInterval(() => { if (!document.hidden) sincronizar(); }, 60000);
  setTimeout(sincronizar, 1500);
}
