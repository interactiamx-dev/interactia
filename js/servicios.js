// Operaciones que tocan varias tablas a la vez (venta, anulación, ajuste de inventario).
import * as db from './db.js';
import { totalesTicket, evaluarPagos } from './calc.js';
import { uid, hoyISO } from './util.js';
import { etiquetaSucursal } from './acceso.js';

/** Registra una venta completa. Descuenta inventario y guarda todo junto. */
export async function registrarVenta(cfg, carrito, pagos, usuario = null) {
  const { app } = cfg;
  const imp = app.impuestos;
  const tot = totalesTicket(carrito, imp);
  const ev = evaluarPagos(tot.total, pagos, app.metodos_pago);
  if (!carrito.lineas.length) throw new Error('El ticket está vacío');
  if (!ev.ok) throw new Error('El pago no cubre el total');

  // El cambio se resta del efectivo para que los reportes muestren lo que realmente entró
  let cambioPorDar = ev.cambio;
  const pagosFinal = pagos.map((p) => {
    const m = app.metodos_pago.find((x) => x.id === p.metodo);
    let aplicado = p.monto;
    if (m?.da_cambio && cambioPorDar > 0) { const d = Math.min(cambioPorDar, aplicado); aplicado -= d; cambioPorDar -= d; }
    return { metodo: p.metodo, nombre: m?.nombre || p.metodo, monto: aplicado, recibido: p.monto };
  });

  return db.transaccion(['ventas', 'productos', 'movimientos', 'ajustes', 'cuentas'], async (tx) => {
    const folio = ((await tx.obtener('ajustes', 'folio'))?.valor || 0) + 1;
    await tx.guardar('ajustes', { id: 'folio', valor: folio });
    const fecha = hoyISO();
    const venta = {
      id: uid(), folio, fecha, estado: 'completada',
      lineas: carrito.lineas.map((l, i) => ({
        productoId: l.productoId, nombre: l.nombre, cantidad: l.cantidad, precio: l.precio, costo: l.costo || 0,
        vendidoPor: l.vendidoPor, nota: l.nota || '', subtotal: tot.lineas[i].subtotal, descuento: tot.lineas[i].descuento, neto: tot.lineas[i].neto, impuesto: tot.lineas[i].impuesto,
      })),
      descuentoInfo: carrito.descuento ? { nombre: carrito.descuento.nombre, tipo: carrito.descuento.tipo, valor: carrito.descuento.valor } : null,
      subtotal: tot.subtotal, descuento: tot.descuento, impuestos: tot.impuestos, total: tot.total,
      pagos: pagosFinal, cambio: ev.cambio,
      clienteId: carrito.clienteId || null, clienteNombre: carrito.clienteNombre || '',
      empleadoId: usuario?.id || null, empleado: usuario?.nombre || '', sucursal: usuario ? etiquetaSucursal(cfg, usuario) || '' : '',
      tipoPedido: carrito.tipoPedido || null, nota: carrito.nota || '', cuentaNombre: carrito.cuentaNombre || '',
    };
    await moverInventario(tx, venta.lineas, -1, 'venta', `Venta #${folio}`, fecha, venta.id);
    await tx.guardar('ventas', venta);
    if (carrito.cuentaId) await tx.borrar('cuentas', carrito.cuentaId);
    return venta;
  });
}

async function moverInventario(tx, lineas, signo, tipo, motivo, fecha, ref) {
  const porProducto = new Map();
  for (const l of lineas) if (l.productoId) porProducto.set(l.productoId, (porProducto.get(l.productoId) || 0) + l.cantidad);
  for (const [id, cant] of porProducto) {
    const p = await tx.obtener('productos', id);
    if (!p || !p.seguirInventario) continue;
    p.existencia = Math.round(((p.existencia || 0) + signo * cant) * 1000) / 1000;
    await tx.guardar('productos', p);
    await tx.guardar('movimientos', { id: uid(), fecha, productoId: id, producto: p.nombre, tipo, cantidad: signo * cant, saldo: p.existencia, motivo, ref });
  }
}

/** tipo: 'reembolsada' (el cliente devolvió) o 'cancelada' (error de captura). Regresa el stock. */
export async function anularVenta(id, tipo) {
  return db.transaccion(['ventas', 'productos', 'movimientos'], async (tx) => {
    const v = await tx.obtener('ventas', id);
    if (!v || v.estado !== 'completada') throw new Error('Este recibo ya fue reembolsado o cancelado');
    const fecha = hoyISO();
    v.estado = tipo;
    v.fechaAnulacion = fecha;
    await moverInventario(tx, v.lineas, +1, tipo === 'reembolsada' ? 'reembolso' : 'cancelacion', `${tipo === 'reembolsada' ? 'Reembolso' : 'Cancelación'} del recibo #${v.folio}`, fecha, v.id);
    await tx.guardar('ventas', v);
    return v;
  });
}

/** Ajuste manual de existencias. modo: 'sumar' | 'restar' | 'fijar' */
export async function ajustarExistencia(productoId, modo, cantidad, motivo) {
  return db.transaccion(['productos', 'movimientos'], async (tx) => {
    const p = await tx.obtener('productos', productoId);
    if (!p) throw new Error('Producto no encontrado');
    const antes = p.existencia || 0;
    const despues = modo === 'sumar' ? antes + cantidad : modo === 'restar' ? antes - cantidad : cantidad;
    p.existencia = Math.round(despues * 1000) / 1000;
    p.seguirInventario = true;
    await tx.guardar('productos', p);
    await tx.guardar('movimientos', { id: uid(), fecha: hoyISO(), productoId, producto: p.nombre, tipo: 'ajuste', cantidad: Math.round((p.existencia - antes) * 1000) / 1000, saldo: p.existencia, motivo });
    return p;
  });
}
