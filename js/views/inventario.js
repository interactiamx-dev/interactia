import * as db from '../db.js';
import { ajustarExistencia } from '../servicios.js';
import { h, money, num, abrirModal, toast, norm, fmtFecha } from '../util.js';

export default {
  id: 'inventario',
  async render(root, ctx) {
    const { cfg } = ctx;
    let productos = [], movs = [], q = '', soloBajo = false, pestana = 'existencias';
    const cont = h('div', {});

    async function cargar() {
      [productos, movs] = await Promise.all([db.todos('productos'), db.todos('movimientos')]);
      pintar();
    }

    function pintar() {
      const seguidos = productos.filter((p) => p.seguirInventario);
      const bajos = seguidos.filter((p) => (p.existencia || 0) <= (p.minimo || 0));
      const valorCosto = seguidos.reduce((a, p) => a + Math.max(0, p.existencia || 0) * (p.costo || 0), 0);
      const valorVenta = seguidos.reduce((a, p) => a + Math.max(0, p.existencia || 0) * (p.precio || 0), 0);
      const tarjetas = h('div', { class: 'tarjetas' },
        tarjeta('Productos con control', seguidos.length),
        tarjeta('Con stock bajo', bajos.length, bajos.length ? 'aviso' : ''),
        tarjeta('Valor al costo', money(Math.round(valorCosto))),
        tarjeta('Valor a precio de venta', money(Math.round(valorVenta))));
      const tabs = h('div', { class: 'chips' },
        ['existencias', 'historial'].map((t) => h('button', { type: 'button', class: 'chip' + (pestana === t ? ' activo' : ''), onclick: () => { pestana = t; pintar(); } }, t === 'existencias' ? 'Existencias' : 'Historial')));
      cont.replaceChildren(tarjetas, tabs, pestana === 'existencias' ? vistaExistencias(seguidos) : vistaHistorial());
    }
    const tarjeta = (t, v, cls = '') => h('div', { class: 'tarjeta ' + cls }, h('div', { class: 'sub' }, t), h('strong', {}, v));

    function vistaExistencias(seguidos) {
      const vis = seguidos.filter((p) => (!soloBajo || (p.existencia || 0) <= (p.minimo || 0)) && (!q || norm(p.nombre + (p.sku || '')).includes(q))).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      return h('div', {},
        h('div', { class: 'fila-form' },
          h('input', { type: 'search', placeholder: 'Buscar…', value: q, oninput: (e) => { q = norm(e.target.value); const pos = e.target.selectionStart; pintar(); const n = cont.querySelector('input[type=search]'); n.focus(); n.setSelectionRange(pos, pos); } }),
          h('label', { class: 'campo-check' }, h('input', { type: 'checkbox', checked: soloBajo, onchange: (e) => { soloBajo = e.target.checked; pintar(); } }), h('span', {}, 'Solo stock bajo'))),
        h('div', { class: 'lista' }, vis.length ? vis.map((p) => {
          const bajo = (p.existencia || 0) <= (p.minimo || 0);
          return h('div', { class: 'fila-lista' },
            h('div', { class: 'crece' }, h('strong', {}, p.nombre), h('div', { class: 'sub' }, `Costo ${money(p.costo || 0)} · Mínimo ${num(p.minimo || 0)}`)),
            h('strong', { class: bajo ? 'texto-aviso' : '' }, num(p.existencia || 0) + (bajo ? ' ⚠️' : '')),
            h('button', { class: 'btn chico', type: 'button', onclick: () => ajustar(p) }, 'Ajustar'));
        }) : [h('p', { class: 'vacio' }, seguidos.length ? 'No hay productos con ese filtro.' : 'Ningún producto lleva control de existencias. Actívalo en Catálogo → editar producto → “Llevar control de existencias”.')]));
    }

    function vistaHistorial() {
      const ult = [...movs].sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 200);
      return h('div', { class: 'lista' }, ult.length ? ult.map((m) => h('div', { class: 'fila-lista estatica' },
        h('div', { class: 'crece' }, h('strong', {}, m.producto), h('div', { class: 'sub' }, `${fmtFecha(m.fecha)} · ${m.motivo || m.tipo}`)),
        h('div', { class: 'der' }, h('strong', { class: m.cantidad < 0 ? 'texto-aviso' : 'texto-ok' }, (m.cantidad > 0 ? '+' : '') + num(m.cantidad)), h('div', { class: 'sub' }, 'quedan ' + num(m.saldo))))) : [h('p', { class: 'vacio' }, 'Todavía no hay movimientos.')]);
    }

    function ajustar(p) {
      const motivos = cfg.app.motivos_ajuste;
      const sel = h('select', {}, motivos.map((m) => h('option', { value: m.id }, m.nombre)));
      const cant = h('input', { type: 'number', step: 'any', min: '0', class: 'grande', inputmode: 'decimal' });
      const nota = h('input', { type: 'text', placeholder: 'Opcional: proveedor, motivo…' });
      abrirModal({
        titulo: `Ajustar: ${p.nombre}`,
        cuerpo: h('div', { class: 'formulario' },
          h('p', {}, 'Existencia actual: ', h('strong', {}, num(p.existencia || 0))),
          h('label', { class: 'campo' }, h('span', {}, 'Motivo'), sel),
          h('label', { class: 'campo' }, h('span', {}, 'Cantidad'), cant),
          h('label', { class: 'campo' }, h('span', {}, 'Nota'), nota)),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar ajuste', clase: 'primario', onClick: async () => {
          const c = Number(cant.value);
          const m = motivos.find((x) => x.id === sel.value);
          if (cant.value === '' || !(c >= 0)) { toast('Escribe la cantidad', 'error'); return false; }
          await ajustarExistencia(p.id, m.modo, c, m.nombre + (nota.value.trim() ? ' — ' + nota.value.trim() : ''));
          toast('Existencia actualizada', 'ok'); await cargar();
        } }],
      });
    }

    root.replaceChildren(h('div', { class: 'vista' }, h('div', { class: 'vista-cab' }, h('h1', {}, 'Inventario')), cont));
    await cargar();
  },
};
