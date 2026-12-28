import * as db from '../db.js';
import { resumirVentas, rangoPeriodo } from '../calc.js';
import { anularVenta, cobrarSaldo } from '../servicios.js';
import { abrirCobro } from '../cobro.js';
import { resumirComisiones } from '../comisiones.js';
import { cargarPersonal, esJefe, puedeVerRegistro } from '../acceso.js';
import { ticketNodo, imprimirNodo } from '../ticket.js';
import { h, money, num, abrirModal, confirmar, toast, fmtFecha, navMostrador } from '../util.js';

const PERIODOS = [['hoy', 'Hoy'], ['ayer', 'Ayer'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['personalizado', 'Fechas…']];
let estado = { periodo: 'hoy', desde: '', hasta: '' };

export default {
  id: 'reportes',
  async render(root, ctx) {
    const { cfg } = ctx;
    const cont = h('div', {});
    const filtros = h('div', { class: 'fila-form' });

    async function pintar() {
      const [a, b] = rangoPeriodo(estado.periodo, new Date(), estado.desde, estado.hasta);
      const jefe = esJefe(cfg, ctx.usuario);
      const todas = (await db.todos('ventas')).filter((v) => puedeVerRegistro(cfg, ctx.usuario, v)); // el vendedor, solo su sucursal
      const ventas = todas.filter((v) => { const f = new Date(v.fecha); return f >= a && f < b; }).sort((x, y) => y.fecha.localeCompare(x.fecha));
      const r = resumirVentas(ventas, cfg.app.formas_pago_todas);
      const comis = jefe ? resumirComisiones(todas, await db.ajuste('comisiones', {}), await cargarPersonal(), a, b) : [];

      filtros.replaceChildren(
        h('select', { 'aria-label': 'Periodo', onchange: (e) => { estado.periodo = e.target.value; pintar(); } }, PERIODOS.map(([v, t]) => h('option', { value: v, selected: estado.periodo === v }, t))),
        ...(estado.periodo === 'personalizado' ? [
          h('input', { type: 'date', value: estado.desde, onchange: (e) => { estado.desde = e.target.value; pintar(); } }),
          h('input', { type: 'date', value: estado.hasta, onchange: (e) => { estado.hasta = e.target.value; pintar(); } })] : []));

      const tar = (t, v, cls = '') => h('div', { class: 'tarjeta ' + cls }, h('div', { class: 'sub' }, t), h('strong', {}, v));
      const maxArt = Math.max(1, ...r.porArticulo.slice(0, 8).map((x) => x.neto));
      cont.replaceChildren(
        h('div', { class: 'tarjetas' },
          tar('Ventas netas', money(r.netas), 'destacada'),
          tar('Ventas brutas', money(r.brutas)), tar('Descuentos', money(r.descuentos)), r.regalos ? tar('De ellos, regalos', money(r.regalos)) : null, tar('Reembolsos', money(r.reembolsos)),
          jefe && r.comisiones ? tar('Cobró la terminal', money(r.comisiones)) : null, jefe ? tar('Utilidad', money(r.utilidad)) : null, tar('Ventas', r.numVentas), tar('Ticket promedio', money(r.ticketPromedio)), tar('Impuestos incluidos/cobrados', money(r.impuestos))),
        h('div', { class: 'dos-col' },
          jefe ? h('section', { class: 'caja' }, h('h3', {}, 'Por forma de pago'), h('p', { class: 'sub' }, 'Cuánto entró en efectivo, tarjeta y transferencia, y cuánto recibes.'), h('button', { class: 'btn', type: 'button', onclick: () => { location.hash = 'ingresos'; } }, 'Ver en Ventas')) : h('section', { class: 'caja' }, h('h3', {}, 'Por método de pago'),
            Object.keys(r.porMetodo).length ? Object.entries(r.porMetodo).map(([k, v]) => h('div', { class: 'tot' }, h('span', {}, k), h('strong', {}, money(v)))) : h('p', { class: 'vacio' }, 'Sin ventas en este periodo.')),
          h('section', { class: 'caja' }, h('h3', {}, 'Lo más vendido'),
            r.porArticulo.length ? r.porArticulo.slice(0, 8).map((x) => h('div', { class: 'barra-fila' },
              h('div', { class: 'tot' }, h('span', {}, `${x.nombre} · ${num(x.cantidad)}`), h('strong', {}, money(x.neto))),
              h('div', { class: 'barra' }, h('i', { style: { width: Math.max(3, (x.neto / maxArt) * 100) + '%' } })))) : h('p', { class: 'vacio' }, 'Sin ventas en este periodo.'))),
        comis.length ? h('section', { class: 'caja' }, h('h3', {}, '💰 Comisiones'), h('div', { class: 'lista' }, comis.map((c) => h('button', { class: 'fila-lista', type: 'button', onclick: () => verComision(c) },
          h('div', { class: 'crece' }, h('strong', {}, c.nombre), h('div', { class: 'sub' }, `${c.ventas} venta${c.ventas === 1 ? '' : 's'} · vendió ${money(c.vendido)}`)), h('strong', {}, money(c.comision)))))) : '',
        h('section', { class: 'caja' }, h('h3', {}, 'Recibos'),
          ventas.length ? h('div', { class: 'lista' }, ventas.map((v) => h('button', { class: 'fila-lista' + (v.estado !== 'completada' ? ' inactivo' : ''), type: 'button', onclick: () => detalle(v) },
            h('div', { class: 'crece' }, h('strong', {}, `Recibo #${v.folio}`), h('div', { class: 'sub' }, [v.sobrepago && '⚠️ Cobrado dos veces', fmtFecha(v.fecha), v.clienteNombre, jefe && v.sucursal, jefe && v.empleado, v.cuentaNombre, v.estado !== 'completada' && v.estado.toUpperCase(), v.estado === 'pendiente' && 'saldo ' + money(v.saldo)].filter(Boolean).join(' · '))),
            h('strong', {}, money(v.total))))) : h('p', { class: 'vacio' }, 'No hay recibos en este periodo.')));
    }

    const verComision = (c) => abrirModal({ titulo: `Comisión de ${c.nombre}`, cuerpo: h('div', {},
      h('div', { class: 'lista' }, c.detalle.length ? c.detalle.map((d) => h('div', { class: 'fila-lista estatica' }, h('div', { class: 'crece' }, h('strong', {}, d.dia ? `${d.n} venta${d.n === 1 ? '' : 's'} del día` : `Recibo #${d.folio}`), h('div', { class: 'sub' }, `${fmtFecha(d.fecha)} · ${money(d.monto)}`)), h('strong', {}, money(d.comision)))) : h('p', { class: 'vacio' }, 'Sin ventas pagadas en este periodo.')),
      h('div', { class: 'tot grande' }, h('span', {}, 'Total a pagar'), h('strong', {}, money(c.comision)))), acciones: [{ texto: 'Cerrar', clase: 'primario' }] });

    function detalle(v) {
      const m = abrirModal({
        titulo: `Recibo #${v.folio}`, cuerpo: v.sobrepago ? h('div', {}, h('p', { class: 'nota-aviso' }, `⚠️ Este saldo se cobró en dos celulares a la vez. Sobran ${money(v.sobrepago)}: revisa si hay que devolverlos.`), ticketNodo(v, cfg)) : ticketNodo(v, cfg),
        acciones: [
          v.estado === 'pendiente' ? { texto: 'Cobrar saldo', clase: 'primario', onClick: () => {
            abrirCobro({ cfg, meses: true, total: v.saldo, permitirAnticipo: false, titulo: 'Cobrar saldo', alRegistrar: async (pagos) => { await cobrarSaldo(cfg, v.id, pagos); toast('Saldo cobrado', 'ok'); m.cerrar(); pintar(); } });
            return false;
          } } : null,
          ['completada', 'pendiente'].includes(v.estado) ? { texto: 'Reembolsar', clase: 'peligro', onClick: async () => {
            if (!(await confirmar(`El cliente devolvió todo el recibo #${v.folio}. Se regresan los productos al inventario. ¿Reembolsar?`, { si: 'Reembolsar', peligro: true }))) return false;
            await anularVenta(v.id, 'reembolsada'); toast('Recibo reembolsado. Entrega el dinero al cliente.', 'ok'); pintar();
          } } : null,
          ['completada', 'pendiente'].includes(v.estado) ? { texto: 'Cancelar recibo', clase: 'peligro', onClick: async () => {
            if (!(await confirmar(`Cancelar el recibo #${v.folio} lo quita de los reportes (para errores o pruebas). No se puede deshacer. ¿Cancelar?`, { si: 'Cancelar recibo', no: 'Volver', peligro: true }))) return false;
            await anularVenta(v.id, 'cancelada'); toast('Recibo cancelado', 'ok'); pintar();
          } } : null,
          { texto: '🖨 Imprimir', onClick: () => { imprimirNodo(ticketNodo(v, cfg)); return false; } },
          { texto: 'Cerrar', clase: 'primario' },
        ].filter(Boolean),
      });
    }

    root.replaceChildren(h('div', { class: 'vista' }, h('div', { class: 'vista-cab' }, h('h1', {}, 'Reportes'), navMostrador()), filtros, cont));
    await pintar();
  },
};
