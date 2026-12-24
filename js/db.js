// Base de datos local del navegador (IndexedDB). Guarda todo en el equipo: funciona sin internet.

const NOMBRE = 'interactia';
export const TABLAS = ['productos', 'categorias', 'clientes', 'ventas', 'movimientos', 'cuentas', 'proveedores', 'ajustes', 'turnos'];
let abierta;

function abrir() {
  abierta ??= new Promise((res, rej) => {
    const r = indexedDB.open(NOMBRE, 3);
    r.onupgradeneeded = () => {
      for (const t of TABLAS) if (!r.result.objectStoreNames.contains(t)) r.result.createObjectStore(t, { keyPath: 'id' });
    };
    r.onblocked = () => {
      const d = document.querySelector('#app') || document.body;
      const aviso = document.createElement('p');
      aviso.style.cssText = 'padding:24px;text-align:center';
      aviso.textContent = 'Interactia se está actualizando. Cierra las otras ventanas o pestañas de Interactia (y la app instalada) y se abrirá sola.';
      d.prepend(aviso);
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => { r.result.close(); location.reload(); };
      res(r.result);
    };
    r.onerror = () => rej(r.error);
  });
  return abierta;
}
const p = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });

async function una(tabla, modo, fn) {
  const d = await abrir();
  const t = d.transaction(tabla, modo);
  const out = await p(fn(t.objectStore(tabla)));
  await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  return out;
}

export const todos = (t) => una(t, 'readonly', (s) => s.getAll());
export const obtener = (t, id) => una(t, 'readonly', (s) => s.get(id));
const avisar = (t, id) => (r) => { globalThis.dispatchEvent?.(new CustomEvent('datos-guardados', { detail: { t, id } })); return r; };
export const guardar = (t, v) => una(t, 'readwrite', (s) => s.put(v)).then(avisar(t, v.id));
export const borrar = (t, id) => una(t, 'readwrite', (s) => s.delete(id)).then(avisar(t, id));
export const vaciar = (t) => una(t, 'readwrite', (s) => s.clear()).then(avisar(t));

export async function ajuste(id, defecto = null) { return (await obtener('ajustes', id))?.valor ?? defecto; }
export const guardarAjuste = (id, valor) => guardar('ajustes', { id, valor });

/** Varias operaciones juntas: o se guardan todas o ninguna (si se va la luz a media venta). */
export async function transaccion(tablas, fn, { silencio = false } = {}) {
  const tocados = [];
  const d = await abrir();
  return new Promise((res, rej) => {
    const t = d.transaction(tablas, 'readwrite');
    const api = {
      todos: (n) => p(t.objectStore(n).getAll()),
      obtener: (n, id) => p(t.objectStore(n).get(id)),
      guardar: (n, v) => { tocados.push([n, v.id]); return p(t.objectStore(n).put(v)); },
      borrar: (n, id) => { tocados.push([n, id]); return p(t.objectStore(n).delete(id)); },
    };
    let salida;
    fn(api).then((v) => { salida = v; }).catch((e) => { try { t.abort(); } catch { /* ya cerrada */ } rej(e); });
    t.oncomplete = () => { if (!silencio) tocados.forEach(([n, id]) => avisar(n, id)()); res(salida); };
    t.onabort = () => rej(t.error || new Error('Operación cancelada'));
  });
}
