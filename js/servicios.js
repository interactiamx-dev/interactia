// Operaciones que tocan varias tablas a la vez (venta, anulación, ajuste de inventario).
import * as db from './db.js';
import { totalesTicket, evaluarPagos, recargoPlazo, totalConPlazo, tasaForma } from './calc.js';
import { uid, hoyISO } from './util.js';
import { etiquetaSucursal, sesion } from './acceso.js';
import { mover } from './existencias.js';

/**
 * Deja los pagos listos para guardar. El cambio se resta del efectivo (los reportes muestran lo que realmente entró) y,
 * si un pago va a meses, se le suma su propia comisión: `monto` es lo que se cobra en la terminal.
 */
function prepararPagos(pagos, cambio, metodos) {
  let cambioPorDar = cambio;
  return pagos.map((p) => {
    const m = metodos.find((x) => x.id === p.metodo);
    let aplicado = p.monto;
    if (m?.da_cambio && cambioPorDar > 0) { const d = Math.min(cambioPorDar, aplicado); aplicado -= d; cambioPorDar -= d; }
    const plazo = p.plazo?.meses && !m?.da_cambio ? { meses: p.plazo.meses, comision: p.plazo.comision } : null;
    const recargo = plazo ? recargoPlazo(aplicado, plazo.comision) : 0;
    return { pid: uid(), metodo: p.metodo, nombre: m?.nombre || p.metodo, monto: aplicado + recargo, recibido: p.monto + recargo, ...(plazo ? { plazo, recargo } : tasaForma(m) ? { tasa: tasaForma(m) } : {}) };
  });
}
/** Con aparatos conectados cada uno numera con su letra (A-15, B-7): así dos celulares nunca repiten un recibo. */
const conLetra = async (tx, n) => { const l = (await tx.obtener('ajustes', 'letra'))?.valor; return l ? `${l}-${n}` : n; };
const sumaRecargos = (pagos) => pagos.reduce((a, p) => a + (p.recargo || 0), 0);

/** Registra una venta completa. Descuenta inventario y guarda todo junto. */
export async function registrarVenta(cfg, carrito, pagos, usuario = null, extra = {}) {
  const { app } = cfg;
  const imp = app.impuestos;
  const tot = totalesTicket(carrito, imp);
  const totalCobrar = tot.total; // sin comisiones: cada pago a meses suma la suya
  if (!carrito.lineas.length) throw new Error('El ticket está vacío');
  // Anticipo: se paga una parte ahora y el resto queda pendiente
  const anticipo = !!extra.anticipo;
  const ev = anticipo
    ? { pagado: pagos.reduce((a, p) => a + p.monto, 0), falta: 0, cambio: 0, ok: true }
    : evaluarPagos(totalCobrar, pagos, app.metodos_pago);
  if (anticipo && (ev.pagado <= 0 || ev.pagado >= totalCobrar)) throw new Error('El anticipo debe ser mayor a $0 y menor al total');
  if (!ev.ok) throw new Error('El pago no cubre el total');

  const pagosFinal = prepararPagos(pagos, ev.cambio, app.metodos_pago);
  const recargo = sumaRecargos(pagosFinal);

  return db.transaccion(['ventas', 'productos', 'movimientos', 'ajustes', 'cuentas'], async (tx) => {
    const n = ((await tx.obtener('ajustes', 'folio'))?.valor || 0) + 1, folio = await conLetra(tx, n);
    await tx.guardar('ajustes', { id: 'folio', valor: n });
    const fecha = hoyISO();
    const sucElegida = (app.sucursales || []).find((x) => x.id === carrito.sucursalId);
    const venta = {
      id: uid(), folio, fecha, estado: anticipo ? 'pendiente' : 'completada',
      saldo: anticipo ? totalCobrar - ev.pagado : 0, programado: anticipo ? (extra.programado || null) : null, programados: anticipo ? (extra.programados || []) : [],
      recargo, plazos: null,
      lineas: carrito.lineas.map((l, i) => ({
        productoId: l.productoId, nombre: l.nombre, cantidad: l.cantidad, precio: l.precio, costo: l.costo || 0,
        vendidoPor: l.vendidoPor, ...(l.regalo ? { regalo: true } : {}), ...(l.promo ? { promo: l.promo } : {}), nota: l.nota || '', orden: l.orden ?? 99, subtotal: tot.lineas[i].subtotal, descuento: tot.lineas[i].descuento, neto: tot.lineas[i].neto, impuesto: tot.lineas[i].impuesto,
      })),
      descuentoInfo: carrito.descuento ? { nombre: carrito.descuento.nombre, tipo: carrito.descuento.tipo, valor: carrito.descuento.valor } : null,
      subtotal: tot.subtotal, descuento: tot.descuento, regalos: tot.regalos, promos: tot.promos, impuestos: tot.impuestos, total: totalCobrar + recargo,
      pagos: pagosFinal, cambio: ev.cambio,
      clienteId: carrito.clienteId || null, clienteNombre: carrito.clienteNombre || '',
      empleadoId: usuario?.id || null, empleado: usuario?.nombre || '', sucursal: sucElegida ? sucElegida.nombre : usuario ? etiquetaSucursal(cfg, usuario) || '' : '',
      // Un negocio con sucursales puede vender sin elegirla: sale de lo que no está asignado
      sucursalInv: (app.sucursales || []).some((x) => x.nombre === (sucElegida?.nombre || (usuario && etiquetaSucursal(cfg, usuario)))) ? sucElegida?.nombre || etiquetaSucursal(cfg, usuario) : '',
      tipoPedido: carrito.tipoPedido || null, nota: carrito.nota || '', cuentaNombre: carrito.cuentaNombre || '',
    };
    await moverInventario(tx, venta, venta.lineas, -1, 'venta', `Venta #${folio}`, fecha, 'v');
    await tx.guardar('ventas', venta);
    if (carrito.cuentaId) await tx.borrar('cuentas', carrito.cuentaId);
    return venta;
  });
}

/** Inventario de un recibo. Los regalos van aparte para que se vean en el historial. `clave` fija el movimiento: si dos aparatos cancelan lo mismo, regresa una sola vez. */
async function moverInventario(tx, venta, lineas, signo, tipo, motivo, fecha, clave = null) {
  const grupos = new Map();
  for (const l of lineas) if (l.productoId) { const k = l.productoId + (l.regalo ? '/r' : ''), g = grupos.get(k) || { id: l.productoId, regalo: !!l.regalo, n: 0 }; g.n += l.cantidad; grupos.set(k, g); }
  for (const [k, g] of grupos) {
    const p = await tx.obtener('productos', g.id);
    if (!p || !p.seguirInventario) continue;
    await mover(tx, p, { id: clave ? `${venta.id}-${clave}-${k}` : undefined, cantidad: signo * g.n, sucursal: venta.sucursalInv ?? venta.sucursal ?? '', tipo: g.regalo && signo < 0 ? 'regalo' : tipo, motivo: (g.regalo ? '🎁 Regalo · ' : '') + motivo, fecha, ref: venta.id, empleado: venta.empleado || '' });
  }
}

/** tipo: 'reembolsada' (el cliente devolvió) o 'cancelada' (error de captura). Regresa el stock. */
export async function anularVenta(id, tipo) {
  return db.transaccion(['ventas', 'productos', 'movimientos'], async (tx) => {
    const v = await tx.obtener('ventas', id);
    if (!v || (v.estado !== 'completada' && v.estado !== 'pendiente')) throw new Error('Este recibo ya fue reembolsado o cancelado');
    const fecha = hoyISO();
    v.estado = tipo;
    v.fechaAnulacion = fecha;
    await moverInventario(tx, v, v.lineas, +1, tipo === 'reembolsada' ? 'reembolso' : 'cancelacion', `${tipo === 'reembolsada' ? 'Reembolso' : 'Cancelación'} del recibo #${v.folio}`, fecha, 'x');
    await tx.guardar('ventas', v);
    return v;
  });
}

/** Ajuste manual de existencias en una sucursal. modo: 'sumar' | 'restar' | 'fijar' */
export async function ajustarExistencia(productoId, modo, cantidad, motivo, sucursal = '') {
  return db.transaccion(['productos', 'movimientos'], async (tx) => {
    const p = await tx.obtener('productos', productoId);
    if (!p) throw new Error('Producto no encontrado');
    p.seguirInventario = true;
    const antes = p.stock ? p.stock[sucursal] || 0 : p.existencia || 0;
    const cambio = modo === 'sumar' ? cantidad : modo === 'restar' ? -cantidad : cantidad - antes;
    await mover(tx, p, { cantidad: cambio, sucursal, tipo: 'ajuste', motivo, empleado: sesion.usuario?.nombre || '' });
    return p;
  });
}
/** Pasa piezas de una sucursal a otra (sale de una y entra a la otra, juntas). */
export async function pasarExistencia(productoId, de, a, cantidad) {
  if (de === a) throw new Error('Elige dos lugares distintos');
  return db.transaccion(['productos', 'movimientos'], async (tx) => {
    const p = await tx.obtener('productos', productoId), quien = sesion.usuario?.nombre || '', n = (s) => s || 'Sin asignar';
    if (!(cantidad > 0) || cantidad > (p.stock?.[de] || 0)) throw new Error(`En ${n(de)} solo hay ${p.stock?.[de] || 0}`);
    await mover(tx, p, { cantidad: -cantidad, sucursal: de, tipo: 'traspaso', motivo: `Pasó a ${n(a)}`, empleado: quien });
    await mover(tx, p, { cantidad, sucursal: a, tipo: 'traspaso', motivo: `Llegó de ${n(de)}`, empleado: quien });
    return p;
  });
}

/** Cobra todo o parte del saldo de una venta con anticipo. Al llegar a $0 queda completada. */
export async function cobrarSaldo(cfg, id, pagos, carrito = null) {
  const metodos = cfg.app.metodos_pago;
  return db.transaccion(['ventas', 'productos', 'movimientos'], async (tx) => {
    const v = await tx.obtener('ventas', id);
    if (!v || v.estado !== 'pendiente') throw new Error('Este recibo no tiene saldo pendiente');
    const fecha = hoyISO();
    // Si al cobrar se agregaron o cambiaron artículos, el recibo se actualiza con el nuevo total
    if (carrito) {
      const tot = totalesTicket(carrito, cfg.app.impuestos);
      const nuevas = carrito.lineas.map((l, i) => ({
        productoId: l.productoId, nombre: l.nombre, cantidad: l.cantidad, precio: l.precio, costo: l.costo || 0,
        vendidoPor: l.vendidoPor, ...(l.regalo ? { regalo: true } : {}), ...(l.promo ? { promo: l.promo } : {}), nota: l.nota || '', orden: l.orden ?? 99, subtotal: tot.lineas[i].subtotal, descuento: tot.lineas[i].descuento, neto: tot.lineas[i].neto, impuesto: tot.lineas[i].impuesto,
      }));
      await moverInventario(tx, v, v.lineas, +1, 'ajuste', `Recibo #${v.folio} actualizado`, fecha);
      await moverInventario(tx, v, nuevas, -1, 'venta', `Recibo #${v.folio} actualizado`, fecha);
      const pagado = v.pagos.reduce((a, p) => a + p.monto, 0);
      v.lineas = nuevas; v.subtotal = tot.subtotal; v.descuento = tot.descuento; v.regalos = tot.regalos; v.promos = tot.promos; v.impuestos = tot.impuestos;
      v.total = tot.total + (v.recargo || 0); // las comisiones ya acordadas se conservan
      v.descuentoInfo = carrito.descuento ? { nombre: carrito.descuento.nombre, tipo: carrito.descuento.tipo, valor: carrito.descuento.valor } : null;
      v.saldo = v.total - pagado;
      if (v.saldo <= 0) throw new Error('El nuevo total no deja saldo por cobrar');
    }
    const ev = evaluarPagos(v.saldo, pagos, metodos);
    if (!ev.ok) throw new Error('El pago no cubre el saldo');
    const nuevos = prepararPagos(pagos, ev.cambio, metodos), recargo = sumaRecargos(nuevos);
    v.pagos.push(...nuevos.map((p) => ({ ...p, fecha, saldoPago: true })));
    v.recargo = (v.recargo || 0) + recargo; v.total += recargo;
    v.saldo = 0; v.programado = null; v.programados = []; v.estado = 'completada'; v.cambio = ev.cambio;
    await tx.guardar('ventas', v);
    return v;
  });
}

// ---------- Cotizaciones (se guardan en "cuentas" con tipo 'cotizacion') ----------
const sumaMeses = (iso, n) => { const d = new Date(iso); d.setMonth(d.getMonth() + n); return d.toISOString(); };

/** Guarda el recibo en curso como cotización. Se borra sola después de `conservar_meses`. */
export async function guardarCotizacion(cfg, carrito, usuario = null) {
  const conf = cfg.flujos.cotizacion || {};
  const vigencia = conf.vigencia_dias || 15, meses = conf.conservar_meses || 2;
  if (!carrito.lineas.some((l) => l.precio > 0)) throw new Error('Agrega al menos un artículo con precio');
  return db.transaccion(['ajustes', 'cuentas'], async (tx) => {
    const n = ((await tx.obtener('ajustes', 'folio_cot'))?.valor || 0) + 1;
    await tx.guardar('ajustes', { id: 'folio_cot', valor: n });
    const fecha = hoyISO();
    const id = carrito.cuentaId && (await tx.obtener('cuentas', carrito.cuentaId))?.tipo === 'cotizacion' ? carrito.cuentaId : uid();
    const previa = await tx.obtener('cuentas', id);
    const c = { ...carrito, id, cuentaId: id, tipo: 'cotizacion', folioCot: previa?.folioCot || await conLetra(tx, n), cuentaNombre: carrito.clienteNombre || 'Cotización',
      // Se queda con la sucursal y la persona que la hicieron, aunque después la corrija otra
      sucursal: previa?.sucursal || (cfg.app.sucursales || []).find((x) => x.id === carrito.sucursalId)?.nombre || (usuario ? etiquetaSucursal(cfg, usuario) || '' : ''),
      empleado: previa?.empleado || usuario?.nombre || '',
      fecha, vigenciaDias: vigencia, venceVigencia: new Date(Date.parse(fecha) + vigencia * 86400000).toISOString(), vence: sumaMeses(fecha, meses) };
    await tx.guardar('cuentas', c);
    return c;
  });
}

/** Borra las cotizaciones que ya cumplieron su tiempo de conservación. */
export async function limpiarCotizaciones() {
  const ahora = new Date().toISOString();
  const viejas = (await db.todos('cuentas')).filter((c) => c.tipo === 'cotizacion' && c.vence && c.vence < ahora);
  for (const c of viejas) await db.borrar('cuentas', c.id);
  return viejas.length;
}

/** Arma algo parecido a una venta para dibujar el recibo de una cotización. */
export function cotizacionComoRecibo(cfg, c) {
  const tot = totalesTicket(c, cfg.app.impuestos);
  const dif = cfg.flujos.pagos_diferidos;
  const opcionesMeses = dif?.activo && cfg.flujos.cotizacion?.mostrar_meses !== false
    ? dif.plazos.map((p) => { const t = totalConPlazo(tot.total, p.comision); return { meses: p.meses, total: t, mensual: Math.ceil(t / p.meses) }; }) : [];
  return {
    id: c.id, folio: 'C' + c.folioCot, fecha: c.fecha, estado: 'cotizacion', cotizacion: { vigenciaDias: c.vigenciaDias, hasta: c.venceVigencia },
    lineas: c.lineas.map((l, i) => ({ nombre: l.nombre, cantidad: l.cantidad, precio: l.precio, vendidoPor: l.vendidoPor, ...(l.regalo ? { regalo: true } : {}), ...(l.promo ? { promo: l.promo } : {}), nota: l.nota || '', orden: l.orden ?? 99, subtotal: tot.lineas[i].subtotal })),
    descuentoInfo: c.descuento ? { nombre: c.descuento.nombre } : null, subtotal: tot.subtotal, descuento: tot.descuento, regalos: tot.regalos, promos: tot.promos, impuestos: tot.impuestos, total: tot.total,
    pagos: [], cambio: 0, clienteNombre: c.clienteNombre || '', sucursal: '', nota: c.nota || '', saldo: 0, opcionesMeses,
  };
}
