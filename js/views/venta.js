import * as db from '../db.js';
import { elegirVariante } from '../variantes.js';
import { visualArticulo } from '../imagen.js';
import { totalesTicket, evaluarPagos, sugerenciasEfectivo } from '../calc.js';
import { registrarVenta } from '../servicios.js';
import { ticketNodo, imprimirNodo } from '../ticket.js';
import { abrirFormCliente } from './clientes.js';
import { h, money, num, uid, norm, icono, toast, abrirModal, confirmar, pedirValor, aCentavos, dePesos, fmtFecha, ordenarCategorias, enBoton } from '../util.js';

const vacio = () => ({ lineas: [], descuento: null, clienteId: null, clienteNombre: '', tipoPedido: null, nota: '', cuentaId: null, cuentaNombre: '', iva: false });
let carrito = null; // el ticket en curso se conserva aunque cambies de pantalla

export default {
  id: 'venta',
  async render(root, ctx) {
    const { cfg } = ctx;
    const { t } = cfg;
    const fl = cfg.flujos.venta;
    const tp = cfg.app.tipos_pedido;
    carrito ??= (await db.ajuste('carrito', null)) || vacio();
    if (tp?.activo && !carrito.tipoPedido) carrito.tipoPedido = tp.opciones[0]?.id || null;

    const [prodsTodos, categoriasSin, cuentas0] = await Promise.all([db.todos('productos'), db.todos('categorias'), db.todos('cuentas')]);
    const categorias = ordenarCategorias(categoriasSin);
    const productos = prodsTodos.filter((p) => p.activo !== false).sort((a, b) => (a.orden ?? 1e9) - (b.orden ?? 1e9) || (a.creado || '').localeCompare(b.creado || '') || a.nombre.localeCompare(b.nombre, 'es'));
    const porId = new Map(productos.map((p) => [p.id, p]));
    let cuentasN = cuentas0.length;
    const vista = localStorage.getItem('interactia_vista') || cfg.ui.venta?.vista_mostrador || 'filas'; // filas | cuadros | todo
    let catSel = vista === 'todo' ? '' : null; // null = pantalla de categorías
    let q = '';
    let filtro = null; // {eje, valor}: opción elegida dentro de una categoría (ej. Línea → Económica)

    const persistir = () => db.guardarAjuste('carrito', carrito);
    const totales = () => totalesTicket(carrito, cfg.app.impuestos);
    const enCarrito = (id) => carrito.lineas.filter((l) => l.productoId === id).reduce((a, l) => a + l.cantidad, 0);

    // ---------- Productos ----------
    const cabMost = h('div', { class: 'mostrador-cab' });
    const chips = h('div', { class: 'chips' });
    const grid = h('div', { class: 'cuadricula' });
    const buscar = h('input', {
      type: 'search', placeholder: 'Buscar o escanear código…', autocomplete: 'off',
      oninput: (e) => { q = norm(e.target.value); pintarProductos(); },
      onkeydown: (e) => {
        if (e.key !== 'Enter' || !buscar.value.trim()) return;
        const c = buscar.value.trim().toLowerCase();
        const p = productos.find((x) => (x.codigo || '').toLowerCase() === c || (x.sku || '').toLowerCase() === c) || (visibles().length === 1 ? visibles()[0] : null);
        if (p) { agregar(p); buscar.value = ''; q = ''; pintarProductos(); } else toast('No encontré ese producto', 'error');
      },
    });
    const visibles = () => productos.filter((p) => (q || !catSel || (catSel === '_sin' ? !p.categoriaId : p.categoriaId === catSel)) && (q || !filtro || (enBoton(p, filtro.ejes, filtro.eje) && (!filtro.valor || p.ejes?.[filtro.eje] === filtro.valor))) && (!q || norm(p.nombre + ' ' + (p.sku || '') + ' ' + (p.codigo || '')).includes(q)));

    function pintarChips() {
      const b = (id, nombre, color) => h('button', { type: 'button', class: 'chip' + (catSel === id ? ' activo' : ''), style: color ? { '--c': color } : null, onclick: () => { catSel = id; pintarChips(); pintarProductos(); } }, nombre);
      chips.replaceChildren(b('', 'Todo'), ...categorias.map((c) => b(c.id, c.nombre, c.color)));
    }
    function pintarProductos() {
      const inicio = vista !== 'todo' && catSel === null && !q;
      chips.hidden = vista !== 'todo';
      buscar.hidden = inicio;
      // Cabecera del Mostrador (título y fecha, o regreso a las categorías)
      const sinCat = productos.some((p) => !p.categoriaId);
      const cats = [...ordenarCategorias(categorias), ...(sinCat && categorias.length ? [{ id: '_sin', nombre: 'Sin categoría', color: '#8b95a5' }] : [])];
      if (vista === 'todo') cabMost.hidden = true;
      else {
        cabMost.hidden = false;
        if (inicio) cabMost.replaceChildren(h('h1', {}, 'Mostrador'), h('span', { class: 'fecha' }, new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })));
        else cabMost.replaceChildren(h('button', { class: 'btn chico', type: 'button', onclick: () => { catSel = null; filtro = null; buscar.value = ''; q = ''; pintarProductos(); } }, '← Mostrador'),
          h('strong', {}, q ? 'Resultados' : [cats.find((c) => c.id === catSel)?.nombre || '', filtro?.eje, filtro?.valor].filter(Boolean).join(' · ')));
      }
      if (inicio) {
        grid.className = 'categorias ' + (vista === 'cuadros' ? 'cuadros' : 'filas');
        grid.replaceChildren(...(cats.length ? cats.map((c) => {
          return h('button', { type: 'button', class: 'cat-fila', style: { '--c': c.color || '#8b95a5' }, onclick: () => abrirCategoria(c) },
            h('span', {}, c.nombre), h('span', { class: 'flecha', 'aria-hidden': 'true' }, '›'));
        }) : productos.length ? [h('button', { type: 'button', class: 'cat-fila', onclick: () => { catSel = '_sin'; pintarProductos(); } }, h('span', {}, 'Todos los artículos'), h('span', { class: 'flecha' }, '›'))]
          : [h('p', { class: 'vacio' }, 'No hay productos. Ve a Catálogo para crearlos (o carga el catálogo inicial en Configuración → Opciones de la demo).')]));
        return;
      }
      grid.className = vista === 'todo' ? 'cuadricula' : 'articulos-filas';
      const vis = visibles();
      const fila = (p) => {
        const cat = categorias.find((c) => c.id === p.categoriaId);
        const bajo = p.seguirInventario && p.existencia <= (p.minimo || 0);
        const precio = p.precioAbierto ? 'Precio manual' : p.precio > 0 ? money(p.precio) + (p.vendidoPor === 'peso' ? ' /kg' : '') : 'Incluido';
        return h('button', { type: 'button', class: 'prod' + (enCarrito(p.id) ? ' elegido' : ''), style: { '--c': p.color || cat?.color || '#8b95a5' }, onclick: () => alternar(p) },
          visualArticulo(p, 44),
          h('span', { class: 'prod-nombre' }, p.nombre, p.variante ? h('small', { class: 'prod-sub' }, p.variante) : null),
          h('span', { class: 'prod-precio' }, precio),
          cfg.ui.venta?.mostrar_existencias && p.seguirInventario ? h('span', { class: 'prod-stock' + (bajo ? ' bajo' : '') }, `${num(p.existencia)} disp.`) : null);
      };
      // En filas, los artículos se acomodan bajo el título de su grupo (ej. Tipo de mica, Material).
      const conGrupos = vista !== 'todo' && vis.some((p) => p.grupo);
      const bloques = [];
      if (conGrupos) {
        const grupos = new Map();
        for (const p of vis) { const g = p.grupo || ''; if (!grupos.has(g)) grupos.set(g, []); grupos.get(g).push(p); }
        for (const [g, ps] of grupos) { if (g) bloques.push(h('h3', { class: 'grupo-tit' }, g)); bloques.push(...ps.map(fila)); }
      }
      grid.replaceChildren(...(vis.length ? (conGrupos ? bloques : vis.map(fila)) : [h('p', { class: 'vacio' }, productos.length ? (catSel ? 'Esta categoría aún no tiene artículos. Agrégalos en Catálogo.' : 'Sin resultados.') : 'No hay productos. Ve a Catálogo para crearlos.')]));
    }

    // Al tocar una categoría con botones (ej. Armazones → Línea / Marca) se elige primero el botón y luego su opción.
    function abrirCategoria(c) {
      const ejes = c.ejes || [];
      if (!ejes.length) { catSel = c.id; filtro = null; pintarProductos(); return; }
      const ver = (valor, eje) => { catSel = c.id; filtro = { eje: eje.nombre, valor, ejes }; m.cerrar(); pintarProductos(); };
      const cuerpo = h('div', { class: 'opciones-cat' });
      const paso1 = () => cuerpo.replaceChildren(h('div', { class: 'tabs-eje' }, ejes.map((e) => h('button', { type: 'button', class: 'tab-eje', onclick: () => (e.valores.length ? paso2(e) : ver('', e)) }, e.nombre))));
      const paso2 = (e) => cuerpo.replaceChildren(
        h('div', { class: 'tabs-eje' }, ejes.map((x) => h('button', { type: 'button', class: 'tab-eje' + (x === e ? ' on' : ''), onclick: () => (x.valores.length ? paso2(x) : ver('', x)) }, x.nombre))),
        h('div', { class: 'lista-opciones' }, e.valores.map((v) => h('button', { type: 'button', class: 'opcion', onclick: () => ver(v, e) }, v, h('span', { class: 'flecha', 'aria-hidden': 'true' }, '›'))),
          h('button', { type: 'button', class: 'opcion suave', onclick: () => ver('', e) }, 'Ver todos')));
      const m = abrirModal({ titulo: c.nombre, cuerpo });
      paso1();
    }

    // Un toque agrega el artículo; otro toque sobre uno ya elegido lo quita del ticket.
    function alternar(p) {
      if (enCarrito(p.id)) { carrito.lineas = carrito.lineas.filter((l) => l.productoId !== p.id); cambio(); return; }
      return agregar(p);
    }
    async function agregar(p) {
      let cantidad = 1, precio = p.precio, sufijo = (p.variante ? ` · ${p.variante}` : '');
      if (p.variantes) { const x = await elegirVariante(p); if (!x) return; sufijo += ' · ' + x; }
      if (p.precioAbierto) {
        const v = await pedirValor({ titulo: p.nombre, etiqueta: 'Precio ($)', texto: 'Agregar' });
        if (v == null) return;
        precio = aCentavos(v);
        if (precio <= 0) return toast('Escribe un precio mayor a cero', 'error');
      }
      if (p.vendidoPor === 'peso') {
        const v = await pedirValor({ titulo: p.nombre, etiqueta: 'Peso o cantidad (kg / litros)', texto: 'Agregar' });
        if (v == null) return;
        cantidad = Number(v);
        if (!(cantidad > 0)) return toast('Escribe una cantidad mayor a cero', 'error');
      }
      if (!revisarExistencia(p, cantidad)) return;
      const ya = !p.precioAbierto && p.vendidoPor !== 'peso' && carrito.lineas.find((l) => l.productoId === p.id && !l.nota && l.precio === precio && l.nombre === p.nombre + sufijo);
      if (ya) ya.cantidad += cantidad;
      else carrito.lineas.push({ id: uid(), productoId: p.id, nombre: p.nombre + sufijo, cantidad, precio, costo: p.costo || 0, vendidoPor: p.vendidoPor || 'pieza', gravable: !!p.impuesto, conCantidad: !!p.conCantidad, nota: '' });
      cambio();
    }
    function revisarExistencia(p, extra) {
      if (!p.seguirInventario) return true;
      const total = enCarrito(p.id) + extra;
      if (total <= (p.existencia || 0)) return true;
      if (fl.vender_sin_existencia === false) { toast(`Solo hay ${num(p.existencia)} de ${p.nombre}`, 'error'); return false; }
      toast(`Ojo: solo hay ${num(p.existencia)} de ${p.nombre} en inventario`, 'aviso');
      return true;
    }

    // ---------- Ticket ----------
    const panel = h('aside', { class: 'venta-ticket' });
    const barraMovil = h('button', { type: 'button', class: 'barra-ticket', onclick: () => root.firstChild.classList.toggle('ver-ticket') });

    // Mantén pulsado un renglón del ticket y deslízalo a la izquierda: aparece la papelera y, al soltar, se quita.
    function deslizable(fila, quitar) {
      const papelera = h('div', { class: 'tk-papelera', 'aria-hidden': 'true' }, icono('borrar', 26));
      const cont = h('div', { class: 'tk-desliza' }, papelera, fila);
      let x0 = null, y0 = 0, dx = 0, activo = false, movido = false;
      const UMBRAL = 90;
      fila.addEventListener('pointerdown', (e) => { if (e.target.closest('.cant')) return; x0 = e.clientX; y0 = e.clientY; dx = 0; activo = false; movido = false; });
      fila.addEventListener('pointermove', (e) => {
        if (x0 == null) return;
        const mx = e.clientX - x0, my = e.clientY - y0;
        if (!activo) { if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) { x0 = null; return; } if (mx < -10) { activo = true; fila.setPointerCapture?.(e.pointerId); } else return; }
        dx = Math.min(0, mx); movido = true;
        fila.style.transition = 'none'; fila.style.transform = `translateX(${dx}px)`;
        cont.classList.toggle('listo', dx <= -UMBRAL);
      });
      const soltar = () => {
        if (x0 == null) return; x0 = null;
        if (!activo) return;
        fila.style.transition = 'transform .18s';
        if (dx <= -UMBRAL) { fila.style.transform = 'translateX(-110%)'; setTimeout(quitar, 170); }
        else { fila.style.transform = ''; cont.classList.remove('listo'); }
      };
      fila.addEventListener('pointerup', soltar); fila.addEventListener('pointercancel', soltar);
      fila.addEventListener('click', (e) => { if (movido) { e.stopPropagation(); e.preventDefault(); movido = false; } }, true);
      return cont;
    }
    function cambio() { persistir(); pintarTicket(); if (!grid.className.startsWith('categorias')) pintarProductos(); }

    function pintarTicket() {
      const tot = totales();
      const n = carrito.lineas.reduce((a, l) => a + (l.vendidoPor === 'peso' ? 1 : l.cantidad), 0);
      barraMovil.replaceChildren(h('span', {}, `🧾 Ticket (${num(n)})`), h('strong', {}, money(tot.total)));
      barraMovil.hidden = n === 0;
      const cab = h('div', { class: 'tk-cab' },
        h('button', { class: 'btn chico', type: 'button', onclick: elegirCliente }, carrito.clienteNombre ? '👤 ' + carrito.clienteNombre : '👤 Cliente'),
        tp?.activo ? h('select', { 'aria-label': 'Tipo de pedido', onchange: (e) => { carrito.tipoPedido = e.target.value; persistir(); } },
          tp.opciones.map((o) => h('option', { value: o.id, selected: carrito.tipoPedido === o.id }, o.nombre))) : null,
        h('button', { class: 'btn chico ocultar-escritorio', type: 'button', onclick: () => root.firstChild.classList.remove('ver-ticket') }, '← Productos'));
      const lineas = h('div', { class: 'tk-lineas' }, carrito.lineas.length ? carrito.lineas.map((l, i) => {
        const s = tot.lineas[i].subtotal;
        const fila = h('div', { class: 'tk-l' },
          h('div', { class: 'tk-l-info', onclick: () => editarLinea(l) },
            h('strong', {}, l.nombre), h('div', { class: 'sub' }, `${num(l.cantidad)}${l.vendidoPor === 'peso' ? ' kg/l' : ''} × ${money(l.precio)}`),
            l.nota ? h('div', { class: 'sub nota' }, '↳ ' + l.nota) : null),
          l.vendidoPor === 'peso' || !l.conCantidad ? null : h('div', { class: 'cant' },
            h('button', { type: 'button', 'aria-label': 'Quitar uno', onclick: () => cantidad(l, -1) }, '−'),
            h('span', {}, num(l.cantidad)),
            h('button', { type: 'button', 'aria-label': 'Agregar uno', onclick: () => cantidad(l, +1) }, '+')),
          h('strong', { class: 'tk-l-total' }, money(s)));
        return deslizable(fila, () => { carrito.lineas = carrito.lineas.filter((x) => x !== l); cambio(); });
      }) : [h('p', { class: 'vacio' }, 'Toca un producto para agregarlo.')]);

      const filas = [h('div', { class: 'tot' }, h('span', {}, 'Subtotal'), h('span', {}, money(tot.subtotal)))];
      if (tot.descuento) filas.push(h('div', { class: 'tot' }, h('span', {}, 'Descuento' + (carrito.descuento?.nombre ? ` (${carrito.descuento.nombre})` : '')), h('span', {}, '−' + money(tot.descuento))));
      const iva = (cfg.app.impuestos || []).find((i) => i.activo !== false);
      if (iva) filas.push(h('label', { class: 'tot sub tot-iva' },
        h('span', {}, h('input', { type: 'checkbox', checked: !!carrito.iva, onchange: (e) => { carrito.iva = e.target.checked; cambio(); } }), ` ${iva.nombre} ${iva.tasa}%`),
        h('span', {}, carrito.iva ? '+' + money(tot.impuestoAgregado) : money(0))));
      filas.push(h('div', { class: 'tot grande' }, h('span', {}, 'Total'), h('span', {}, money(tot.total))));

      const vacioTk = !carrito.lineas.length;
      const acc = h('div', { class: 'tk-acc' },
        fl.permitir_descuento ? h('button', { class: 'btn', type: 'button', disabled: vacioTk, onclick: elegirDescuento }, '％ Descuento') : null,
        fl.permitir_cuentas_abiertas ? h('button', { class: 'btn', type: 'button', onclick: abrirCuentas }, `📋 Cuentas${cuentasN ? ` (${cuentasN})` : ''}`) : null,
        fl.permitir_cuentas_abiertas ? h('button', { class: 'btn', type: 'button', disabled: vacioTk, onclick: guardarCuenta }, '💾 Guardar') : null,
        h('button', { class: 'btn', type: 'button', disabled: vacioTk && !carrito.cuentaId, onclick: vaciar }, '🗑 Vaciar'));
      panel.replaceChildren(cab, lineas, h('div', { class: 'tk-pie' }, filas, acc,
        h('button', { class: 'btn primario enorme', type: 'button', disabled: vacioTk, onclick: cobrar }, `${t('venta.cobrar', 'Cobrar')} ${money(tot.total)}`)));
    }

    function cantidad(l, d) {
      const p = porId.get(l.productoId);
      if (d > 0 && p && !revisarExistencia(p, d)) return;
      l.cantidad += d;
      if (l.cantidad <= 0) carrito.lineas = carrito.lineas.filter((x) => x !== l);
      cambio();
    }

    function editarLinea(l) {
      const cant = h('input', { type: 'number', step: 'any', min: '0', value: l.cantidad, class: 'grande' });
      const precio = h('input', { type: 'number', step: '0.01', value: dePesos(l.precio) });
      const nota = h('input', { type: 'text', value: l.nota || '', placeholder: 'Ej. sin cebolla, bien cocido…' });
      const abierto = porId.get(l.productoId)?.precioAbierto;
      abrirModal({
        titulo: l.nombre,
        cuerpo: h('div', { class: 'formulario' },
          h('label', { class: 'campo' }, h('span', {}, 'Cantidad'), cant),
          abierto ? h('label', { class: 'campo' }, h('span', {}, 'Precio ($)'), precio) : null,
          fl.permitir_notas_en_linea ? h('label', { class: 'campo' }, h('span', {}, 'Nota'), nota) : null),
        acciones: [
          { texto: 'Quitar del ticket', clase: 'peligro', onClick: () => { carrito.lineas = carrito.lineas.filter((x) => x !== l); cambio(); } },
          { texto: 'Guardar', clase: 'primario', onClick: () => {
            const c = Number(cant.value);
            if (!(c > 0)) { toast('La cantidad debe ser mayor a cero', 'error'); return false; }
            l.cantidad = c; l.nota = nota.value.trim();
            if (abierto) l.precio = aCentavos(precio.value);
            cambio();
          } },
        ],
      });
    }

    async function vaciar() {
      if (carrito.lineas.length && !(await confirmar('¿Vaciar el ticket actual?', { si: 'Vaciar', peligro: true }))) return;
      carrito = vacio(); if (tp?.activo) carrito.tipoPedido = tp.opciones[0]?.id || null;
      cambio();
    }

    // ---------- Descuento ----------
    function elegirDescuento() {
      const subtotal = totales().subtotal;
      const aplicar = (d, cerrar) => { carrito.descuento = d; cambio(); cerrar(); };
      const otro = h('input', { type: 'number', step: 'any', min: '0', placeholder: 'Cantidad' });
      const tipo = h('select', {}, h('option', { value: 'porcentaje' }, '% porcentaje'), h('option', { value: 'monto' }, '$ pesos'));
      const m = abrirModal({
        titulo: 'Descuento',
        cuerpo: h('div', {},
          h('div', { class: 'botones-grid' }, cfg.app.descuentos.map((d) =>
            h('button', { class: 'btn', type: 'button', onclick: () => aplicar({ nombre: d.nombre, tipo: d.tipo, valor: d.tipo === 'monto' ? Math.round(d.valor * 100) : d.valor }, m.cerrar) }, d.nombre))),
          h('h3', {}, 'Otro descuento'),
          h('div', { class: 'fila-form' }, otro, tipo,
            h('button', { class: 'btn primario', type: 'button', onclick: () => {
              const v = Number(otro.value);
              if (!(v > 0)) return toast('Escribe una cantidad', 'error');
              if (tipo.value === 'porcentaje' && v > 100) return toast('El porcentaje no puede pasar de 100', 'error');
              if (tipo.value === 'monto' && Math.round(v * 100) > subtotal) return toast('El descuento no puede ser mayor al subtotal', 'error');
              aplicar({ nombre: tipo.value === 'porcentaje' ? `${v} %` : money(Math.round(v * 100)), tipo: tipo.value, valor: tipo.value === 'monto' ? Math.round(v * 100) : v }, m.cerrar);
            } }, 'Aplicar'))),
        acciones: [{ texto: 'Quitar descuento', onClick: () => { carrito.descuento = null; cambio(); } }, { texto: 'Cerrar' }],
      });
    }

    // ---------- Cliente ----------
    async function elegirCliente() {
      const clientes = (await db.todos('clientes')).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      let f = '';
      const lista = h('div', { class: 'lista corta' });
      const pintar = () => lista.replaceChildren(...clientes.filter((c) => !f || norm(c.nombre + (c.telefono || '')).includes(f)).slice(0, 50).map((c) =>
        h('button', { class: 'fila-lista', type: 'button', onclick: () => { carrito.clienteId = c.id; carrito.clienteNombre = c.nombre; cambio(); m.cerrar(); } },
          h('div', {}, h('strong', {}, c.nombre), h('div', { class: 'sub' }, c.telefono || '')))));
      const m = abrirModal({
        titulo: 'Cliente',
        cuerpo: h('div', {}, h('input', { type: 'search', placeholder: 'Buscar cliente…', oninput: (e) => { f = norm(e.target.value); pintar(); } }), lista),
        acciones: [
          carrito.clienteId ? { texto: 'Quitar cliente', onClick: () => { carrito.clienteId = null; carrito.clienteNombre = ''; cambio(); } } : { texto: 'Cerrar' },
          { texto: '+ Nuevo cliente', clase: 'primario', onClick: () => { setTimeout(() => abrirFormCliente(cfg, null, (c) => { carrito.clienteId = c.id; carrito.clienteNombre = c.nombre; cambio(); })); } },
        ],
      });
      pintar();
    }

    // ---------- Cuentas abiertas (mesas / pedidos en espera) ----------
    async function guardarCuenta() {
      const nombre = await pedirValor({ titulo: 'Guardar cuenta', etiqueta: 'Nombre (mesa, cliente o nota)', tipo: 'text', valor: carrito.cuentaNombre || '', texto: 'Guardar' });
      if (nombre == null) return;
      const id = carrito.cuentaId || uid();
      await db.guardar('cuentas', { ...carrito, id, cuentaId: id, cuentaNombre: nombre.trim() || 'Sin nombre', fecha: new Date().toISOString() });
      carrito = vacio(); if (tp?.activo) carrito.tipoPedido = tp.opciones[0]?.id || null;
      cuentasN = (await db.todos('cuentas')).length;
      toast('Cuenta guardada', 'ok'); cambio();
    }
    async function abrirCuentas() {
      const cs = (await db.todos('cuentas')).sort((a, b) => b.fecha.localeCompare(a.fecha));
      const cargarCuenta = async (c, cerrar) => {
        if (carrito.lineas.length && !(await confirmar('El ticket actual se reemplazará. ¿Continuar?', { si: 'Continuar' }))) return;
        const { fecha, ...resto } = c;
        carrito = { ...vacio(), ...resto, cuentaId: c.id };
        cerrar(); cambio();
      };
      const m = abrirModal({
        titulo: 'Cuentas abiertas',
        cuerpo: cs.length ? h('div', { class: 'lista' }, cs.map((c) => {
          const tot = totalesTicket(c, cfg.app.impuestos).total;
          return h('div', { class: 'fila-lista' },
            h('button', { class: 'fila-btn', type: 'button', onclick: () => cargarCuenta(c, m.cerrar) }, h('strong', {}, c.cuentaNombre), h('div', { class: 'sub' }, `${c.lineas.length} artículo(s) · ${fmtFecha(c.fecha)}`)),
            h('strong', {}, money(tot)),
            h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Eliminar cuenta', onclick: async () => {
              if (!(await confirmar(`¿Eliminar la cuenta “${c.cuentaNombre}”?`, { si: 'Eliminar', peligro: true }))) return;
              await db.borrar('cuentas', c.id); if (carrito.cuentaId === c.id) carrito.cuentaId = null;
              cuentasN = (await db.todos('cuentas')).length; m.cerrar(); cambio(); abrirCuentas();
            } }, '🗑'));
        })) : h('p', { class: 'vacio' }, 'No hay cuentas guardadas. Agrega productos y toca “Guardar”.'),
        acciones: [{ texto: 'Cerrar' }],
      });
    }

    // ---------- Cobro ----------
    async function cobrar() {
      if (fl.pedir_cliente && !carrito.clienteId) { toast('Falta elegir el cliente', 'error'); return elegirCliente(); }
      const tot = totales();
      const metodos = cfg.app.metodos_pago;
      let pagos = [];
      const cuerpo = h('div', { class: 'cobro' });
      const resumen = h('div', { class: 'cobro-resumen' });
      const btnOk = h('button', { class: 'btn primario enorme', type: 'button', disabled: true }, 'Confirmar pago');
      const restante = () => Math.max(0, tot.total - pagos.reduce((a, p) => a + p.monto, 0));

      function pintar() {
        const efectivo = pagos.find((p) => metodos.find((m) => m.id === p.metodo)?.da_cambio);
        cuerpo.replaceChildren(
          h('div', { class: 'cobro-total' }, 'Total a cobrar', h('strong', {}, money(tot.total))),
          h('div', { class: 'botones-grid' }, metodos.map((m) => h('button', { class: 'btn', type: 'button', onclick: () => { pagos.push({ metodo: m.id, monto: restante() || 0 }); pintar(); } }, '+ ' + m.nombre))),
          ...pagos.map((p, i) => {
            const m = metodos.find((x) => x.id === p.metodo);
            const inp = h('input', { type: 'number', step: '0.01', min: '0', inputmode: 'decimal', class: 'grande', value: dePesos(p.monto), oninput: () => { p.monto = aCentavos(inp.value); resumir(); }, onchange: pintar });
            return h('div', { class: 'pago-fila' },
              h('span', {}, m?.nombre || p.metodo), inp,
              h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Quitar pago', onclick: () => { pagos.splice(i, 1); pintar(); } }, '✕'));
          }),
          efectivo ? h('div', { class: 'botones-grid' }, sugerenciasEfectivo(tot.total - (pagos.filter((x) => x !== efectivo).reduce((a, x) => a + x.monto, 0))).filter((s) => s > 0).map((s) =>
            h('button', { class: 'btn chico', type: 'button', onclick: () => { efectivo.monto = s; pintar(); } }, 'Recibí ' + money(s)))) : null,
          resumen);
        resumir();
      }
      function resumir() {
        const ev = evaluarPagos(tot.total, pagos, metodos);
        resumen.replaceChildren(
          h('div', { class: 'tot' }, h('span', {}, 'Pagado'), h('span', {}, money(ev.pagado))),
          ev.falta ? h('div', { class: 'tot grande falta' }, h('span', {}, 'Falta'), h('span', {}, money(ev.falta))) : null,
          ev.ok && ev.cambio ? h('div', { class: 'tot grande cambio' }, h('span', {}, 'Cambio'), h('span', {}, money(ev.cambio))) : null,
          !ev.ok && !ev.falta ? h('div', { class: 'tot falta' }, h('span', {}, 'El sobrante solo se puede devolver de un pago en efectivo')) : null);
        btnOk.disabled = !ev.ok;
      }

      const m = abrirModal({ titulo: 'Cobrar', cuerpo, acciones: [{ texto: 'Cancelar' }], ancho: '520px' });
      m.el.querySelector('.modal-acciones').append(btnOk);
      // Atajo: si hay efectivo, empieza con un pago en efectivo por el total
      const primero = metodos.find((x) => x.da_cambio) || metodos[0];
      if (primero) pagos.push({ metodo: primero.id, monto: tot.total });
      btnOk.onclick = async () => {
        btnOk.disabled = true;
        try {
          const venta = await registrarVenta(cfg, carrito, pagos, ctx.usuario);
          m.cerrar();
          carrito = vacio(); if (tp?.activo) carrito.tipoPedido = tp.opciones[0]?.id || null;
          await persistir();
          mostrarRecibo(venta);
          if (fl.imprimir_ticket_al_cobrar) imprimirNodo(ticketNodo(venta, cfg));
          await ctx.recargar();
        } catch (e) { toast(e.message || 'No se pudo cobrar', 'error'); btnOk.disabled = false; }
      };
      pintar();
    }

    function mostrarRecibo(venta) {
      abrirModal({
        titulo: 'Venta registrada ✅',
        cuerpo: h('div', {}, venta.cambio ? h('div', { class: 'cobro-total cambio' }, 'Cambio', h('strong', {}, money(venta.cambio))) : null, ticketNodo(venta, cfg)),
        acciones: [{ texto: '🖨 Imprimir', onClick: () => { imprimirNodo(ticketNodo(venta, cfg)); return false; } }, { texto: 'Nueva venta', clase: 'primario' }],
      });
    }

    root.replaceChildren(h('div', { class: 'venta' },
      h('section', { class: 'venta-productos' }, buscar, cabMost, chips, grid),
      panel, barraMovil));
    pintarChips(); pintarProductos(); pintarTicket();
  },
};
