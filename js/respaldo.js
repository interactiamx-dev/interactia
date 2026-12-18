// Respaldo: guarda todos los datos en un archivo que tú conservas (y puedes subir a tu Drive).
import * as db from './db.js';
import { descargar, sello, aCSV, uid } from './util.js';

export const VERSION_APP = '0.1.0';

export async function armarRespaldo() {
  const datos = {};
  for (const t of db.TABLAS) datos[t] = await db.todos(t);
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
  for (const t of db.TABLAS) if (!Array.isArray(r.datos[t])) throw new Error(`El respaldo está incompleto (falta “${t}”)`);
  return r;
}

export async function restaurarRespaldo(r) {
  validarRespaldo(r);
  for (const t of db.TABLAS) {
    await db.vaciar(t);
    for (const v of r.datos[t]) await db.guardar(t, v);
  }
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
    const v = (await db.todos('ventas')).sort((a, b) => a.folio - b.folio);
    filas = [['Recibo', 'Fecha', 'Estado', 'Cliente', 'Artículos', 'Subtotal', 'Descuento', 'Total', 'Pagos'],
      ...v.map((x) => [x.folio, x.fecha, x.estado, x.clienteNombre, x.lineas.map((l) => `${l.cantidad} ${l.nombre}`).join('; '), pesos(x.subtotal), pesos(x.descuento), pesos(x.total), x.pagos.map((p) => `${p.nombre}: ${pesos(p.monto)}`).join('; ')])];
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

export async function cargarEjemplos() {
  const ej = await (await fetch('config/ejemplos.json', { cache: 'no-cache' })).json();
  const ids = {};
  for (const c of ej.categorias || []) { const id = uid(); ids[c.nombre] = id; await db.guardar('categorias', { id, nombre: c.nombre, color: c.color }); }
  for (const p of ej.productos || []) {
    await db.guardar('productos', {
      id: uid(), nombre: p.nombre, categoriaId: ids[p.categoria] || null, precio: Math.round((p.precio || 0) * 100), costo: Math.round((p.costo || 0) * 100),
      vendidoPor: p.vendidoPor || 'pieza', precioAbierto: !!p.precioAbierto, impuesto: true, sku: '', codigo: '', seguirInventario: !!p.seguir, existencia: p.existencia || 0, minimo: p.minimo || 0, activo: true, extra: {}, creado: new Date().toISOString(),
    });
  }
  for (const c of ej.clientes || []) await db.guardar('clientes', { id: uid(), ...c, extra: {}, creado: new Date().toISOString() });
}
