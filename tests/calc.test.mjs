import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularTotales, importeLinea, evaluarPagos, resumirVentas, rangoPeriodo, sugerenciasEfectivo, montoDescuento } from '../js/calc.js';

const iva16inc = [{ id: 'iva', nombre: 'IVA', tasa: 16, modo: 'incluido', activo: true }];
const iva16add = [{ id: 'iva', nombre: 'IVA', tasa: 16, modo: 'agregado', activo: true }];

test('impuesto incluido no cambia el total', () => {
  const t = calcularTotales({ lineas: [{ cantidad: 2, precio: 5800, gravable: true }], impuestos: iva16inc });
  assert.equal(t.total, 11600);
  assert.equal(t.impuestos[0].monto, 1600);
});
test('impuesto agregado se suma', () => {
  const t = calcularTotales({ lineas: [{ cantidad: 1, precio: 10000, gravable: true }], impuestos: iva16add });
  assert.equal(t.total, 11600);
});
test('producto sin impuesto no lo paga', () => {
  const t = calcularTotales({ lineas: [{ cantidad: 1, precio: 10000, gravable: false }], impuestos: iva16add });
  assert.equal(t.total, 10000);
});
test('descuento porcentual y reparto sin perder centavos', () => {
  const lineas = [{ cantidad: 1, precio: 3333, gravable: true }, { cantidad: 1, precio: 3333, gravable: true }, { cantidad: 1, precio: 3334, gravable: true }];
  const t = calcularTotales({ lineas, descuento: { tipo: 'porcentaje', valor: 10 }, impuestos: iva16inc });
  assert.equal(t.descuento, 1000);
  assert.equal(t.lineas.reduce((a, l) => a + l.descuento, 0), 1000);
  assert.equal(t.total, 9000);
});
test('descuento en monto no pasa del subtotal', () => {
  assert.equal(montoDescuento({ tipo: 'monto', valor: 99999 }, 5000), 5000);
});
test('venta por peso: 2.8 kg a $180', () => {
  assert.equal(calcularTotales({ lineas: [{ cantidad: 2.8, precio: 18000 }] }).total, 50400);
});
test('pagos: efectivo da cambio, tarjeta no', () => {
  const m = [{ id: 'efectivo', da_cambio: true }, { id: 'tarjeta' }];
  assert.deepEqual(evaluarPagos(10000, [{ metodo: 'efectivo', monto: 20000 }], m), { pagado: 20000, falta: 0, cambio: 10000, ok: true });
  assert.equal(evaluarPagos(10000, [{ metodo: 'tarjeta', monto: 12000 }], m).ok, false);
  assert.equal(evaluarPagos(10000, [{ metodo: 'efectivo', monto: 4000 }], m).falta, 6000);
  assert.equal(evaluarPagos(10000, [{ metodo: 'tarjeta', monto: 8000 }, { metodo: 'efectivo', monto: 5000 }], m).cambio, 3000);
});
test('sugerencias de efectivo', () => {
  assert.deepEqual(sugerenciasEfectivo(8700), [8700, 10000, 20000, 50000]);
});
test('resumen sigue reglas del manual: netas = brutas − descuentos − reembolsos', () => {
  const v = (estado, subtotal, descuento, total) => ({ estado, subtotal, descuento, total, impuestos: [], pagos: [{ nombre: 'Efectivo', monto: total }], lineas: [{ productoId: 'a', nombre: 'A', cantidad: 1, costo: 1000, neto: subtotal - descuento }] });
  const r = resumirVentas([v('completada', 10000, 1000, 9000), v('reembolsada', 5000, 0, 5000), v('cancelada', 7000, 0, 7000)]);
  assert.equal(r.brutas, 15000);
  assert.equal(r.descuentos, 1000);
  assert.equal(r.reembolsos, 5000);
  assert.equal(r.netas, 9000);
  assert.equal(r.utilidad, 8000);
  assert.equal(r.numVentas, 1);
  assert.equal(r.porMetodo.Efectivo, 9000);
});
test('rangos de periodo', () => {
  const ahora = new Date(2026, 11, 18, 15, 0); // viernes 18 dic 2026
  assert.equal(rangoPeriodo('hoy', ahora)[0].getDate(), 18);
  assert.equal(rangoPeriodo('semana', ahora)[0].getDate(), 14); // lunes
  assert.equal(rangoPeriodo('mes', ahora)[1].getMonth(), 0);
  assert.equal(rangoPeriodo('ayer', ahora)[0].getDate(), 17);
});

test('artículo de regalo: se ve su precio, se descuenta completo y el resto se cobra', () => {
  const t = calcularTotales({ lineas: [{ cantidad: 1, precio: 80000, regalo: true }, { cantidad: 1, precio: 58000 }] });
  assert.deepEqual([t.subtotal, t.regalos, t.descuento, t.total], [138000, 80000, 80000, 58000]);
  assert.deepEqual(t.lineas.map((l) => l.neto), [0, 58000]);
  // El descuento del ticket solo aplica a lo que sí se cobra, también si el regalo va al final
  const d = calcularTotales({ lineas: [{ cantidad: 1, precio: 58000 }, { cantidad: 1, precio: 80000, regalo: true }], descuento: { tipo: 'porcentaje', valor: 10 } });
  assert.deepEqual([d.descuento, d.regalos, d.total], [85800, 80000, 52200]);
  assert.deepEqual(d.lineas.map((l) => l.neto), [52200, 0]);
});

test('descuento propio del artículo: baja solo ese renglón, el del ticket va sobre lo que queda y los regalos mandan', () => {
  const L = [{ cantidad: 2, precio: 90000, promo: 15, nombre: 'Marca Demo' }, { cantidad: 1, precio: 55000, nombre: 'Monofocal' }];
  const t = calcularTotales({ lineas: L });
  assert.deepEqual([t.subtotal, t.promos, t.descuento, t.total, t.lineas[0].neto, t.lineas[1].neto], [235000, 27000, 27000, 208000, 153000, 55000]);
  const d = calcularTotales({ lineas: L, descuento: { tipo: 'porcentaje', valor: 10 } });
  assert.deepEqual([d.descuento, d.total, d.lineas.reduce((a, l) => a + l.neto, 0)], [47800, 187200, 187200]);
  assert.deepEqual([importeLinea(L[0]), importeLinea(L[1]), importeLinea({ ...L[0], regalo: true })], [153000, 55000, 180000]);
  const r = calcularTotales({ lineas: [{ ...L[0], regalo: true }, L[1]] }); assert.deepEqual([r.promos, r.regalos, r.total], [0, 180000, 55000]);
  const solo = calcularTotales({ lineas: [{ cantidad: 1, precio: 33333, promo: 15 }], descuento: { tipo: 'monto', valor: 99999999 } }); assert.deepEqual([solo.total, solo.lineas[0].neto], [0, 0]);
});

test('sw.js trae la huella de cada archivo (si falla: node tools/huellas.mjs)', async () => {
  const { calcular, guardadas } = await import('../tools/huellas.mjs'); assert.deepEqual(guardadas(), calcular());
});
