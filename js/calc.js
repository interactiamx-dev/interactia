// Cálculos puros (sin pantalla ni base de datos). Todo el dinero va en CENTAVOS (enteros)
// para evitar errores de redondeo: $35.50 se guarda como 3550.

export const subtotalLinea = (l) => Math.round((Number(l.cantidad) || 0) * (Number(l.precio) || 0));

export function montoDescuento(descuento, subtotal) {
  if (!descuento) return 0;
  const v = Number(descuento.valor) || 0;
  const m = descuento.tipo === 'porcentaje' ? Math.round((subtotal * v) / 100) : Math.round(v);
  return Math.max(0, Math.min(m, subtotal));
}

/**
 * lineas: [{cantidad, precio, gravable}]  descuento: {tipo, valor(centavos si 'monto')} | null
 * impuestos: [{id, nombre, tasa, modo:'incluido'|'agregado', activo}]
 */
export function calcularTotales({ lineas, descuento = null, impuestos = [] }) {
  const activos = impuestos.filter((i) => i.activo !== false);
  const subs = lineas.map(subtotalLinea);
  const subtotal = subs.reduce((a, b) => a + b, 0);
  // Los artículos de regalo se descuentan completos; el descuento del ticket se calcula sobre lo demás
  const cobrables = subs.map((s, i) => (lineas[i].regalo ? 0 : s));
  const base = cobrables.reduce((a, b) => a + b, 0);
  const regalos = subtotal - base;
  const desc = montoDescuento(descuento, base);

  // Reparte el descuento entre las líneas en proporción a su importe
  let restante = desc;
  const ultima = cobrables.reduce((u, s, i) => (s > 0 ? i : u), -1);
  const descLinea = subs.map((s, i) => {
    if (lineas[i].regalo) return s;
    if (i === ultima) return restante;
    const d = base ? Math.round((desc * s) / base) : 0;
    restante -= d;
    return d;
  });

  const porImpuesto = new Map(activos.map((i) => [i.id, { id: i.id, nombre: i.nombre, tasa: i.tasa, modo: i.modo, monto: 0 }]));
  let agregado = 0;
  const detalle = lineas.map((l, i) => {
    const neto = subs[i] - descLinea[i];
    let impLinea = 0;
    if (l.gravable) {
      for (const imp of activos) {
        const r = (Number(imp.tasa) || 0) / 100;
        const monto = imp.modo === 'agregado' ? Math.round(neto * r) : neto - Math.round(neto / (1 + r));
        porImpuesto.get(imp.id).monto += monto;
        if (imp.modo === 'agregado') agregado += monto;
        impLinea += monto;
      }
    }
    return { subtotal: subs[i], descuento: descLinea[i], neto, impuesto: impLinea };
  });

  return {
    subtotal,
    descuento: desc + regalos,
    regalos,
    impuestos: [...porImpuesto.values()].filter((i) => i.monto !== 0),
    impuestoAgregado: agregado,
    total: subtotal - desc - regalos + agregado,
    lineas: detalle,
  };
}

/** Totales de un ticket: el IVA solo se suma si la casilla "IVA" del ticket está marcada. */
export function totalesTicket(carrito, impuestos = []) {
  const imp = carrito.iva ? impuestos.filter((i) => i.activo !== false).map((i) => ({ ...i, modo: 'agregado' })) : [];
  return calcularTotales({ lineas: carrito.lineas.map((l) => ({ ...l, gravable: true })), descuento: carrito.descuento, impuestos: imp });
}

export const sumaPagos = (pagos) => pagos.reduce((a, p) => a + (Number(p.monto) || 0), 0);

/** Revisa si los pagos alcanzan y calcula el cambio. El cambio solo sale del efectivo. */
export function evaluarPagos(total, pagos, metodos) {
  const pagado = sumaPagos(pagos);
  const falta = Math.max(0, total - pagado);
  const exceso = Math.max(0, pagado - total);
  const efectivo = pagos
    .filter((p) => metodos.find((m) => m.id === p.metodo)?.da_cambio)
    .reduce((a, p) => a + p.monto, 0);
  const ok = total >= 0 && falta === 0 && exceso <= efectivo;
  return { pagado, falta, cambio: ok ? exceso : 0, ok };
}

/** Pago a meses: lo que cobra de más el procesador (Mercado Pago) se suma al total. comision en %. */
export function totalConPlazo(base, comision) {
  if (!comision) return base;
  return Math.ceil((base / (1 - comision / 100)) - 1e-9);
}
/** ¿Esta forma de pago permite meses? Se marca en Ajustes; si no se ha marcado, son las de Mercado Pago ("Tarjeta MP"). */
export function admiteMeses(m, metodos = []) {
  if (!m || m.da_cambio) return false;
  if (typeof m.meses === 'boolean') return m.meses;
  const mp = (x) => /\bmp\b|mercado\s*pago/i.test(x.nombre || '');
  return metodos.some(mp) ? mp(m) : /tarjeta/i.test(m.nombre || '');
}
export const recargoPlazo = (base, comision) => totalConPlazo(base, comision) - base;

/** Billetes sugeridos para "recibí con…" */
export function sugerenciasEfectivo(total) {
  const out = new Set([total]);
  for (const b of [20, 50, 100, 200, 500, 1000]) {
    const c = Math.ceil(total / (b * 100)) * b * 100;
    if (c > total) out.add(c);
  }
  return [...out].sort((a, b) => a - b).slice(0, 4);
}

/**
 * Resumen de ventas (reglas del manual de Loyverse):
 * ventas netas = ventas brutas − descuentos − reembolsos; utilidad = netas − costo.
 */
export function resumirVentas(ventas) {
  const r = { brutas: 0, regalos: 0, descuentos: 0, reembolsos: 0, netas: 0, costo: 0, utilidad: 0, impuestos: 0, cobrado: 0, numVentas: 0, ticketPromedio: 0, porMetodo: {}, porArticulo: [] };
  const art = new Map();
  for (const v of ventas) {
    if (v.estado === 'cancelada') continue;
    r.brutas += v.subtotal;
    if (v.estado === 'reembolsada') {
      r.reembolsos += v.subtotal;
      continue;
    }
    r.numVentas++;
    r.descuentos += v.descuento || 0;
    r.regalos += v.regalos || 0;
    r.cobrado += v.total - (v.saldo || 0);
    r.impuestos += (v.impuestos || []).reduce((a, i) => a + i.monto, 0);
    r.costo += (v.lineas || []).reduce((a, l) => a + Math.round((l.cantidad || 0) * (l.costo || 0)), 0);
    for (const p of v.pagos || []) {
      const k = p.nombre || p.metodo;
      r.porMetodo[k] = (r.porMetodo[k] || 0) + p.monto;
    }
    for (const l of v.lineas || []) {
      const k = l.productoId || l.nombre;
      const a = art.get(k) || { nombre: l.nombre, cantidad: 0, neto: 0 };
      a.cantidad += l.cantidad;
      a.neto += l.neto;
      art.set(k, a);
    }
  }
  r.netas = r.brutas - r.descuentos - r.reembolsos;
  r.utilidad = r.netas - r.costo;
  r.ticketPromedio = r.numVentas ? Math.round(r.cobrado / r.numVentas) : 0;
  r.porArticulo = [...art.values()].sort((a, b) => b.neto - a.neto);
  return r;
}

/** Rango [desde, hasta) en hora local para un periodo con nombre. */
export function rangoPeriodo(periodo, ahora = new Date(), desde, hasta) {
  const d0 = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  const dia = 86400000;
  const suma = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  switch (periodo) {
    case 'hoy': return [d0, suma(d0, 1)];
    case 'ayer': return [suma(d0, -1), d0];
    case 'semana': { const lun = suma(d0, -((d0.getDay() + 6) % 7)); return [lun, suma(lun, 7)]; }
    case 'mes': return [new Date(ahora.getFullYear(), ahora.getMonth(), 1), new Date(ahora.getFullYear(), ahora.getMonth() + 1, 1)];
    case 'personalizado': {
      const a = desde ? new Date(desde + 'T00:00:00') : d0;
      const b = hasta ? suma(new Date(hasta + 'T00:00:00'), 1) : suma(a, 1);
      return [a, b];
    }
    default: return [new Date(0), new Date(8.64e15 - dia)];
  }
}

/** Corte de caja de un turno. `efectivo` = Set con las formas de pago en efectivo. El monto de cada pago ya trae descontado el cambio. */
export function calcularCorte({ turno, movs, ventas, efectivo, hasta }) {
  const dentro = (f) => f >= turno.fecha && f <= hasta, r = { porForma: {}, efectivo: 0, devoluciones: 0, entradas: 0, salidas: 0, recibos: 0 };
  for (const v of ventas) {
    if (turno.sucursal && v.sucursal !== turno.sucursal) continue;
    if (v.estado === 'cancelada' && (v.fechaAnulacion || '') <= hasta) continue; // error de captura: como si no existiera
    let cobro = false;
    for (const p of v.pagos || []) if (dentro(p.fecha || v.fecha)) { cobro = true; r.porForma[p.nombre] = (r.porForma[p.nombre] || 0) + p.monto; if (efectivo.has(p.metodo)) r.efectivo += p.monto; }
    if (cobro) r.recibos++;
    if (v.estado === 'reembolsada' && dentro(v.fechaAnulacion || '')) for (const p of v.pagos) if (efectivo.has(p.metodo)) r.devoluciones += p.monto;
  }
  for (const m of movs) if (m.sucursal === turno.sucursal && dentro(m.fecha)) r[m.clase === 'entrada' ? 'entradas' : 'salidas'] += m.monto;
  r.esperado = turno.fondo + r.efectivo + r.entradas - r.salidas - r.devoluciones;
  return r;
}
