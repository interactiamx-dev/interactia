import * as db from '../db.js';
import { mover } from '../existencias.js';
import { editorVariantes } from '../variantes.js';
import { editorImagen, visualArticulo } from '../imagen.js';
import { h, money, num, abrirModal, confirmar, pedirValor, formulario, toast, uid, norm, icono, ordenarCategorias, enBoton, esRegalable, navConfig, varios } from '../util.js';

const COLORES = ['#007D90', '#164C59', '#2f9e8f', '#5b7fa6', '#8a6d3b', '#e8590c', '#d6336c', '#7048e8'];

export default {
  id: 'catalogo',
  async render(root, ctx) {
    const { cfg } = ctx;
    const abierta = ctx.sub || ''; // '' = lista de categorías; si no, el id de la categoría abierta
    let productos = [], categorias = [], q = '', vendidos = new Set(), ejeSel = 0;
    const cuerpo = h('div', { class: 'vista-cuerpo' });

    async function cargar() {
      const [p, c, v] = await Promise.all([db.todos('productos'), db.todos('categorias'), db.todos('ventas')]);
      productos = p; categorias = ordenarCategorias(c);
      vendidos = new Set(v.flatMap((x) => (x.lineas || []).map((l) => l.productoId)));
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
        h('div', { class: 'crece' }, h('strong', {}, c.nombre), h('div', { class: 'sub' }, varios(contar(c.id), 'artículo'))),
        accion('ver', `Ver artículos de ${c.nombre}`, () => ir('catalogo/' + c.id)),
        accion('editar', `Editar ${c.nombre}`, () => formCat(c)),
        accion('copiar', `Copiar ${c.nombre}`, () => copiarCat(c)),
        accion('borrar', `Retirar ${c.nombre}`, () => retirarCat(c)))));
      hacerArrastrable(lista, () => categorias, 'categorias', () => { categorias = ordenarCategorias(categorias); });
      return [
        h('div', { class: 'vista-cab' }, h('h2', {}, 'Categorías'), h('button', { class: 'btn', type: 'button', onclick: () => formCat(null) }, icono('mas', 18), ' Categoría')),
        categorias.length ? lista : h('p', { class: 'vacio' }, 'Aún no hay categorías. Toca “Agregar”, o carga tu catálogo inicial en Configuración → Opciones de la demo.'),
        sinCat ? h('button', { class: 'fila-lista', type: 'button', onclick: () => ir('catalogo/_sin') }, h('div', { class: 'crece' }, h('strong', {}, 'Sin categoría'), h('div', { class: 'sub' }, varios(sinCat, 'artículo'))), h('span', { class: 'flecha' }, '›')) : null,
      ];
    }
    const accion = (ico, etiqueta, fn) => h('button', { class: 'btn-icono acc', type: 'button', title: etiqueta, 'aria-label': etiqueta, onclick: fn }, icono(ico));

    function hacerArrastrable(lista, obtener, tabla, alTerminar) {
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
        for (const [i, id] of ids.entries()) { const c = obtener().find((x) => x.id === id); if (c && c.orden !== i) { c.orden = i; await db.guardar(tabla, c); } }
        alTerminar?.();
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
      const botones = h('textarea', { rows: 3, placeholder: 'Uno por línea. Ej.: Línea\nMarca' }, (c?.ejes || []).map((x) => x.nombre).join('\n'));
      abrirModal({
        titulo: c ? 'Editar categoría' : 'Nueva categoría',
        cuerpo: h('div', { class: 'formulario' }, h('label', { class: 'campo' }, h('span', {}, 'Nombre'), nombre), h('div', {}, h('span', { class: 'sub' }, 'Color'), sel),
          h('label', { class: 'campo' }, h('span', {}, 'Botones para agrupar artículos (opcional)'), botones)),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          if (!nombre.value.trim()) { toast('Escribe un nombre', 'error'); return false; }
          if (categorias.some((x) => x.id !== c?.id && norm(x.nombre) === norm(nombre.value))) { toast('Ya existe una categoría con ese nombre', 'error'); return false; }
          const nombres = [...new Set(botones.value.split('\n').map((t) => t.trim()).filter(Boolean))];
          const ejes = nombres.map((n) => (c?.ejes || []).find((x) => x.nombre === n) || { nombre: n, valores: [] });
          await db.guardar('categorias', { ...(c || { id: uid(), orden: categorias.length }), nombre: nombre.value.trim(), color, ejes });
          toast('Categoría guardada', 'ok'); await cargar();
        } }],
      });
    }
    async function copiarCat(c) {
      const n = contar(c.id);
      if (!(await confirmar(`¿Copiar “${c.nombre}” con ${varios(n, 'artículo')}? La copia no repite REF ni código de barras.`, { si: 'Copiar' }))) return;
      const nuevaId = uid();
      await db.guardar('categorias', { ...c, id: nuevaId, nombre: c.nombre + ' (copia)', orden: categorias.length });
      for (const p of productos.filter((x) => x.categoriaId === c.id)) await db.guardar('productos', { ...p, existencia: 0, stock: {}, id: uid(), categoriaId: nuevaId, sku: '', codigo: '', creado: new Date().toISOString() });
      toast('Categoría copiada', 'ok'); await cargar();
    }
    async function retirarCat(c) {
      const n = contar(c.id);
      if (!(await confirmar(`¿Retirar la categoría “${c.nombre}”? ${n ? `Lo que tiene (${varios(n, 'artículo')}) queda “sin categoría”, no se borra.` : ''}`, { si: 'Retirar', peligro: true }))) return;
      for (const p of productos.filter((x) => x.categoriaId === c.id)) await db.guardar('productos', { ...p, categoriaId: null });
      await db.borrar('categorias', c.id); toast('Categoría retirada'); await cargar();
    }

    // ---------- Artículos (de una categoría o resultado de búsqueda) ----------
    const textoPrecio = (p) => (p.precioAbierto ? 'Precio manual' : p.precio > 0 ? money(p.precio) + (p.vendidoPor === 'peso' ? '/kg' : '') : 'Incluido · $0');
    function filaProducto(p, conCat = true) {
      const cat = categorias.find((c) => c.id === p.categoriaId);
      const marcas = Object.values(p.ejes || {}).filter((v) => !norm(p.nombre).includes(norm(v)));
      const extra = [...marcas, p.variante, conCat && cat?.nombre, p.sku && 'REF ' + p.sku, p.seguirInventario && num(p.existencia) + ' en stock', p.archivado ? 'Archivado' : p.activo === false && 'Oculto'].filter(Boolean).join(' · ');
      const yaVendido = vendidos.has(p.id);
      return h('div', { class: 'fila-cat fila-art' + (p.activo === false ? ' inactivo' : ''), 'data-id': p.id },
        h('span', { class: 'asa', title: 'Arrastra para cambiar el orden' }, icono('asa')),
        visualArticulo(p, 40),
        h('button', { class: 'fila-btn crece', type: 'button', onclick: () => editar(p) },
          h('strong', {}, p.nombre), h('div', { class: 'sub' }, [textoPrecio(p), extra].filter(Boolean).join(' · '))),
        accion(p.activo === false ? 'ocultar' : 'ver', p.activo === false ? 'Mostrar en Mostrador' : 'Ocultar de Mostrador', async () => { await db.guardar('productos', { ...p, activo: p.activo === false, archivado: false }); await cargar(); }),
        accion('editar', `Editar ${p.nombre}`, () => editar(p)),
        p.precioAbierto ? null : accion('copiar', `Copiar ${p.nombre}`, async () => { await db.guardar('productos', { ...p, existencia: 0, stock: {}, id: uid(), nombre: p.nombre + ' (copia)', sku: '', codigo: '', creado: new Date().toISOString() }); toast('Artículo copiado', 'ok'); await cargar(); }),
        yaVendido
          ? accion('archivar', `Archivar ${p.nombre}`, async () => { await db.guardar('productos', { ...p, activo: false, archivado: true }); toast('Archivado: ya no sale en Mostrador, los recibos se conservan', 'ok'); await cargar(); })
          : accion('borrar', `Eliminar ${p.nombre}`, async () => { if (!(await confirmar(`¿Eliminar “${p.nombre}”?`, { si: 'Eliminar', peligro: true }))) return; await db.borrar('productos', p.id); toast('Artículo eliminado'); await cargar(); }));
    }
    const porOrden = (a, b) => (a.orden ?? 1e9) - (b.orden ?? 1e9) || (a.creado || '').localeCompare(b.creado || '') || a.nombre.localeCompare(b.nombre, 'es');
    const listaArt = (ps, conCat) => { const l = h('div', { class: 'lista-cat' }, ps.map((p) => filaProducto(p, conCat))); hacerArrastrable(l, () => productos, 'productos'); return l; };
    function pintarArticulos(lista, vacio, agrupar = false) {
      if (!lista.length) return h('div', { class: 'lista' }, h('p', { class: 'vacio' }, vacio));
      if (!agrupar) return listaArt([...lista].sort(porOrden), true);
      const grupos = new Map();
      for (const p of [...lista].sort(porOrden)) { const g = p.grupo || ''; if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(p); }
      const sin = grupos.get('') || []; grupos.delete('');
      return h('div', {},
        sin.length ? h('div', {}, h('h3', { class: 'grupo-tit' }, 'Artículos y variantes'), listaArt(sin, false)) : null,
        ...[...grupos].map(([g, ps]) => h('div', {}, h('div', { class: 'grupo-cab' }, h('h3', { class: 'grupo-tit' }, g), accion('editar', `Cambiar el título “${g}”`, () => renombrarGrupo(g, ps))), listaArt(ps, false))));
    }

    // Cambia el título de un grupo (ej. "Tipo de mica") en todos los artículos de la categoría que lo usan.
    async function renombrarGrupo(g, ps) {
      const nuevo = await pedirValor({ titulo: 'Título del grupo', etiqueta: 'Nombre del grupo (déjalo vacío para quitar el título)', valor: g, tipo: 'text', texto: 'Guardar' });
      if (nuevo == null || nuevo.trim() === g) return;
      const cid = ps[0].categoriaId || null;
      for (const p of productos.filter((x) => (x.categoriaId || null) === cid && x.grupo === g)) await db.guardar('productos', { ...p, grupo: nuevo.trim() });
      toast('Título cambiado', 'ok'); await cargar();
    }

    // Botones de agrupación de la categoría (ej. Línea / Marca) y su lápiz de edición
    function barraEjes(cat) {
      const ejes = cat?.ejes || [];
      if (!ejes.length) return null;
      if (ejeSel >= ejes.length) ejeSel = 0;
      const eje = ejes[ejeSel];
      return h('div', { class: 'ejes' },
        h('div', { class: 'tabs-eje' }, ejes.map((x, i) => h('button', { type: 'button', class: 'tab-eje' + (i === ejeSel ? ' on' : ''), onclick: () => { ejeSel = i; pintar(); } }, x.nombre))),
        h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Editar ' + eje.nombre, onclick: () => formEje(cat, ejeSel) }, icono('editar')));
    }
    function formEje(cat, i) {
      const eje = cat.ejes[i];
      const nombre = h('input', { type: 'text', value: eje.nombre });
      const valores = h('textarea', { rows: 6, placeholder: 'Uno por línea' }, eje.valores.join('\n'));
      abrirModal({
        titulo: 'Editar ' + eje.nombre,
        cuerpo: h('div', { class: 'formulario' }, h('label', { class: 'campo' }, h('span', {}, 'Nombre del botón'), nombre), h('label', { class: 'campo' }, h('span', {}, `Opciones de ${eje.nombre} (una por línea)`), valores)),
        acciones: [
          { texto: 'Quitar botón', clase: 'peligro', onClick: async () => {
            if (!(await confirmar(`¿Quitar el botón “${eje.nombre}”? Los artículos no se borran.`, { si: 'Quitar', peligro: true }))) return false;
            cat.ejes.splice(i, 1); await db.guardar('categorias', cat); ejeSel = 0; await cargar();
          } },
          { texto: 'Guardar', clase: 'primario', onClick: async () => {
            const n = nombre.value.trim(); if (!n) { toast('Escribe un nombre', 'error'); return false; }
            const vs = [...new Set(valores.value.split('\n').map((t) => t.trim()).filter(Boolean))];
            if (n !== eje.nombre) for (const p of productos.filter((x) => x.tab === eje.nombre)) await db.guardar('productos', { ...p, tab: n });
            if (n !== eje.nombre) for (const p of productos.filter((x) => x.ejes?.[eje.nombre] != null)) { const e2 = { ...p.ejes, [n]: p.ejes[eje.nombre] }; delete e2[eje.nombre]; await db.guardar('productos', { ...p, ejes: e2 }); }
            cat.ejes[i] = { nombre: n, valores: vs }; await db.guardar('categorias', cat); toast('Guardado', 'ok'); await cargar();
          } }],
      });
    }

    function pintar() {
      if (q) {
        const res = productos.filter((p) => norm(p.nombre + ' ' + (p.sku || '') + ' ' + (p.codigo || '')).includes(q));
        cuerpo.replaceChildren(pintarArticulos(res, 'No hay artículos con ese nombre.'));
      } else if (abierta) {
        const cat = categorias.find((c) => c.id === abierta);
        let lista = productos.filter((p) => (abierta === '_sin' ? !p.categoriaId : p.categoriaId === abierta));
        if (cat?.ejes?.length && ejeSel >= cat.ejes.length) ejeSel = 0;
        const eje = cat?.ejes?.[ejeSel];
        if (eje) lista = lista.filter((p) => enBoton(p, cat.ejes, eje.nombre));
        // Una opción (ej. la marca Marca Uno) que aún no tiene artículo sale como fila para ponerle precio y costo
        const faltan = (eje?.valores || []).filter((v) => !lista.some((p) => p.ejes?.[eje.nombre] === v));
        const nuevoAqui = (valor) => editar(null, abierta === '_sin' ? '' : abierta, eje?.nombre, valor);
        const pendientes = faltan.length ? h('div', { class: 'lista-cat' }, faltan.map((v) => h('div', { class: 'fila-cat fila-pend' },
          h('button', { class: 'fila-btn crece', type: 'button', onclick: () => nuevoAqui(v) }, h('strong', {}, v), h('div', { class: 'sub' }, 'Falta precio y costo')),
          accion('editar', `Poner precio y costo a ${v}`, () => nuevoAqui(v))))) : null;
        cuerpo.replaceChildren(
          h('div', { class: 'vista-cab' }, h('h2', { class: 'crece' }, cat?.nombre || 'Sin categoría')),
          h('button', { class: 'btn', type: 'button', onclick: () => nuevoAqui('') }, icono('mas', 18), ' Agregar'),
          ...[barraEjes(cat), lista.length || !pendientes ? pintarArticulos(lista, 'Esta categoría aún no tiene artículos. Toca “Agregar”.', true) : null, pendientes].filter(Boolean));
      } else cuerpo.replaceChildren(...pintarCategorias().filter(Boolean));
    }

    function editar(prod, catPorDefecto = '', tabPorDefecto = '', valorPorDefecto = '') {
      const nuevo = !prod;
      const extras = cfg.flujos.campos_extra?.productos || [];
      const ejesCat = (categorias.find((c) => c.id === (prod ? prod.categoriaId : catPorDefecto)) || {}).ejes || [];
      const ejesCon = ejesCat.filter((x) => x.valores.length);
      // Existencias por sucursal, se escriben aquí mismo. `era` = lo que se mostró al abrir: se guarda solo la diferencia.
      const sucs = (cfg.app.sucursales || []).map((x) => x.nombre), titulo = nuevo ? 'Existencia inicial' : 'Existencia actual';
      const exist = sucs.length > 1
        ? [...sucs, ...(prod?.stock?.[''] ? [''] : [])].map((s, i) => ({ id: 'exist_' + i, suc: s, era: prod?.stock?.[s] || 0, etiqueta: `${titulo} · ${s || 'Sin asignar'}` }))
        : [{ id: 'exist_0', suc: sucs[0] || '', era: prod?.existencia || 0, etiqueta: titulo }];
      const campos = [
        { id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true },
        { id: 'precio', etiqueta: 'Precio de venta (MXN)', tipo: 'dinero' },
        ...(ejesCat.length ? [{ id: 'descuento', etiqueta: 'Descuento que puede ofrecer el vendedor (%)', tipo: 'numero', ayuda: 'Ej. 15 (vacío = sin descuento)' }] : []),
        { id: 'variante', etiqueta: 'Variante', tipo: 'texto' },
        { id: 'costo', etiqueta: 'Costo interno opcional (MXN)', tipo: 'dinero' },
        { id: 'categoriaId', etiqueta: 'Categoría', tipo: 'lista', opciones: categorias.map((c) => [c.id, c.nombre]) },
        ...(ejesCat.length ? [{ id: 'tab', etiqueta: 'Botón de la categoría', tipo: 'lista', opciones: ejesCat.map((x) => [x.nombre, x.nombre]) }] : []),
        ...ejesCat.filter((x) => x.valores.length).map((x, i) => ({ id: 'eje_' + i, etiqueta: x.nombre, tipo: 'lista', opciones: [['', '—'], ...x.valores.map((v) => [v, v])] })),
        { id: 'grupo', etiqueta: 'Grupo (ej. Tipo de mica, Material) — opcional', tipo: 'texto' },
        { id: 'conCantidad', etiqueta: 'Permitir cambiar la cantidad en el ticket (− 1 +)', tipo: 'si_no' },
        { id: 'precioAbierto', etiqueta: 'Preguntar el precio al vender (precio abierto)', tipo: 'si_no' },
        { id: 'vendidoPor', etiqueta: 'Se vende por', tipo: 'lista', opciones: [['pieza', 'Pieza'], ['peso', 'Peso o litros']] },
        { id: 'sku', etiqueta: 'REF / SKU', tipo: 'texto' },
        { id: 'codigo', etiqueta: 'Código de barras', tipo: 'texto' },
        { id: 'seguirInventario', etiqueta: 'Llevar control de existencias', tipo: 'si_no' },
        ...exist.map((x) => ({ id: x.id, etiqueta: x.etiqueta, tipo: 'numero', ayuda: '0' })),
        { id: 'minimo', etiqueta: 'Avisar cuando queden menos de', tipo: 'numero' },
        { id: 'regalable', etiqueta: 'Se puede dar de regalo (pregunta al vender)', tipo: 'si_no' },
        { id: 'activo', etiqueta: 'Visible en la pantalla de venta', tipo: 'si_no' },
      ];
      const f = formulario(campos, prod ? { ...prod, descuento: prod.descuento || null, ...Object.fromEntries(exist.map((x) => [x.id, x.era || null])), regalable: esRegalable(prod, categorias.find((c) => c.id === prod.categoriaId)), tab: ejesCat.length ? (ejesCat.some((x) => x.nombre === prod.tab) ? prod.tab : ejesCat[0].nombre) : '', ...Object.fromEntries(ejesCon.map((x, i) => ['eje_' + i, prod.ejes?.[x.nombre] || ''])), vendidoPor: prod.vendidoPor || 'pieza' } : { vendidoPor: 'pieza', activo: true, impuesto: true, categoriaId: catPorDefecto, tab: tabPorDefecto || ejesCat[0]?.nombre || '', nombre: valorPorDefecto, ...Object.fromEntries(ejesCon.map((x, i) => ['eje_' + i, valorPorDefecto && x.nombre === tabPorDefecto ? valorPorDefecto : ''])) });
      const ev = editorVariantes(prod?.variantes);
      const ei = editorImagen(prod || {});
      const fe = extras.length ? formulario(extras, prod?.extra || {}) : null;
      for (const x of exist) f.campo(x.id).addEventListener('input', () => { f.campo('seguirInventario').checked = true; }); // si escribe cuántas hay, es que quiere llevar la cuenta
      abrirModal({
        titulo: nuevo ? 'Nuevo artículo' : 'Editar artículo',
        cuerpo: h('div', {}, f.el, h('h3', {}, 'Imagen o icono'), ei.el, h('h3', {}, 'Colores y tonos'), ev.el, fe?.el ? h('div', {}, h('h3', {}, 'Datos adicionales'), fe.el) : null),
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
            if ('descuento' in v) { v.descuento ||= 0; if (v.descuento < 0 || v.descuento > 90) { toast('El descuento va de 0 a 90 %', 'error'); return false; } }
            if (v.sku && productos.some((p) => p.id !== prod?.id && p.sku && p.sku === v.sku)) { toast('Ya existe otro producto con esa REF', 'error'); return false; }
            if (exist.some((x) => v[x.id] < 0 && v[x.id] !== x.era)) { toast('La existencia no puede ser menor que cero', 'error'); return false; }
            const base = prod || { id: uid(), creado: new Date().toISOString(), existencia: 0 };
            const ejesV = { ...(base.ejes || {}) };
            ejesCon.forEach((x, i) => { if (v['eje_' + i]) ejesV[x.nombre] = v['eje_' + i]; else delete ejesV[x.nombre]; });
            for (let i = 0; i < ejesCon.length; i++) delete v['eje_' + i];
            const cambios = exist.map((x) => [x.suc, v[x.id] === null ? 0 : v[x.id] - x.era]); // vacío = no lo tocó
            for (const x of exist) delete v[x.id];
            const p = { ...base, ...v, ejes: ejesV, categoriaId: v.categoriaId || null, existencia: 0, stock: {}, minimo: v.minimo ?? 0, extra: fe ? fe.leer() : base.extra || {}, variantes: ev.leer(), ...ei.leer() };
            await db.transaccion(['productos', 'movimientos'], async (tx) => {
              if (!nuevo) { const hoy = await tx.obtener('productos', p.id); p.existencia = hoy?.existencia || 0; p.stock = hoy?.stock || {}; } // pudo venderse algo mientras editabas
              await tx.guardar('productos', p);
              for (const [sucursal, cantidad] of cambios) if (cantidad) await mover(tx, p, { cantidad, sucursal, tipo: nuevo ? 'inicial' : 'ajuste', motivo: nuevo ? 'Existencia inicial' : 'Cambio desde Catálogo', empleado: ctx.usuario?.nombre || '' });
            });
            toast('Artículo guardado', 'ok'); await cargar();
          } },
        ],
      });
    }


    root.replaceChildren(h('div', { class: 'vista' },
      h('div', { class: 'vista-cab con-nav' }, h('h1', {}, 'Catálogo'), abierta ? navConfig('catalogo', 'Volver a categorías') : navConfig(), abierta ? null : h('button', { class: 'btn primario', type: 'button', onclick: () => editar(null) }, icono('mas', 18), ' Artículo')),
      h('input', { type: 'search', placeholder: 'Buscar artículo, REF o código…', oninput: (e) => { q = norm(e.target.value); pintar(); } }),
      cuerpo));
    await cargar();
  },
};
