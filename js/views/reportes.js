// Recibos: todas las ventas, por fecha o buscando al cliente. El resumen del periodo y las comisiones son solo de dueño y administrador.
import * as db from '../db.js';
import { resumirVentas, rangoPeriodo } from '../calc.js';
import { resumirComisiones } from '../comisiones.js';
import { cargarPersonal, esJefe, puedeVerRegistro } from '../acceso.js';
import { abrirVenta, filaRecibo } from '../venta_completa.js';
import { h, money, num, norm, abrirModal, fmtFecha, navMostrador } from '../util.js';

const PERIODOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['personalizado', 'Fechas…']];
const MAXIMO = 300;
let estado = { periodo: 'hoy', desde: '', hasta: '' };

export default {
  id: 'reportes',
  async render(root, ctx) {
    const { cfg } = ctx, jefe = esJefe(cfg, ctx.usuario);
    const cont = h('div', {}), filtros = h('div', { class: 'fila-form' });
    const buscar = h('input', { type: 'search', placeholder: 'Buscar por cliente o número de recibo', 'aria-label': 'Buscar recibo', oninput: () => pintarLista() });
    let todas = [];
    const rango = () => rangoPeriodo(estado.periodo, new Date(), estado.desde, estado.hasta);
    const delPeriodo = () => { const [a, b] = rango(); return todas.filter((v) => { const f = new Date(v.fecha); return f >= a && f < b; }); };

    async function pintar() {
      todas = (await db.todos('ventas')).filter((v) => puedeVerRegistro(cfg, ctx.usuario, v)).sort((x, y) => y.fecha.localeCompare(x.fecha)); // el vendedor, solo su sucursal
      const fecha = (k) => h('input', { type: 'date', 'aria-label': k === 'desde' ? 'Desde' : 'Hasta', value: estado[k], onchange: (e) => { estado[k] = e.target.value; pintar(); } });
      filtros.replaceChildren(
        h('select', { 'aria-label': 'Periodo', onchange: (e) => { estado.periodo = e.target.value; buscar.value = ''; pintar(); } }, PERIODOS.map(([v, t]) => h('option', { value: v, selected: estado.periodo === v }, t))),
        ...(estado.periodo === 'personalizado' ? [fecha('desde'), fecha('hasta')] : []),
        jefe ? h('button', { class: 'btn', type: 'button', onclick: resumen }, '📊 Resumen y comisiones') : '');
      pintarLista();
    }

    // Al buscar se revisan todas las fechas, no solo el periodo elegido
    function pintarLista() {
      const q = norm(buscar.value.trim().replace(/^#/, ''));
      const lista = q ? todas.filter((v) => norm(`${v.clienteNombre || ''} ${v.cuentaNombre || ''} ${v.folio}`).includes(q)) : delPeriodo();
      cont.replaceChildren(
        h('p', { class: 'sub' }, `${lista.length} recibo${lista.length === 1 ? '' : 's'}${q ? ' en todas las fechas' : ''}`),
        lista.length ? h('div', { class: 'lista' }, lista.slice(0, MAXIMO).map((v) => filaRecibo(cfg, v, () => abrirVenta(cfg, v.id, pintar)))) : h('p', { class: 'vacio' }, q ? 'No hay recibos con ese nombre o número.' : 'No hay recibos en este periodo.'),
        lista.length > MAXIMO ? h('p', { class: 'sub' }, `Se muestran los ${MAXIMO} más recientes: busca por nombre o elige menos días.`) : '');
    }

    async function resumen() {
      const [a, b] = rango(), r = resumirVentas(delPeriodo(), cfg.app.formas_pago_todas);
      const comis = resumirComisiones(todas, await db.ajuste('comisiones', {}), await cargarPersonal(), a, b);
      const tar = (t, v, cls = '') => h('div', { class: 'tarjeta ' + cls }, h('div', { class: 'sub' }, t), h('strong', {}, v));
      const maxArt = Math.max(1, ...r.porArticulo.slice(0, 8).map((x) => x.neto));
      abrirModal({ titulo: `Resumen · ${PERIODOS.find(([p]) => p === estado.periodo)[1].replace('…', '')}`, cuerpo: h('div', { class: 'resumen-ventas' },
        h('div', { class: 'tarjetas' },
          tar('Ventas netas', money(r.netas), 'destacada'),
          tar('Ventas brutas', money(r.brutas)), tar('Descuentos', money(r.descuentos)), r.regalos ? tar('De ellos, regalos', money(r.regalos)) : null, tar('Reembolsos', money(r.reembolsos)),
          r.comisiones ? tar('Terminal (a tu cargo)', money(r.comisiones)) : null, tar('Utilidad', money(r.utilidad)), tar('Ventas', r.numVentas), tar('Ticket promedio', money(r.ticketPromedio)), tar('Impuestos incluidos/cobrados', money(r.impuestos))),
        comis.length ? h('section', { class: 'caja' }, h('h3', {}, '💰 Comisiones'), h('div', { class: 'lista' }, comis.map((c) => h('button', { class: 'fila-lista', type: 'button', onclick: () => verComision(c) },
          h('div', { class: 'crece' }, h('strong', {}, c.nombre), h('div', { class: 'sub' }, `${c.ventas} venta${c.ventas === 1 ? '' : 's'} · vendió ${money(c.vendido)}`)), h('strong', {}, money(c.comision)))))) : null,
        h('section', { class: 'caja' }, h('h3', {}, 'Lo más vendido'),
          r.porArticulo.length ? r.porArticulo.slice(0, 8).map((x) => h('div', { class: 'barra-fila' },
            h('div', { class: 'tot' }, h('span', {}, `${x.nombre} · ${num(x.cantidad)}`), h('strong', {}, money(x.neto))),
            h('div', { class: 'barra' }, h('i', { style: { width: Math.max(3, (x.neto / maxArt) * 100) + '%' } })))) : h('p', { class: 'vacio' }, 'Sin ventas en este periodo.'))),
      acciones: [{ texto: 'Cerrar', clase: 'primario' }] });
    }

    const verComision = (c) => abrirModal({ titulo: `Comisión de ${c.nombre}`, cuerpo: h('div', {},
      h('div', { class: 'lista' }, c.detalle.length ? c.detalle.map((d) => h('div', { class: 'fila-lista estatica' }, h('div', { class: 'crece' }, h('strong', {}, d.dia ? `${d.n} venta${d.n === 1 ? '' : 's'} del día` : `Recibo #${d.folio}`), h('div', { class: 'sub' }, `${fmtFecha(d.fecha)} · ${money(d.monto)}`)), h('strong', {}, money(d.comision)))) : h('p', { class: 'vacio' }, 'Sin ventas pagadas en este periodo.')),
      h('div', { class: 'tot grande' }, h('span', {}, 'Total a pagar'), h('strong', {}, money(c.comision)))), acciones: [{ texto: 'Cerrar', clase: 'primario' }] });

    root.replaceChildren(h('div', { class: 'vista' }, h('div', { class: 'vista-cab' }, h('h1', {}, 'Recibos'), navMostrador()), buscar, filtros, cont));
    await pintar();
  },
};
