// Turnos y corte de caja, uno por sucursal. En la tabla 'turnos' hay dos cosas: el turno, y las entradas y salidas de efectivo (tipo 'mov').
// El efectivo esperado siempre se calcula de los recibos, así que cuenta lo que cobró cualquier celular de esa sucursal.
import * as db from './db.js';
import { calcularCorte } from './calc.js';
import { uid, hoyISO, norm } from './util.js';

export const formasEfectivo = (cfg) => new Set((cfg.app.formas_pago_todas || cfg.app.metodos_pago).filter((m) => m.da_cambio).map((m) => m.id));

/** Opciones que se pueden elegir al anotar una entrada o salida. Las cambia el dueño en Configuración → Entradas y salidas. */
export const MOTIVOS = { entrada: ['Cambio', 'Dinero del dueño', 'Devolución de proveedor', 'Traspaso de otra sucursal'], salida: ['Cambio', 'Distribuidor', 'Tallado', 'Retiro del administrador', 'Retiro del dueño'] };
export const motivosCaja = async () => ({ ...MOTIVOS, ...(await db.ajuste('motivos_caja', null)) });
/** De una opción: ¿hay que decir a qué cliente corresponde? ¿solo la usan dueño y administrador? */
export const reglaMotivo = (m, clase, o) => m.reglas?.[clase]?.[o] ?? { cliente: clase === 'salida' && /cambio|distribuid|tallad|laboratorio/i.test(o), jefe: clase === 'salida' && /^retiro|dueñ|administrador/i.test(o) };
/** Lo que el vendedor ve de una entrada o salida que hizo un jefe: solo quién ("Administrador") y cuánto. El servidor hace lo mismo al mandarla. */
export const movParaVendedor = (m) => (m.jefe ? { ...m, motivo: m.jefe, cliente: '', empleado: '' } : m);
export const esMotivoNuevo = (lista, t, antes = '') => !lista.some((x) => x !== antes && norm(x) === norm(t));

export async function datosCaja(sucursal) {
  const t = await db.todos('turnos'), suyos = t.filter((x) => x.sucursal === sucursal);
  const turnos = suyos.filter((x) => x.tipo === 'turno' && !x.unidoA).sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { abierto: turnos.find((x) => !x.cerrado) || null, cerrados: turnos.filter((x) => x.cerrado).reverse(), movs: suyos.filter((x) => x.tipo === 'mov') };
}
export async function corteAhora(cfg, turno, hasta = hoyISO()) {
  const [ventas, movs] = await Promise.all([db.todos('ventas'), db.todos('turnos')]);
  return calcularCorte({ turno, ventas, movs: movs.filter((x) => x.tipo === 'mov'), efectivo: formasEfectivo(cfg), hasta });
}
export async function abrirTurno(sucursal, fondo, quien) {
  if ((await datosCaja(sucursal)).abierto) throw new Error('Esta caja ya tiene un turno abierto');
  const t = { id: uid(), tipo: 'turno', sucursal, fecha: hoyISO(), abrio: quien, fondo, cerrado: null };
  await db.guardar('turnos', t); return t;
}
export async function cambiarFondo(id, fondo) {
  const t = await db.obtener('turnos', id);
  if (!t || t.cerrado) throw new Error('Este turno ya se cerró');
  await db.guardar('turnos', { ...t, fondo });
}
export async function moverCaja(cfg, sucursal, clase, monto, motivo, quien, extra = {}) {
  const { abierto } = await datosCaja(sucursal);
  if (!abierto) throw new Error('Primero abre el turno');
  if (clase === 'salida' && monto > (await corteAhora(cfg, abierto)).esperado) throw new Error('No hay tanto efectivo en la caja');
  await db.guardar('turnos', { id: uid(), tipo: 'mov', clase, sucursal, monto, motivo, empleado: quien, ...extra, fecha: hoyISO() });
}
export async function cerrarTurno(cfg, id, contado, nota, quien) {
  const t = await db.obtener('turnos', id);
  if (!t || t.cerrado) throw new Error('Este turno ya se cerró');
  const cerrado = hoyISO(), corte = await corteAhora(cfg, t, cerrado), listo = { ...t, cerrado, cerro: quien, contado, nota, corte, diferencia: contado - corte.esperado };
  await db.transaccion(['turnos'], async (tx) => {
    await tx.guardar('turnos', listo);
    // Dos celulares abrieron la misma caja sin internet: es un solo turno
    for (const x of await tx.todos('turnos')) if (x.tipo === 'turno' && !x.cerrado && x.id !== id && x.sucursal === t.sucursal) await tx.guardar('turnos', { ...x, cerrado, unidoA: id });
  });
  return listo;
}
