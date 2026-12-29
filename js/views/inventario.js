import * as db from '../db.js';
import { ajustarExistencia, pasarExistencia } from '../servicios.js';
import { recalcular } from '../existencias.js';
import { h, money, num, abrirModal, toast, norm, fmtFecha, navConfig } from '../util.js';

export default {
  id: 'inventario',
  async render(root, ctx) {
    const { cfg } = ctx;
    let productos = [], movs = [], q = '', soloBajo = false, pestana = 'existencias', suc = null; // suc null = todas
    const sucs = (cfg.app.sucursales || []).map((x) => x.nombre), varias = sucs.length > 1;
    const nom = (s) => s || 'Sin asignar', hay = (p) => (suc === null ? p.existencia || 0 : p.stock?.[suc] || 0);
    const lugares = () => (productos.some((p) => p.stock?.['']) ? [...sucs, ''] : sucs);
    const cont = h('div', { class: 'pila' });

    async function cargar() {
      await db.transaccion(['productos', 'movimientos'], (tx) => recalcular(tx), { silencio: true });
      [productos, movs] = await Promise.all([db.todos('productos'), db.todos('movimientos')]);
      pintar();
    }

    function pintar() {
      const seguidos = productos.filter((p) => p.seguirInventario);
      const bajos = seguidos.filter((p) => hay(p) <= (p.minimo || 0));
      const valorCosto = seguidos.reduce((a, p) => a + Math.max(0, hay(p)) * (p.costo || 0), 0);
      const valorVenta = seguidos.reduce((a, p) => a + Math.max(0, hay(p)) * (p.precio || 0), 0);
      const tarjetas = h('div', { class: 'tarjetas' },
        tarjeta('Productos con control', seguidos.length),
        tarjeta('Con stock bajo', bajos.length, bajos.length ? 'aviso' : ''),
        tarjeta('Valor al costo', money(Math.round(valorCosto))),
        tarjeta('Valor a precio de venta', money(Math.round(valorVenta))));
      const tabs = h('div', { class: 'chips' },
        ['existencias', 'historial', 'regalos'].map((t) => h('button', { type: 'button', class: 'chip' + (pestana === t ? ' activo' : ''), onclick: () => { pestana = t; pintar(); } }, { existencias: 'Existencias', historial: 'Historial', regalos: '🎁 Regalos' }[t])));
      const porSuc = varias ? h('div', { class: 'chips' }, [null, ...lugares()].map((s) => h('button', { type: 'button', class: 'chip' + (suc === s ? ' activo' : ''), onclick: () => { suc = s; pintar(); } }, s === null ? 'Todas' : nom(s)))) : null;
      cont.replaceChildren(...[porSuc, tarjetas, tabs].filter(Boolean), pestana === 'existencias' ? vistaExistencias(seguidos) : vistaHistorial());
    }
    const tarjeta = (t, v, cls = '') => h('div', { class: 'tarjeta ' + cls }, h('div', { class: 'sub' }, t), h('strong', {}, v));

    function vistaExistencias(seguidos) {
      const vis = seguidos.filter((p) => (!soloBajo || hay(p) <= (p.minimo || 0)) && (!q || norm(p.nombre + (p.sku || '')).includes(q))).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      return h('div', { class: 'pila' },
        h('div', { class: 'fila-form' },
          h('input', { type: 'search', placeholder: 'Buscar…', value: q, oninput: (e) => { q = norm(e.target.value); const pos = e.target.selectionStart; pintar(); const n = cont.querySelector('input[type=search]'); n.focus(); n.setSelectionRange(pos, pos); } }),
          h('label', { class: 'campo-check' }, h('input', { type: 'checkbox', checked: soloBajo, onchange: (e) => { soloBajo = e.target.checked; pintar(); } }), h('span', {}, 'Solo stock bajo'))),
        h('div', { class: 'lista' }, vis.length ? vis.map((p) => {
          const bajo = hay(p) <= (p.minimo || 0);
          return h('div', { class: 'fila-lista estatica' },
            h('div', { class: 'crece' }, h('strong', {}, p.nombre), h('div', { class: 'sub' }, `Costo ${money(p.costo || 0)} · Mínimo ${num(p.minimo || 0)}`), varias && suc === null ? h('div', { class: 'sub' }, '📍 ' + lugares().map((s) => `${nom(s)}: ${num(p.stock?.[s] || 0)}`).join(' · ')) : null),
            h('strong', { class: bajo ? 'texto-aviso' : '' }, num(hay(p)) + (bajo ? ' ⚠️' : '')),
            h('button', { class: 'btn chico', type: 'button', onclick: () => ajustar(p) }, 'Ajustar'),
            varias ? h('button', { class: 'btn chico', type: 'button', onclick: () => pasar(p) }, 'Pasar') : null);
        }) : [h('p', { class: 'vacio' }, seguidos.length ? 'No hay productos con ese filtro.' : 'Ningún producto lleva control de existencias. Actívalo en Catálogo → editar producto → “Llevar control de existencias”.')]));
    }

    function vistaHistorial() {
      const ult = movs.filter((m) => (suc === null || (m.sucursal || '') === suc) && (pestana !== 'regalos' || m.tipo === 'regalo')).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 200);
      return h('div', { class: 'lista' }, ult.length ? ult.map((m) => h('div', { class: 'fila-lista estatica' },
        h('div', { class: 'crece' }, h('strong', {}, m.producto), h('div', { class: 'sub' }, `${fmtFecha(m.fecha)} · ${m.motivo || m.tipo}`), h('div', { class: 'sub' }, [varias && '📍 ' + nom(m.sucursal), m.empleado].filter(Boolean).join(' · '))),
        h('div', { class: 'der' }, h('strong', { class: m.cantidad < 0 ? 'texto-aviso' : 'texto-ok' }, (m.cantidad > 0 ? '+' : '') + num(m.cantidad))))) : [h('p', { class: 'vacio' }, pestana === 'regalos' ? 'Todavía no se ha dado ningún regalo con control de existencias.' : 'Todavía no hay movimientos.')]);
    }

    function ajustar(p) {
      const motivos = cfg.app.motivos_ajuste;
      const sel = h('select', {}, motivos.map((m) => h('option', { value: m.id }, m.nombre)));
      const cant = h('input', { type: 'number', step: 'any', min: '0', class: 'grande', inputmode: 'decimal' });
      const actual = h('strong', {}), donde = varias ? h('select', { onchange: () => ver() }, lugares().map((s) => h('option', { value: s, selected: s === suc }, nom(s)))) : null;
      const lugar = () => (varias ? donde.value : p.stock?.[''] && !p.stock?.[sucs[0]] ? '' : sucs[0] || ''), ver = () => { actual.textContent = num(p.stock?.[lugar()] || 0); };
      const nota = h('input', { type: 'text', placeholder: 'Opcional: proveedor, motivo…' });
      abrirModal({
        titulo: `Ajustar: ${p.nombre}`,
        cuerpo: h('div', { class: 'formulario' },
          varias ? h('label', { class: 'campo' }, h('span', {}, 'Sucursal'), donde) : null,
          h('p', {}, 'Existencia actual: ', actual),
          h('label', { class: 'campo' }, h('span', {}, 'Motivo'), sel),
          h('label', { class: 'campo' }, h('span', {}, 'Cantidad'), cant),
          h('label', { class: 'campo' }, h('span', {}, 'Nota'), nota)),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar ajuste', clase: 'primario', onClick: async () => {
          const c = Number(cant.value);
          const m = motivos.find((x) => x.id === sel.value);
          if (cant.value === '' || !(c >= 0)) { toast('Escribe la cantidad', 'error'); return false; }
          await ajustarExistencia(p.id, m.modo, c, m.nombre + (nota.value.trim() ? ' — ' + nota.value.trim() : ''), lugar());
          toast('Existencia actualizada', 'ok'); await cargar();
        } }],
      });
      ver();
    }
    /** De una sucursal a otra, o de "Sin asignar" a la que le toque. */
    function pasar(p) {
      const op = (sel) => lugares().map((s) => h('option', { value: s, selected: s === sel }, `${nom(s)} (${num(p.stock?.[s] || 0)})`));
      const con = lugares().find((s) => (suc === null || s === suc) && (p.stock?.[s] || 0) > 0) ?? sucs[0];
      const de = h('select', {}, op(con)), a = h('select', {}, op(sucs.find((s) => s !== con))), cant = h('input', { type: 'number', step: 'any', min: '0', class: 'grande', inputmode: 'decimal' });
      abrirModal({
        titulo: `Pasar: ${p.nombre}`,
        cuerpo: h('div', { class: 'formulario' }, h('label', { class: 'campo' }, h('span', {}, 'De'), de), h('label', { class: 'campo' }, h('span', {}, 'A'), a), h('label', { class: 'campo' }, h('span', {}, 'Cantidad'), cant)),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Pasar', clase: 'primario', onClick: async () => {
          try { await pasarExistencia(p.id, de.value, a.value, Number(cant.value)); } catch (e) { toast(e.message, 'error'); return false; }
          toast('Listo', 'ok'); await cargar();
        } }],
      });
    }

    root.replaceChildren(h('div', { class: 'vista' }, h('div', { class: 'vista-cab con-nav' }, h('h1', {}, 'Inventario'), navConfig()), cont));
    await cargar();
  },
};
