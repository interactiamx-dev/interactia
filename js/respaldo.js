// Respaldo: guarda todos los datos en un archivo que tú conservas (y puedes subir a tu Drive).
import * as db from './db.js';
import { descargar, sello, aCSV, uid } from './util.js';
import { mover, recalcular } from './existencias.js';

export const VERSION_APP = '0.9.83';

export async function armarRespaldo() {
  const datos = {};
  for (const t of db.TABLAS) datos[t] = await db.todos(t);
  datos.ajustes = datos.ajustes.filter((a) => !['sinc', 'letra'].includes(a.id)); // son de este aparato, no del negocio
  return { app: 'interactia', formato: 1, version_app: VERSION_APP, fecha: new Date().toISOString(), datos };
}

export async function exportarRespaldo() {
  const r = await armarRespaldo();
  const nombre = `interactia-respaldo-${sello()}.json`;
  descargar(nombre, JSON.stringify(r));
  await db.guardarAjuste('ultimo_respaldo', r.fecha);
  return nombre;
}

export function validarRespaldo(r) {
  if (!r || r.app !== 'interactia' || !r.datos) throw new Error('Este archivo no es un respaldo de Interactia');
  for (const t of db.TABLAS) { if (r.datos[t] === undefined && ['proveedores', 'turnos'].includes(t)) r.datos[t] = []; if (!Array.isArray(r.datos[t])) throw new Error(`El respaldo está incompleto (falta “${t}”)`); }
  return r;
}

export async function restaurarRespaldo(r) {
  validarRespaldo(r);
  // De un jalón: si algo falla a la mitad no queda nada borrado (y nada a medias se comparte con los demás aparatos)
  await db.transaccion(db.TABLAS, async (tx) => {
    const sinc = await tx.obtener('ajustes', 'sinc'), arranque = (await tx.obtener('ajustes', 'arranque'))?.valor || '', propios = [];
    if (sinc) for (const id of ['sinc', 'letra', 'folio', 'folio_cot', 'arranque', 'inv_base']) { const a = await tx.obtener('ajustes', id); if (a) propios.push(a); }
    for (const t of db.TABLAS) {
      // Con los aparatos conectados, un respaldo viejo no borra ni regresa ventas, clientes o cotizaciones: solo repone las que falten
      if (sinc && ['ventas', 'clientes', 'cuentas', 'movimientos', 'turnos'].includes(t)) {
        const hay = new Set((await tx.todos(t)).map((x) => x.id));
        for (const v of r.datos[t]) if (!hay.has(v.id) && (v.fecha || v.creado || '9') >= arranque) await tx.guardar(t, v);
        continue;
      }
      for (const v of await tx.todos(t)) await tx.borrar(t, v.id);
      for (const v of r.datos[t]) if (t !== 'ajustes' || !['sinc', 'letra'].includes(v.id)) await tx.guardar(t, v);
    }
    for (const a of propios) await tx.guardar('ajustes', a);
    if (sinc) { await recalcular(tx); await tx.guardar('ajustes', { id: 'inv_base', valor: true }); }
  });
  await db.guardarAjuste('ultimo_respaldo', new Date().toISOString());
}

export async function diasDesdeRespaldo() {
  const f = await db.ajuste('ultimo_respaldo', null);
  return f ? Math.floor((Date.now() - new Date(f)) / 86400000) : null;
}

const pesos = (c) => ((c || 0) / 100).toFixed(2);
export async function exportarCSV(que) {
  let filas;
  if (que === 'ventas') {
    const v = (await db.todos('ventas')).sort((a, b) => a.fecha.localeCompare(b.fecha));
    filas = [['Recibo', 'Fecha', 'Estado', 'Cliente', 'Artículos', 'Subtotal', 'Descuento', 'Total', 'Pagos'],
      ...v.map((x) => [x.folio, x.fecha, x.estado, x.clienteNombre, x.lineas.map((l) => `${l.cantidad} ${l.nombre}${l.regalo ? ' (regalo)' : l.promo ? ` (${l.promo} % desc.)` : ''}`).join('; '), pesos(x.subtotal), pesos(x.descuento), pesos(x.total), x.pagos.map((p) => `${p.nombre}: ${pesos(p.monto)}`).join('; ')])];
  } else if (que === 'productos') {
    const [p, c] = await Promise.all([db.todos('productos'), db.todos('categorias')]);
    filas = [['Nombre', 'Categoría', 'Precio', 'Costo', 'Se vende por', 'REF', 'Código de barras', 'Control de existencias', 'Existencia', 'Mínimo', 'Visible'],
      ...p.map((x) => [x.nombre, c.find((k) => k.id === x.categoriaId)?.nombre || '', pesos(x.precio), pesos(x.costo), x.vendidoPor, x.sku, x.codigo, x.seguirInventario ? 'sí' : 'no', x.existencia, x.minimo, x.activo === false ? 'no' : 'sí'])];
  } else {
    const c = await db.todos('clientes');
    filas = [['Nombre', 'Teléfono', 'Correo', 'Notas'], ...c.map((x) => [x.nombre, x.telefono, x.email, x.notas])];
  }
  descargar(`interactia-${que}-${sello()}.csv`, aCSV(filas), 'text/csv');
}

async function cargarArchivo(ruta, { omitirExistentes }) {
  const r = await fetch(ruta, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`No encontré ${ruta}`);
  let ej;
  try { ej = await r.json(); } catch { throw new Error(`${ruta} tiene un error de escritura (revisa comas y comillas)`); }
  const ahora = new Date().toISOString();
  const catsActuales = omitirExistentes ? await db.todos('categorias') : [];
  const prodsActuales = omitirExistentes ? await db.todos('productos') : [];
  const norm = (t) => String(t || '').trim().toLowerCase();
  const ids = Object.fromEntries(catsActuales.map((c) => [c.nombre, c.id]));
  const cuenta = { categorias: 0, productos: 0, clientes: 0 };
  for (const [i, c] of (ej.categorias || []).entries()) {
    const ya = omitirExistentes && catsActuales.find((x) => norm(x.nombre) === norm(c.nombre));
    if (ya) { ids[c.nombre] = ya.id; if (ya.orden == null || (c.ejes && !ya.ejes)) await db.guardar('categorias', { ...ya, orden: ya.orden ?? i, ejes: ya.ejes || c.ejes || [] }); continue; }
    const id = uid(); ids[c.nombre] = id; cuenta.categorias++;
    await db.guardar('categorias', { id, nombre: c.nombre, color: c.color || '#007D90', orden: i, ejes: c.ejes || [] });
  }
  // Versiones anteriores cargaban las micas como "Mica: Monofocal"; se reemplazan por la versión con grupos.
  if (omitirExistentes) for (const x of prodsActuales.filter((x) => /^(Mica|Material|Tratamiento|Alto índice): /.test(x.nombre))) { await db.borrar('productos', x.id); prodsActuales.splice(prodsActuales.indexOf(x), 1); }
  for (const p of ej.productos || []) {
    const igual = omitirExistentes && prodsActuales.find((x) => norm(x.nombre) === norm(p.nombre));
    if (igual) { // repara precios dañados por un error de versiones anteriores (más de $99,000.00)
      if ((igual.precio || 0) > 9900000 || (igual.costo || 0) > 9900000) await db.guardar('productos', { ...igual, precio: igual.precio > 9900000 ? Math.round((p.precio || 0) * 100) : igual.precio, costo: igual.costo > 9900000 ? Math.round((p.costo || 0) * 100) : igual.costo });
      continue;
    }
    cuenta.productos++;
    const nuevo = {
      id: uid(), nombre: p.nombre, categoriaId: ids[p.categoria] || null, precio: Math.round((p.precio || 0) * 100), costo: Math.round((p.costo || 0) * 100),
      vendidoPor: p.vendidoPor || 'pieza', precioAbierto: !!p.precioAbierto, impuesto: p.impuesto !== false, sku: p.sku || '', codigo: p.codigo || '',
      seguirInventario: !!p.seguir, existencia: p.existencia || 0, minimo: p.minimo || 0, activo: p.activo !== false, extra: p.extra || {}, variantes: p.variantes || null, grupo: p.grupo || '', icono: p.icono || '', orden: p.orden ?? null, creado: ahora,
    };
    const n = nuevo.existencia; nuevo.existencia = 0; nuevo.stock = {};
    await db.transaccion(['productos', 'movimientos'], async (tx) => { await tx.guardar('productos', nuevo); if (n) await mover(tx, nuevo, { id: 'base-' + nuevo.id, cantidad: n, tipo: 'base', motivo: 'Existencia inicial' }); });
  }
  for (const c of ej.clientes || []) { cuenta.clientes++; await db.guardar('clientes', { id: uid(), ...c, extra: c.extra || {}, creado: ahora }); }
  return cuenta;
}
export const cargarEjemplos = () => cargarArchivo('config/ejemplos.json', { omitirExistentes: false });
export async function cargarCatalogoInicial() {
  const perfil = await db.ajuste('perfil', null);
  if (!perfil || perfil === 'vacio') throw new Error('Tu negocio empezó vacío: no hay artículos de ejemplo para cargar');
  return cargarArchivo(`config/perfiles/${perfil}.json`, { omitirExistentes: true });
}

/** Cuenta lo que se borraría al "empezar en tiempo real" (solo ventas, cuentas guardadas y clientes). */
export async function contarPruebas() {
  const [ventas, cuentas, clientes] = await Promise.all(['ventas', 'cuentas', 'clientes'].map((t) => db.todos(t)));
  return { ventas: ventas.length, cuentas: cuentas.length, clientes: clientes.length };
}

/**
 * Deja la app limpia para trabajar de verdad: borra ventas, cuentas guardadas y clientes (lo de prueba)
 * y regresa las existencias a como estaban antes de esas ventas. NO toca catálogo, sucursales, personal ni ajustes.
 */
export async function limpiarPruebas() {
  const ventas = await db.todos('ventas');
  const ids = new Set(ventas.map((v) => v.id));
  const deVenta = (await db.todos('movimientos')).filter((m) => m.ref && ids.has(m.ref));
  await db.transaccion(['productos', 'movimientos'], async (tx) => { for (const m of deVenta) await tx.borrar('movimientos', m.id); await recalcular(tx); });
  for (const t of ['ventas', 'cuentas', 'clientes', 'turnos']) await db.vaciar(t);
  await db.guardarAjuste('folio', 0); await db.guardarAjuste('folio_cot', 0);
  await db.guardarAjuste('carrito', null);
  const ahora = new Date().toISOString();
  await db.guardarAjuste('en_produccion', ahora); await db.guardarAjuste('arranque', ahora); // "arranque" se comparte: los demás aparatos también se limpian
}
