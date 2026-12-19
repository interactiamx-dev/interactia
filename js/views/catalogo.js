import * as db from '../db.js';
import { editorVariantes } from '../variantes.js';
import { h, money, num, abrirModal, confirmar, formulario, toast, uid, norm, icono, ordenarCategorias } from '../util.js';

const COLORES = ['#007D90', '#164C59', '#2f9e8f', '#5b7fa6', '#8a6d3b', '#e8590c', '#d6336c', '#7048e8'];

export default {
  id: 'catalogo',
  async render(root, ctx) {
    const { cfg } = ctx;
    const abierta = ctx.sub || ''; // '' = lista de categorías; si no, el id de la categoría abierta
    let productos = [], categorias = [], q = '';
    const cuerpo = h('div', { class: 'vista-cuerpo' });

    async function cargar() {
      const [p, c] = await Promise.all([db.todos('productos'), db.todos('categorias')]);
      productos = p; categorias = ordenarCategorias(c);
      pintar();
    }
    const contar = (id) => productos.filter((p) => (id === '_sin' ? !p.categoriaId : p.categoriaId === id)).length;
    const ir = (ruta) => { location.hash = ruta; };

    // ---------- Lista de categorías ----------
    function pintarCategorias() {
      const sinCat = productos.filter((p) => !p.categoriaId).length;
      const lista = h('div', { class: 'lista-cat' }, categorias.map((c) => h('div', { class: 'fila-cat', 'data-id': c.id },
        h('span', { class: 'asa', 'aria-label': `Mover ${c.nombre}`, title: 'Arrastra para cambiar el orden' }, icono('asa')),
        h('span', { class: 'punto', style: { background: c.color } }),
        h('div', { class: 'crece' }, h('strong', {}, c.nombre), h('div', { class: 'sub' }, `${contar(c.id)} artículo(s)`)),
        accion('ver', `Ver artículos de ${c.nombre}`, () => ir('catalogo/' + c.id)),
        accion('editar', `Editar ${c.nombre}`, () => formCat(c)),
        accion('copiar', `Copiar ${c.nombre}`, () => copiarCat(c)),
        accion('borrar', `Retirar ${c.nombre}`, () => retirarCat(c)))));
      hacerArrastrable(lista);
      return [
        h('div', { class: 'vista-cab' }, h('h2', {}, 'Categorías'), h('button', { class: 'btn', type: 'button', onclick: () => formCat(null) }, icono('mas', 18), ' Agregar')),
        categorias.length ? lista : h('p', { class: 'vacio' }, 'Aún no hay categorías. Toca “Agregar”, o carga tu catálogo inicial en Configuración → Opciones de la demo.'),
        sinCat ? h('button', { class: 'fila-lista', type: 'button', onclick: () => ir('catalogo/_sin') }, h('div', { class: 'crece' }, h('strong', {}, 'Sin categoría'), h('div', { class: 'sub' }, `${sinCat} artículo(s)`)), h('span', { class: 'flecha' }, '›')) : null,
      ];
    }
    const accion = (ico, etiqueta, fn) => h('button', { class: 'btn-icono acc', type: 'button', title: etiqueta, 'aria-label': etiqueta, onclick: fn }, icono(ico));

    function hacerArrastrable(lista) {
      let arr = null;
      lista.addEventListener('pointerdown', (e) => {
        const asa = e.target.closest('.asa'); if (!asa) return;
        arr = asa.closest('[data-id]'); arr.classList.add('arrastrando'); asa.setPointerCapture(e.pointerId);
      });
      lista.addEventListener('pointermove', (e) => {
        if (!arr) return;
        const otras = [...lista.querySelectorAll('[data-id]')].filter((f) => f !== arr);
        const despues = otras.find((f) => { const r = f.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
        if (despues) lista.insertBefore(arr, despues); else lista.append(arr);
      });
      const soltar = async () => {
        if (!arr) return;
        arr.classList.remove('arrastrando'); arr = null;
        const ids = [...lista.querySelectorAll('[data-id]')].map((f) => f.dataset.id);
        for (const [i, id] of ids.entries()) { const c = categorias.find((x) => x.id === id); if (c && c.orden !== i) { c.orden = i; await db.guardar('categorias', c); } }
        categorias = ordenarCategorias(categorias);
        toast('Orden guardado', 'ok');
      };
      lista.addEventListener('pointerup', soltar); lista.addEventListener('pointercancel', soltar);
    }

    function formCat(c) {
      const nombre = h('input', { type: 'text', value: c?.nombre || '', placeholder: 'Nombre de la categoría' });
      let color = c?.color || COLORES[categorias.length % COLORES.length];
      const sel = h('div', { class: 'colores' });
      const pintarColores = () => sel.replaceChildren(...COLORES.map((k) => h('button', { type: 'button', class: 'color' + (k === color ? ' sel' : ''), style: { background: k }, 'aria-label': 'Color ' + k, onclick: () => { color = k; pintarColores(); } })));
      pintarColores();
      abrirModal({
        titulo: c ? 'Editar categoría' : 'Nueva categoría',
        cuerpo: h('div', { class: 'formulario' }, h('label', { class: 'campo' }, h('span', {}, 'Nombre'), nombre), h('div', {}, h('span', { class: 'sub' }, 'Color'), sel)),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          if (!nombre.value.trim()) { toast('Escribe un nombre', 'error'); return false; }
          if (categorias.some((x) => x.id !== c?.id && norm(x.nombre) === norm(nombre.value))) { toast('Ya existe una categoría con ese nombre', 'error'); return false; }
          await db.guardar('categorias', { ...(c || { id: uid(), orden: categorias.length }), nombre: nombre.value.trim(), color });
          toast('Categoría guardada', 'ok'); await cargar();
        } }],
      });
    }
    async function copiarCat(c) {
      const n = contar(c.id);
      if (!(await confirmar(`¿Copiar “${c.nombre}” con sus ${n} artículo(s)? La copia no repite REF ni código de barras.`, { si: 'Copiar' }))) return;
      const nuevaId = uid();
      await db.guardar('categorias', { ...c, id: nuevaId, nombre: c.nombre + ' (copia)', orden: categorias.length });
      for (const p of productos.filter((x) => x.categoriaId === c.id)) await db.guardar('productos', { ...p, id: uid(), categoriaId: nuevaId, sku: '', codigo: '', creado: new Date().toISOString() });
      toast('Categoría copiada', 'ok'); await cargar();
    }
    async function retirarCat(c) {
      const n = contar(c.id);
      if (!(await confirmar(`¿Retirar la categoría “${c.nombre}”? ${n ? `Sus ${n} artículo(s) quedarán “sin categoría” (no se borran).` : ''}`, { si: 'Retirar', peligro: true }))) return;
      for (const p of productos.filter((x) => x.categoriaId === c.id)) await db.guardar('productos', { ...p, categoriaId: null });
      await db.borrar('categorias', c.id); toast('Categoría retirada'); await cargar();
    }

    // ---------- Artículos (de una categoría o resultado de búsqueda) ----------
    const textoPrecio = (p) => (p.precioAbierto ? 'Precio manual' : p.precio > 0 ? money(p.precio) + (p.vendidoPor === 'peso' ? '/kg' : '') : 'Incluido · $0');
    function filaProducto(p, conCat = true) {
      const cat = categorias.find((c) => c.id === p.categoriaId);
      const extra = [conCat && cat?.nombre, p.sku && 'REF ' + p.sku, p.seguirInventario && num(p.existencia) + ' en stock', p.activo === false && 'Oculto'].filter(Boolean).join(' · ');
      return h('div', { class: 'fila-lista' + (p.activo === false ? ' inactivo' : '') },
        h('button', { class: 'fila-btn', type: 'button', onclick: () => editar(p) },
          h('div', { class: 'crece' }, h('strong', {}, p.nombre), h('div', { class: 'sub' }, [textoPrecio(p), extra].filter(Boolean).join(' · ')))),
        accion('copiar', `Copiar ${p.nombre}`, async () => { await db.guardar('productos', { ...p, id: uid(), nombre: p.nombre + ' (copia)', sku: '', codigo: '', creado: new Date().toISOString() }); toast('Artículo copiado', 'ok'); await cargar(); }));
    }
    const porOrden = (a, b) => (a.orden ?? 1e9) - (b.orden ?? 1e9) || a.nombre.localeCompare(b.nombre, 'es');
    function pintarArticulos(lista, vacio, agrupar = false) {
      if (!lista.length) return h('div', { class: 'lista' }, h('p', { class: 'vacio' }, vacio));
      if (!agrupar) return h('div', { class: 'lista' }, [...lista].sort(porOrden).map((p) => filaProducto(p)));
      const grupos = new Map();
      for (const p of [...lista].sort(porOrden)) { const g = p.grupo || ''; if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(p); }
      const sin = grupos.get('') || []; grupos.delete('');
      return h('div', {},
        sin.length ? h('div', {}, h('h3', { class: 'grupo-tit' }, 'Artículos y variantes'), h('div', { class: 'lista' }, sin.map((p) => filaProducto(p, false)))) : null,
        ...[...grupos].map(([g, ps]) => h('div', {}, h('h3', { class: 'grupo-tit' }, g), h('div', { class: 'lista' }, ps.map((p) => filaProducto(p, false))))));
    }

    function pintar() {
      if (q) {
        const res = productos.filter((p) => norm(p.nombre + ' ' + (p.sku || '') + ' ' + (p.codigo || '')).includes(q));
        cuerpo.replaceChildren(pintarArticulos(res, 'No hay artículos con ese nombre.'));
      } else if (abierta) {
        const cat = categorias.find((c) => c.id === abierta);
        const lista = productos.filter((p) => (abierta === '_sin' ? !p.categoriaId : p.categoriaId === abierta));
        cuerpo.replaceChildren(
          h('div', { class: 'vista-cab' }, h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Volver a categorías', onclick: () => ir('catalogo') }, icono('atras')),
            h('h2', { class: 'crece' }, cat?.nombre || 'Sin categoría'), h('button', { class: 'btn primario', type: 'button', onclick: () => editar(null, abierta === '_sin' ? '' : abierta) }, icono('mas', 18), ' Agregar')),
          pintarArticulos(lista, 'Esta categoría aún no tiene artículos. Toca “Agregar”.', true));
      } else cuerpo.replaceChildren(...pintarCategorias());
    }

    function editar(prod, catPorDefecto = '') {
      const nuevo = !prod;
      const extras = cfg.flujos.campos_extra?.productos || [];
      const campos = [
        { id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true },
        { id: 'categoriaId', etiqueta: 'Categoría', tipo: 'lista', opciones: categorias.map((c) => [c.id, c.nombre]) },
        { id: 'grupo', etiqueta: 'Grupo (ej. Tipo de mica, Material) — opcional', tipo: 'texto' },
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
      const f = formulario(campos, prod ? { ...prod, vendidoPor: prod.vendidoPor || 'pieza' } : { vendidoPor: 'pieza', activo: true, impuesto: true, categoriaId: catPorDefecto });
      const ev = editorVariantes(prod?.variantes);
      const fe = extras.length ? formulario(extras, prod?.extra || {}) : null;
      if (!nuevo) f.campo('existencia').disabled = true; // la existencia solo se cambia con ajustes (queda historial)
      abrirModal({
        titulo: nuevo ? 'Nuevo producto' : 'Editar producto',
        cuerpo: h('div', {}, f.el, h('h3', {}, 'Colores y tonos'), ev.el, fe?.el ? h('div', {}, h('h3', {}, 'Datos adicionales'), fe.el) : null),
        acciones: [
          nuevo ? { texto: 'Cancelar' } : { texto: 'Eliminar', clase: 'peligro', onClick: async () => {
            if (!(await confirmar(`¿Eliminar “${prod.nombre}”? Los recibos anteriores se conservan. Si solo quieres dejar de venderlo, mejor desmarca “Visible en la pantalla de venta”.`, { si: 'Eliminar', peligro: true }))) return false;
            await db.borrar('productos', prod.id); toast('Producto eliminado'); await cargar();
          } },
          { texto: 'Guardar', clase: 'primario', onClick: async () => {
            const err = f.validar() || fe?.validar();
            if (err) { toast(err, 'error'); return false; }
            const v = f.leer();
            if (!v.precioAbierto && v.precio <= 0 && !(await confirmar('El precio es $0.00. ¿Guardar así?', { si: 'Guardar así' }))) return false;
            if (v.sku && productos.some((p) => p.id !== prod?.id && p.sku && p.sku === v.sku)) { toast('Ya existe otro producto con esa REF', 'error'); return false; }
            const base = prod || { id: uid(), creado: new Date().toISOString(), existencia: 0 };
            const p = { ...base, ...v, categoriaId: v.categoriaId || null, existencia: nuevo ? v.existencia ?? 0 : base.existencia, minimo: v.minimo ?? 0, extra: fe ? fe.leer() : base.extra || {}, variantes: ev.leer() };
            await db.guardar('productos', p);
            toast('Producto guardado', 'ok'); await cargar();
          } },
        ],
      });
    }


    root.replaceChildren(h('div', { class: 'vista' },
      h('div', { class: 'vista-cab' }, h('h1', {}, 'Catálogo'), abierta ? null : h('button', { class: 'btn primario', type: 'button', onclick: () => editar(null) }, icono('mas', 18), ' Artículo')),
      h('input', { type: 'search', placeholder: 'Buscar artículo, REF o código…', oninput: (e) => { q = norm(e.target.value); pintar(); } }),
      cuerpo));
    await cargar();
  },
};
