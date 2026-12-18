import * as db from '../db.js';
import { h, abrirModal, confirmar, formulario, toast, uid, money, fmtFecha, norm } from '../util.js';

export function camposCliente(cfg) {
  return [
    { id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true },
    { id: 'telefono', etiqueta: 'Teléfono', tipo: 'texto' },
    { id: 'email', etiqueta: 'Correo electrónico', tipo: 'texto' },
    { id: 'notas', etiqueta: 'Notas', tipo: 'area' },
  ];
}

/** Ventana para crear o editar un cliente. alGuardar(cliente) se llama al terminar. */
export function abrirFormCliente(cfg, cliente, alGuardar) {
  const extras = cfg.flujos.campos_extra?.clientes || [];
  const f = formulario(camposCliente(cfg), cliente || {});
  const fe = extras.length ? formulario(extras, cliente?.extra || {}) : null;
  abrirModal({
    titulo: cliente ? 'Editar cliente' : 'Nuevo cliente',
    cuerpo: h('div', {}, f.el, fe?.el),
    acciones: [
      { texto: 'Cancelar' },
      { texto: 'Guardar', clase: 'primario', onClick: async () => {
        const err = f.validar() || fe?.validar();
        if (err) { toast(err, 'error'); return false; }
        const c = { ...(cliente || { id: uid(), creado: new Date().toISOString() }), ...f.leer(), extra: fe ? fe.leer() : cliente?.extra || {} };
        await db.guardar('clientes', c);
        toast('Cliente guardado', 'ok');
        await alGuardar?.(c);
      } },
    ],
  });
}

export default {
  id: 'clientes',
  async render(root, ctx) {
    const { cfg } = ctx;
    let q = '';
    const lista = h('div', { class: 'lista' });
    const buscar = h('input', { type: 'search', placeholder: 'Buscar por nombre o teléfono…', oninput: (e) => { q = norm(e.target.value); pintar(); } });
    let clientes = [], ventas = [];

    async function cargar() { [clientes, ventas] = await Promise.all([db.todos('clientes'), db.todos('ventas')]); pintar(); }
    function resumenDe(c) {
      const vs = ventas.filter((v) => v.clienteId === c.id && v.estado === 'completada');
      return { n: vs.length, total: vs.reduce((a, v) => a + v.total, 0), ult: vs.map((v) => v.fecha).sort().pop() };
    }
    function pintar() {
      const vis = clientes.filter((c) => !q || norm(c.nombre + ' ' + (c.telefono || '')).includes(q)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      lista.replaceChildren(...(vis.length ? vis.map((c) => {
        const r = resumenDe(c);
        return h('button', { class: 'fila-lista', type: 'button', onclick: () => detalle(c) },
          h('div', {}, h('strong', {}, c.nombre), h('div', { class: 'sub' }, [c.telefono, c.email].filter(Boolean).join(' · ') || 'Sin datos de contacto')),
          h('div', { class: 'der' }, h('strong', {}, money(r.total)), h('div', { class: 'sub' }, `${r.n} compra${r.n === 1 ? '' : 's'}`)));
      }) : [h('p', { class: 'vacio' }, clientes.length ? 'No hay resultados.' : 'Todavía no hay clientes. Toca “Nuevo cliente”.')]));
    }
    function detalle(c) {
      const vs = ventas.filter((v) => v.clienteId === c.id).sort((a, b) => b.fecha.localeCompare(a.fecha));
      abrirModal({
        titulo: c.nombre,
        cuerpo: h('div', {},
          h('p', {}, [c.telefono && '📞 ' + c.telefono, c.email && '✉️ ' + c.email].filter(Boolean).join('   ') || 'Sin datos de contacto'),
          c.notas ? h('p', { class: 'sub' }, c.notas) : null,
          h('h3', {}, 'Compras'),
          vs.length ? h('div', { class: 'lista' }, vs.slice(0, 30).map((v) => h('div', { class: 'fila-lista estatica' },
            h('div', {}, `Recibo #${v.folio}`, h('div', { class: 'sub' }, fmtFecha(v.fecha) + (v.estado !== 'completada' ? ' · ' + v.estado : ''))),
            h('strong', {}, money(v.total))))) : h('p', { class: 'vacio' }, 'Aún no ha comprado.')),
        acciones: [
          { texto: 'Eliminar', clase: 'peligro', onClick: async () => {
            if (!(await confirmar(`¿Eliminar a ${c.nombre}? Sus recibos se conservan.`, { si: 'Eliminar', peligro: true }))) return false;
            await db.borrar('clientes', c.id); toast('Cliente eliminado'); cargar();
          } },
          { texto: 'Editar', clase: 'primario', onClick: () => { setTimeout(() => abrirFormCliente(cfg, c, cargar)); } },
        ],
      });
    }

    root.replaceChildren(h('div', { class: 'vista' },
      h('div', { class: 'vista-cab' }, h('h1', {}, 'Clientes'), h('button', { class: 'btn primario', type: 'button', onclick: () => abrirFormCliente(cfg, null, cargar) }, '+ Nuevo cliente')),
      buscar, lista));
    await cargar();
  },
};
