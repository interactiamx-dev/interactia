// Ventas: cuánto dinero entró por cada forma de pago. Dueño y administrador ven además la comisión de la terminal y lo que se recibe.
import * as db from '../db.js';
import { resumirIngresos, rangoPeriodo } from '../calc.js';
import { esJefe, limiteSucursal } from '../acceso.js';
import { filasMovs, lineasCorte, verPagos } from './caja.js';
import { corteAhora, datosCaja } from '../turnos.js';
import { h, money, fmtFecha, navMostrador } from '../util.js';

const PERIODOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['personalizado', 'Fechas…']];
const estado = { periodo: 'hoy', desde: '', hasta: '', suc: null };
// Al entrar siempre abre en Hoy (es para el corte); si solo se refrescan los datos, se queda en lo que estaba
addEventListener('hashchange', () => { estado.periodo = 'hoy'; });
const linea = (t, v, cls = '') => h('div', { class: 'tot ' + cls }, h('span', {}, t), h('strong', {}, v));

export default {
  id: 'ingresos',
  async render(root, ctx) {
    const { cfg } = ctx, jefe = esJefe(cfg, ctx.usuario), mia = limiteSucursal(cfg, ctx.usuario), sucs = mia ? [mia] : (cfg.app.sucursales || []).map((s) => s.nombre), cont = h('div', { class: 'vista-caja' }), filtros = h('div', { class: 'fila-form' });
    if (mia) estado.suc = mia; else if (estado.suc && !sucs.includes(estado.suc)) estado.suc = null;
    const fecha = (k) => h('input', { type: 'date', 'aria-label': k === 'desde' ? 'Desde' : 'Hasta', value: estado[k], onchange: (e) => { estado[k] = e.target.value; pintar(); } });

    async function pintar() {
      const [a, b] = rangoPeriodo(estado.periodo, new Date(), estado.desde, estado.hasta);
      const r = resumirIngresos((await db.todos('ventas')).filter((v) => !estado.suc || v.sucursal === estado.suc), cfg.app.formas_pago_todas, a, b), d = r.devoluciones;
      // Hoy, con el turno abierto: el corte es el del turno, con lo que debe haber en la caja
      const turno = estado.periodo === 'hoy' && (estado.suc || sucs.length < 2) ? (await datosCaja(estado.suc || '')).abierto : null, corte = turno && await corteAhora(cfg, turno), desde = turno ? new Date(turno.fecha) : a;
      const movs = (await db.todos('turnos')).filter((m) => m.tipo === 'mov' && (!estado.suc || m.sucursal === estado.suc) && new Date(m.fecha) >= desde && new Date(m.fecha) < b).sort((x, y) => y.fecha.localeCompare(x.fecha));
      const suma = (c) => movs.filter((m) => m.clase === c).reduce((s, m) => s + m.monto, 0);
      filtros.replaceChildren(h('select', { 'aria-label': 'Periodo', onchange: (e) => { estado.periodo = e.target.value; pintar(); } }, PERIODOS.map(([v, t]) => h('option', { value: v, selected: estado.periodo === v }, t))),
        ...(estado.periodo === 'personalizado' ? [fecha('desde'), fecha('hasta')] : []));
      const tar = (t, v, cls = '') => h('div', { class: 'tarjeta ' + cls }, h('div', { class: 'sub' }, t), h('strong', {}, v));
      cont.replaceChildren(
        sucs.length > 1 ? h('div', { class: 'chips' }, [null, ...sucs].map((s) => h('button', { type: 'button', class: 'chip' + (estado.suc === s ? ' activo' : ''), onclick: () => { estado.suc = s; pintar(); } }, s || 'Todas'))) : null,
        h('div', { class: 'tarjetas' }, !jefe ? [tar('Total cobrado', money(r.total.cobrado), 'destacada'), tar('Pagos', r.formas.reduce((s, g) => s + g.n, 0))] : [tar('Recibes', money(r.total.recibes), 'destacada'), tar('Cobrado a clientes', money(r.total.cobrado)), tar('Cobró la terminal', money(r.total.comision))]),
        h('div', { class: 'lista' }, r.formas.map((g) => h('button', { class: 'fila-lista ingreso', type: 'button', onclick: () => ver(g) }, h('div', { class: 'crece' },
          h('div', { class: 'tot' }, h('strong', {}, g.nombre), h('span', { class: 'sub' }, `${g.n} pago${g.n === 1 ? '' : 's'}`)),
          !jefe ? linea('Cobrado', money(g.cobrado), g.n ? 'texto-ok' : '') : g.comision ? [linea('Se cobró', money(g.cobrado)), linea('Comisión', '−' + money(g.comision)), linea('Recibes', money(g.recibes), 'texto-ok')] : linea('Recibes', money(g.recibes), g.n ? 'texto-ok' : ''))))),
        h('section', { class: 'caja corte' }, h('h3', {}, 'Corte de caja'), turno ? [h('p', { class: 'sub' }, `Turno abierto desde ${fmtFecha(turno.fecha)}`), ...lineasCorte(turno, corte)] : [linea('+ Cobrado en efectivo', money(r.efectivo)), linea('+ Entradas', money(suma('entrada'))), linea('− Salidas', money(suma('salida')), suma('salida') ? 'texto-aviso' : '')],
          movs.length ? h('div', { class: 'lista' }, filasMovs(movs, jefe)) : null),
        d.n ? h('section', { class: 'caja' }, linea(`Devoluciones (${d.n})`, '−' + money(d.cobrado)), h('p', { class: 'sub' }, 'Ya están restadas de los totales de arriba.')) : null,
        h('p', { class: 'sub' }, 'Cada pago cuenta el día que se cobró, también anticipos y saldos.' + (jefe ? ' El porcentaje de la terminal se cambia en Configuración → Formas de pago.' : '')));
    }
    const ver = (g) => verPagos(g, { comision: jefe, conSucursal: sucs.length > 1 });

    root.replaceChildren(h('div', { class: 'vista' }, h('div', { class: 'vista-cab' }, h('h1', {}, 'Ventas'), navMostrador()), filtros, cont));
    await pintar();
  },
};
