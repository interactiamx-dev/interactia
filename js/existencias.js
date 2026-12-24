// Existencias por sucursal. No se guarda "quedan 5": se suman los movimientos (entradas, ventas, regalos, ajustes).
// Así dos celulares pueden vender a la vez, aun sin internet, y al juntarse la cuenta sale bien.
// En cada producto se deja el resultado a la mano: `stock` = { sucursal: cantidad } y `existencia` = la suma.
import * as db from './db.js';
import { uid, hoyISO } from './util.js';
import { conexion } from './servidor.js';

const r3 = (n) => Math.round(n * 1000) / 1000;
export const SIN_ASIGNAR = '';
/** Lo que hay para vender en una sucursal; lo que todavía no se asigna a ninguna cuenta para todas. Sin sucursal = todo. */
export const existenciaEn = (p, sucursal) => (sucursal && p.stock ? r3((p.stock[sucursal] || 0) + (p.stock[SIN_ASIGNAR] || 0)) : p.existencia || 0);

/** Un movimiento dentro de una transacción ('productos' y 'movimientos'). `id` fijo evita que se cuente dos veces. */
export async function mover(tx, p, { id = uid(), cantidad, sucursal = '', tipo, motivo, fecha = hoyISO(), ref = null, empleado = '' }) {
  if (await tx.obtener('movimientos', id)) return;
  p.stock = { ...(p.stock || (p.existencia ? { [SIN_ASIGNAR]: p.existencia } : {})) };
  p.stock[sucursal] = r3((p.stock[sucursal] || 0) + cantidad);
  p.existencia = r3(Object.values(p.stock).reduce((a, n) => a + n, 0));
  await tx.guardar('productos', p);
  await tx.guardar('movimientos', { id, fecha, productoId: p.id, producto: p.nombre, tipo, cantidad: r3(cantidad), sucursal, motivo, ref, empleado });
}

/** Vuelve a sumar los movimientos. `ids` = solo esos productos. */
export async function recalcular(tx, ids = null) {
  const suma = new Map();
  for (const m of await tx.todos('movimientos')) {
    if (ids && !ids.has(m.productoId)) continue;
    const s = suma.get(m.productoId) || {}; s[m.sucursal || ''] = r3((s[m.sucursal || ''] || 0) + (Number(m.cantidad) || 0)); suma.set(m.productoId, s);
  }
  for (const p of await tx.todos('productos')) {
    if (ids && !ids.has(p.id)) continue;
    const stock = suma.get(p.id) || {}, existencia = r3(Object.values(stock).reduce((a, n) => a + n, 0));
    if (p.existencia !== existencia || JSON.stringify(p.stock || {}) !== JSON.stringify(stock)) await tx.guardar('productos', { ...p, stock, existencia });
  }
}

/** Una sola vez: lo que ya había contado sin movimiento se anota como existencia de partida. Conectados, solo desde el celular del dueño. */
export async function prepararExistencias() {
  if (await db.ajuste('inv_base')) return;
  const ajeno = conexion() && conexion().rol !== 'dueno';
  await db.transaccion(['productos', 'movimientos', 'ajustes'], async (tx) => {
    if (!ajeno) {
      const suma = new Map(); for (const m of await tx.todos('movimientos')) suma.set(m.productoId, r3((suma.get(m.productoId) || 0) + (Number(m.cantidad) || 0)));
      for (const p of await tx.todos('productos')) {
        const falta = r3((p.existencia || 0) - (suma.get(p.id) || 0));
        if (falta) await tx.guardar('movimientos', { id: 'base-' + p.id, fecha: hoyISO(), productoId: p.id, producto: p.nombre, tipo: 'base', cantidad: falta, sucursal: '', motivo: 'Existencia que ya tenías', ref: null, empleado: '' });
      }
    }
    await recalcular(tx);
    await tx.guardar('ajustes', { id: 'inv_base', valor: true });
  });
}
