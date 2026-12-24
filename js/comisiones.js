// Comisión de cada persona. Cuenta la venta ya liquidada (un anticipo cuenta el día que se termina de pagar),
// sin lo que cobra la terminal por pagos a meses. Canceladas y reembolsadas no pagan comisión.
// Se guarda en el ajuste 'comisiones': { idPersona: [{ desde: ISO, regla }] }. Un cambio aplica desde ese día: lo ya ganado no se mueve.
// regla = null | { tipo: 'porcentaje', valor, por } | { tipo: 'montos', tramos: [{ desde, paga }], por }   por = 'venta' | 'dia'
export function comisionDe(regla, monto) {
  if (!regla || monto <= 0) return 0;
  if (regla.tipo === 'porcentaje') return Math.round((monto * regla.valor) / 100);
  return regla.tramos.reduce((a, t) => (monto >= t.desde && t.desde >= a.desde ? t : a), { desde: 0, paga: 0 }).paga;
}
export const reglaEn = (historia, fecha) => (historia || []).reduce((a, x) => (x.desde <= fecha ? x : a), null)?.regla || null;
export const reglaActual = (historia) => (historia || []).at(-1)?.regla || null;
/** Agrega la regla nueva a partir de hoy. La primera vez aplica a todo lo anterior. */
export function conRegla(historia, regla, ahora = new Date()) {
  const h = historia || [];
  if (JSON.stringify(reglaActual(h)) === JSON.stringify(regla)) return h;
  if (!h.length) return [{ desde: '', regla }];
  const hoy = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()).toISOString();
  return [...h.filter((x) => x.desde < hoy), { desde: h.length === 1 && h[0].desde === '' && !h[0].regla ? '' : hoy, regla }].sort((a, b) => a.desde.localeCompare(b.desde));
}
export const liquidada = (v) => (v.pagos || []).reduce((a, p) => ((p.fecha || '') > a ? p.fecha : a), v.fecha);
const dia = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

/** Comisiones ganadas entre a y b (Date). Devuelve [{ id, nombre, ventas, vendido, comision, detalle }] */
export function resumirComisiones(ventas, conf, personal, a, b) {
  return personal.filter((e) => (conf?.[e.id] || []).length).map((e) => {
    const suyas = ventas.filter((v) => v.empleadoId === e.id && v.estado === 'completada').map((v) => ({ folio: v.folio, fecha: liquidada(v), monto: v.total - (v.recargo || 0) }))
      .filter((v) => { const f = new Date(v.fecha); return f >= a && f < b; }).sort((x, y) => y.fecha.localeCompare(x.fecha));
    const detalle = [], dias = new Map();
    for (const v of suyas) {
      const r = reglaEn(conf[e.id], v.fecha);
      if (r?.por === 'dia') { const k = dia(v.fecha), g = dias.get(k) || { regla: r, fecha: v.fecha, monto: 0, n: 0 }; g.monto += v.monto; g.n++; dias.set(k, g); } else detalle.push({ ...v, comision: comisionDe(r, v.monto) });
    }
    for (const g of dias.values()) detalle.push({ dia: true, fecha: g.fecha, n: g.n, monto: g.monto, comision: comisionDe(g.regla, g.monto) });
    detalle.sort((x, y) => y.fecha.localeCompare(x.fecha));
    return { id: e.id, nombre: e.nombre, ventas: suyas.length, vendido: suyas.reduce((s, v) => s + v.monto, 0), comision: detalle.reduce((s, d) => s + d.comision, 0), detalle };
  });
}
