import test from 'node:test';
import assert from 'node:assert/strict';
import { comisionDe, conRegla, reglaEn, resumirComisiones } from '../js/comisiones.js';
import { calcularCorte } from '../js/calc.js';

const montos = { tipo: 'montos', por: 'venta', tramos: [{ desde: 150000, paga: 5000 }, { desde: 400000, paga: 10000 }] };
test('comisión por niveles: paga el más alto que alcanza', () => {
  assert.deepEqual([149999, 150000, 399999, 400000, 900000].map((m) => comisionDe(montos, m)), [0, 5000, 5000, 10000, 10000]);
  assert.equal(comisionDe({ tipo: 'porcentaje', valor: 2.5 }, 150000), 3750); assert.equal(comisionDe(null, 100), 0);
});
test('cambiar la comisión aplica desde hoy y no mueve lo ganado', () => {
  const ahora = new Date(2026, 11, 20, 15), h = conRegla(conRegla([], montos), { tipo: 'porcentaje', valor: 5, por: 'venta' }, ahora);
  assert.equal(reglaEn(h, new Date(2026, 11, 19, 23).toISOString()).tipo, 'montos'); assert.equal(reglaEn(h, new Date(2026, 11, 20, 9).toISOString()).tipo, 'porcentaje');
  assert.equal(conRegla(h, null, ahora).length, 2); assert.equal(conRegla(h, { tipo: 'porcentaje', valor: 5, por: 'venta' }), h);
});
const f = (d, hh = 12) => new Date(2026, 11, d, hh).toISOString(), venta = (x) => ({ estado: 'completada', empleadoId: 'a', recargo: 0, pagos: [], fecha: f(10), ...x });
test('comisión: anticipo cuenta al liquidar, sin recargo de meses, sin canceladas; por día junta las ventas', () => {
  const vs = [venta({ folio: 1, total: 160000, recargo: 20000 }), venta({ folio: 2, total: 400000, fecha: f(1), pagos: [{ monto: 1 }, { monto: 2, fecha: f(10) }] }), venta({ folio: 3, total: 500000, estado: 'pendiente' }), venta({ folio: 4, total: 500000, estado: 'cancelada' }), venta({ folio: 5, total: 160000, fecha: f(9) }), venta({ folio: 6, total: 500000, empleadoId: 'b' })];
  const r = (por) => resumirComisiones(vs, { a: conRegla([], { ...montos, por }) }, [{ id: 'a', nombre: 'Ana' }, { id: 'b', nombre: 'Bet' }], new Date(2026, 11, 10), new Date(2026, 11, 11));
  assert.deepEqual(r('venta').map((x) => [x.ventas, x.vendido, x.comision]), [[2, 540000, 10000]]); assert.deepEqual(r('dia').map((x) => [x.comision, x.detalle.length]), [[10000, 1]]);
});
test('corte de caja', () => {
  const ef = (monto, fecha) => ({ metodo: 'ef', nombre: 'Efectivo', monto, ...(fecha ? { fecha } : {}) }), tj = (monto) => ({ metodo: 'tj', nombre: 'Tarjeta', monto });
  const ventas = [venta({ sucursal: 'A', pagos: [ef(1000), tj(500)] }), venta({ sucursal: 'B', pagos: [ef(9999)] }), venta({ sucursal: 'A', fecha: f(8), pagos: [ef(700), ef(300, f(10))] }),
    venta({ sucursal: 'A', estado: 'cancelada', fechaAnulacion: f(10, 13), pagos: [ef(5000)] }), venta({ sucursal: 'A', fecha: f(8), estado: 'reembolsada', fechaAnulacion: f(10, 13), pagos: [ef(200)] })];
  const movs = [{ sucursal: 'A', clase: 'salida', monto: 150, fecha: f(10) }, { sucursal: 'A', clase: 'entrada', monto: 50, fecha: f(10) }, { sucursal: 'B', clase: 'salida', monto: 7, fecha: f(10) }];
  const c = calcularCorte({ turno: { sucursal: 'A', fecha: f(10, 8), fondo: 10000 }, ventas, movs, efectivo: new Set(['ef']), hasta: f(10, 20) });
  assert.deepEqual([c.efectivo, c.devoluciones, c.entradas, c.salidas, c.recibos, c.esperado, c.porForma], [1300, 200, 50, 150, 2, 11000, { Efectivo: 1300, Tarjeta: 500 }]);
});
