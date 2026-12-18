import * as db from '../db.js';
import { h, money, num, abrirModal, confirmar, formulario, toast, uid, norm } from '../util.js';

const COLORES = ['#2f81f7', '#37b24d', '#e8590c', '#d6336c', '#7048e8', '#f59f00', '#0c8599', '#8b95a5'];

export default {
  id: 'catalogo',
  async render(root, ctx) {
    const { cfg } = ctx;
    let productos = [], categorias = [], q = '', catSel = '';
    const lista = h('div', { class: 'lista' });
    const chips = h('div', { class: 'chips' });

    async function cargar() { [productos, categorias] = await Promise.all([db.todos('productos'), db.todos('categorias')]); pintar(); }
    function pintar() {
      categorias.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      chips.replaceChildren(
        ...[{ id: '', nombre: 'Todo' }, ...categorias].map((c) => h('button', { type: 'button', class: 'chip' + (catSel === c.id ? ' activo' : ''), style: c.color ? { '--c': c.color } : null, onclick: () => { catSel = c.id; pintar(); } }, c.nombre)),
        h('button', { type: 'button', class: 'chip gestionar', onclick: gestionarCategorias }, '✎ Categorías'));
      const vis = productos.filter((p) => (!catSel || p.categoriaId === catSel) && (!q || norm(p.nombre + ' ' + (p.sku || '') + ' ' + (p.codigo || '')).includes(q))).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      lista.replaceChildren(...(vis.length ? vis.map((p) => {
        const cat = categorias.find((c) => c.id === p.categoriaId);
        return h('button', { class: 'fila-lista' + (p.activo === false ? ' inactivo' : ''), type: 'button', onclick: () => editar(p) },
          h('span', { class: 'punto', style: { background: p.color || cat?.color || '#8b95a5' } }),
          h('div', { class: 'crece' }, h('strong', {}, p.nombre), h('div', { class: 'sub' }, [cat?.nombre, p.sku && 'REF ' + p.sku, p.activo === false && 'Oculto'].filter(Boolean).join(' · ') || 'Sin categoría')),
          h('div', { class: 'der' }, h('strong', {}, p.precioAbierto ? 'Abierto' : money(p.precio) + (p.vendidoPor === 'peso' ? '/kg' : '')), p.seguirInventario ? h('div', { class: 'sub' }, num(p.existencia) + ' en stock') : null));
      }) : [h('p', { class: 'vacio' }, productos.length ? 'No hay resultados.' : 'Aún no hay productos. Toca “Nuevo producto” para crear el primero.')]));
    }

    function editar(prod) {
      const nuevo = !prod;
      const extras = cfg.flujos.campos_extra?.productos || [];
      const campos = [
        { id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true },
        { id: 'categoriaId', etiqueta: 'Categoría', tipo: 'lista', opciones: categorias.map((c) => [c.id, c.nombre]) },
        { id: 'precio', etiqueta: 'Precio de venta ($)', tipo: 'dinero' },
        { id: 'precioAbierto', etiqueta: 'Preguntar el precio al vender (precio abierto)', tipo: 'si_no' },
        { id: 'costo', etiqueta: 'Costo ($) — sirve para calcular utilidad', tipo: 'dinero' },
        { id: 'vendidoPor', etiqueta: 'Se vende por', tipo: 'lista', opciones: [['pieza', 'Pieza'], ['peso', 'Peso o litros']] },
        { id: 'impuesto', etiqueta: 'Lleva impuesto (según Ajustes de impuestos)', tipo: 'si_no' },
        { id: 'sku', etiqueta: 'REF / SKU', tipo: 'texto' },
        { id: 'codigo', etiqueta: 'Código de barras', tipo: 'texto' },
        { id: 'seguirInventario', etiqueta: 'Llevar control de existencias', tipo: 'si_no' },
        { id: 'existencia', etiqueta: nuevo ? 'Existencia inicial' : 'Existencia actual (para cambiarla usa Inventario)', tipo: 'numero' },
        { id: 'minimo', etiqueta: 'Avisar cuando queden menos de', tipo: 'numero' },
        { id: 'activo', etiqueta: 'Visible en la pantalla de venta', tipo: 'si_no' },
      ];
      const f = formulario(campos, prod ? { ...prod, vendidoPor: prod.vendidoPor || 'pieza' } : { vendidoPor: 'pieza', activo: true, impuesto: true, categoriaId: catSel });
      const fe = extras.length ? formulario(extras, prod?.extra || {}) : null;
      if (!nuevo) f.campo('existencia').disabled = true; // la existencia solo se cambia con ajustes (queda historial)
      abrirModal({
        titulo: nuevo ? 'Nuevo producto' : 'Editar producto',
        cuerpo: h('div', {}, f.el, fe?.el ? h('div', {}, h('h3', {}, 'Datos adicionales'), fe.el) : null),
        acciones: [
          nuevo ? { texto: 'Cancelar' } : { texto: 'Eliminar', clase: 'peligro', onClick: async () => {
            if (!(await confirmar(`¿Eliminar “${prod.nombre}”? Los recibos anteriores se conservan. Si solo quieres dejar de venderlo, mejor desmarca “Visible en la pantalla de venta”.`, { si: 'Eliminar', peligro: true }))) return false;
            await db.borrar('productos', prod.id); toast('Producto eliminado'); cargar();
          } },
          { texto: 'Guardar', clase: 'primario', onClick: async () => {
            const err = f.validar() || fe?.validar();
            if (err) { toast(err, 'error'); return false; }
            const v = f.leer();
            if (!v.precioAbierto && v.precio <= 0 && !(await confirmar('El precio es $0.00. ¿Guardar así?', { si: 'Guardar así' }))) return false;
            if (v.sku && productos.some((p) => p.id !== prod?.id && p.sku && p.sku === v.sku)) { toast('Ya existe otro producto con esa REF', 'error'); return false; }
            const base = prod || { id: uid(), creado: new Date().toISOString(), existencia: 0 };
            const p = { ...base, ...v, categoriaId: v.categoriaId || null, existencia: nuevo ? v.existencia ?? 0 : base.existencia, minimo: v.minimo ?? 0, extra: fe ? fe.leer() : base.extra || {} };
            await db.guardar('productos', p);
            toast('Producto guardado', 'ok'); cargar();
          } },
        ],
      });
    }

    function gestionarCategorias() {
      const cuerpo = h('div', {});
      const pintarCat = () => {
        cuerpo.replaceChildren(
          h('div', { class: 'lista' }, categorias.length ? categorias.map((c) => h('div', { class: 'fila-lista' },
            h('span', { class: 'punto', style: { background: c.color } }),
            h('div', { class: 'crece' }, h('strong', {}, c.nombre), h('div', { class: 'sub' }, productos.filter((p) => p.categoriaId === c.id).length + ' producto(s)')),
            h('button', { class: 'btn chico', type: 'button', onclick: () => formCat(c) }, 'Editar'))) : [h('p', { class: 'vacio' }, 'No hay categorías.')]));
      };
      const formCat = (c) => {
        const nombre = h('input', { type: 'text', value: c?.nombre || '', placeholder: 'Nombre de la categoría' });
        let color = c?.color || COLORES[categorias.length % COLORES.length];
        const sel = h('div', { class: 'colores' });
        const pintarColores = () => sel.replaceChildren(...COLORES.map((k) => h('button', { type: 'button', class: 'color' + (k === color ? ' sel' : ''), style: { background: k }, 'aria-label': 'Color ' + k, onclick: () => { color = k; pintarColores(); } })));
        pintarColores();
        abrirModal({
          titulo: c ? 'Editar categoría' : 'Nueva categoría',
          cuerpo: h('div', { class: 'formulario' }, h('label', { class: 'campo' }, h('span', {}, 'Nombre'), nombre), h('div', {}, h('span', { class: 'sub' }, 'Color'), sel)),
          acciones: [
            c ? { texto: 'Eliminar', clase: 'peligro', onClick: async () => {
              if (!(await confirmar(`¿Eliminar la categoría “${c.nombre}”? Sus productos quedarán sin categoría.`, { si: 'Eliminar', peligro: true }))) return false;
              for (const p of productos.filter((x) => x.categoriaId === c.id)) await db.guardar('productos', { ...p, categoriaId: null });
              await db.borrar('categorias', c.id); if (catSel === c.id) catSel = ''; await cargar(); pintarCat();
            } } : { texto: 'Cancelar' },
            { texto: 'Guardar', clase: 'primario', onClick: async () => {
              if (!nombre.value.trim()) { toast('Escribe un nombre', 'error'); return false; }
              await db.guardar('categorias', { ...(c || { id: uid() }), nombre: nombre.value.trim(), color });
              await cargar(); pintarCat();
            } },
          ],
        });
      };
      pintarCat();
      abrirModal({ titulo: 'Categorías', cuerpo, acciones: [{ texto: 'Cerrar' }, { texto: '+ Nueva categoría', clase: 'primario', onClick: () => { setTimeout(() => formCat(null)); } }] });
    }

    root.replaceChildren(h('div', { class: 'vista' },
      h('div', { class: 'vista-cab' }, h('h1', {}, 'Catálogo'), h('button', { class: 'btn primario', type: 'button', onclick: () => editar(null) }, '+ Nuevo producto')),
      h('input', { type: 'search', placeholder: 'Buscar producto, REF o código…', oninput: (e) => { q = norm(e.target.value); pintar(); } }),
      chips, lista));
    await cargar();
  },
};
