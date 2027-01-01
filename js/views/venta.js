import { existenciaEn } from '../existencias.js';
import * as db from '../db.js';
import { elegirVariante } from '../variantes.js';
import { visualArticulo } from '../imagen.js';
import { totalesTicket, evaluarPagos, sugerenciasEfectivo, montoPromo } from '../calc.js';
import { registrarVenta, cobrarSaldo, guardarCotizacion, cotizacionComoRecibo, limpiarCotizaciones } from '../servicios.js';
import { reciboActual, abrirCobro } from '../cobro.js';
import { enviarTicket, pedirWhatsApp, pideEnvio } from '../venta_completa.js';
import { ticketNodo, imprimirNodo, enlacePapel, textoRebaja, verImporte } from '../ticket.js';
import { elegirClienteRecibo, abrirGraduacion, conGraduacion } from './clientes.js';
import { enlaceWhatsApp } from '../recordatorios.js';
import { esJefe, puedeVerRegistro } from '../acceso.js';
import { veRecibos, abrirRecibos, porEnviar, soloInforma } from '../servidor.js';
import { h, money, num, uid, norm, icono, toast, abrirModal, confirmar, pedirValor, aCentavos, dePesos, fmtFecha, ordenarCategorias, enBoton, esRegalable, varios } from '../util.js';

const vacio = () => ({ lineas: [], descuento: null, clienteId: null, clienteNombre: '', tipoPedido: null, nota: '', cuentaId: null, cuentaNombre: '', iva: false, plazo: null, sucursalId: null, mostrador: 1 });
let carrito = null; // el ticket en curso se conserva aunque cambies de pantalla

/** ¿El recibo en curso lleva una mica monofocal? (no lleva adición) */
export async function reciboConMonofocal() {
  carrito ??= (await db.ajuste('carrito', null)) || vacio();
  return carrito.lineas.some((l) => /monofocal/i.test(l.nombre));
}

/** Armazones y micas obligan a poner el nombre del cliente (accesorios y trabajos no). */
const CAT_CLIENTE = /armaz|mica/i;
export async function reciboRequiereCliente() {
  carrito ??= (await db.ajuste('carrito', null)) || vacio();
  const [ps, cs] = await Promise.all([db.todos('productos'), db.todos('categorias')]);
  const cat = new Map(cs.map((c) => [c.id, c.nombre]));
  const prod = new Map(ps.map((p) => [p.id, p]));
  return carrito.lineas.some((l) => { const p = prod.get(l.productoId); return l.precio > 0 && p && CAT_CLIENTE.test(cat.get(p.categoriaId) || ''); });
}
export async function nombreClienteRecibo() {
  carrito ??= (await db.ajuste('carrito', null)) || vacio();
  return carrito.clienteId ? '' : carrito.clienteNombre || '';
}

/** Pone un cliente en el recibo en curso (lo usa el botón de arriba a la derecha). */
export async function clienteDelRecibo() {
  carrito ??= (await db.ajuste('carrito', null)) || vacio();
  return carrito.clienteId || null;
}
export async function ponerClienteEnRecibo(c) {
  carrito ??= (await db.ajuste('carrito', null)) || vacio();
  carrito.clienteId = c?.id || null; carrito.clienteNombre = c?.nombre || '';
  await db.guardarAjuste('carrito', carrito);
}

export default {
  id: 'venta',
  async render(root, ctx) {
    const { cfg } = ctx;
    const { t } = cfg;
    const fl = cfg.flujos.venta;
    const tp = cfg.app.tipos_pedido;
    carrito ??= (await db.ajuste('carrito', null)) || vacio();
    const perfil = await db.ajuste('perfil', '');
    const optica = ['optica', 'mxoptica'].includes(perfil);
    await limpiarCotizaciones();
    if (tp?.activo && !carrito.tipoPedido) carrito.tipoPedido = tp.opciones[0]?.id || null;

    const [prodsTodos, categoriasSin, cuentas0] = await Promise.all([db.todos('productos'), db.todos('categorias'), db.todos('cuentas')]);
    const categorias = ordenarCategorias(categoriasSin);
    const aLaVenta = (lista) => lista.filter((p) => p.activo !== false).sort((a, b) => (a.orden ?? 1e9) - (b.orden ?? 1e9) || (a.creado || '').localeCompare(b.creado || '') || a.nombre.localeCompare(b.nombre, 'es'));
    const productos = aLaVenta(prodsTodos);
    const porId = new Map(productos.map((p) => [p.id, p]));
    const mio = (r) => puedeVerRegistro(cfg, ctx.usuario, r); // el vendedor solo ve lo de su sucursal
    const deQuien = (r) => (esJefe(cfg, ctx.usuario) ? [r.sucursal, r.empleado].filter(Boolean).map((x) => ' · ' + x).join('') : '');
    let cuentasN = cuentas0.filter((c) => c.tipo !== 'ticket' && mio(c)).length; // cotizaciones y cuentas guardadas
    let ticketsN = cuentas0.filter((c) => c.tipo === 'ticket').length; // otros tickets en espera
    const vista = localStorage.getItem('interactia_vista') || cfg.ui.venta?.vista_mostrador || 'filas'; // filas | cuadros | todo
    let catSel = vista === 'todo' ? '' : null; // null = pantalla de categorías
    let q = '';
    let edicion = false;
    const banner = h('div', { class: 'banner-edicion', hidden: true });
    let filtro = null; // {eje, valor}: opción elegida dentro de una categoría (ej. Línea → Económica)

    /** Orden fijo del recibo: Armazón, Tipo de mica, Material, Tratamientos, Alto índice, Accesorios, Trabajos. */
    function rangoLinea(l) {
      const p = porId.get(l.productoId), cat = categorias.find((c) => c.id === p?.categoriaId)?.nombre || '', g = p?.grupo || '';
      const t = `${cat} ${g} ${p ? '' : l.nombre}`;
      if (/armaz/i.test(t)) return 0;
      if (/mica|material|tratamiento|alto|índice|indice|tipo/i.test(t)) {
        if (/tratamiento/i.test(g)) return 3;
        if (/alto|índice|indice/i.test(g)) return 4;
        if (/material/i.test(g)) return 2;
        return 1;
      }
      if (/accesor/i.test(t)) return 5;
      if (/trabajo/i.test(t)) return 6;
      return 7;
    }
    function ordenarLineas() {
      if (!optica) return;
      for (const l of carrito.lineas) l.orden = rangoLinea(l);
      carrito.lineas.sort((a, b) => a.orden - b.orden); // estable: dentro de cada rango conserva el orden en que se agregaron
    }
    const persistir = () => { ordenarLineas(); return db.guardarAjuste('carrito', carrito); };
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
        else cabMost.replaceChildren(h('button', { class: 'btn volver', type: 'button', onclick: () => { catSel = null; filtro = null; buscar.value = ''; q = ''; pintarProductos(); } }, '← Mostrador'),
          h('strong', {}, q ? 'Resultados' : [cats.find((c) => c.id === catSel)?.nombre || '', filtro?.eje, filtro?.valor, filtro?.regalo ? '🎁 de regalo' : ''].filter(Boolean).join(' · ')));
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
        // Ya elegido con su descuento: precio normal tachado y lo que se cobra
        const suyas = carrito.lineas.filter((l) => l.productoId === p.id), promo = suyas.length && suyas.every((l) => l.promo && !l.regalo) ? suyas[0].promo : 0;
        return h('button', { type: 'button', class: 'prod' + (enCarrito(p.id) ? ' elegido' : ''), style: { '--c': p.color || cat?.color || '#8b95a5' }, onclick: () => alternar(p) },
          visualArticulo(p, 44),
          h('span', { class: 'prod-nombre' }, p.nombre, p.variante ? h('small', { class: 'prod-sub' }, p.variante) : null),
          h('span', { class: 'prod-precio' }, promo ? verImporte({ promo }, suyas[0].precio) : precio),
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
      const ver = (valor, eje) => {
        const abrir = (regalo) => { catSel = c.id; filtro = { eje: eje.nombre, valor, ejes, regalo }; m.cerrar(); pintarProductos(); };
        const conRegalo = productos.find((p) => p.categoriaId === c.id && p.activo !== false && enBoton(p, ejes, eje.nombre) && (!valor || p.ejes?.[eje.nombre] === valor) && esRegalable(p, c));
        if (!conRegalo) return abrir(undefined);
        cuerpo.replaceChildren(preguntaRegalo(conRegalo.nombre, abrir));
      };
      const cuerpo = h('div', { class: 'opciones-cat' });
      const paso1 = () => cuerpo.replaceChildren(h('div', { class: 'tabs-eje' }, ejes.map((e) => h('button', { type: 'button', class: 'tab-eje', onclick: () => (e.valores.length ? paso2(e) : ver('', e)) }, e.nombre))));
      const paso2 = (e) => cuerpo.replaceChildren(
        h('div', { class: 'tabs-eje' }, ejes.map((x) => h('button', { type: 'button', class: 'tab-eje' + (x === e ? ' on' : ''), onclick: () => (x.valores.length ? paso2(x) : ver('', x)) }, x.nombre))),
        h('div', { class: 'lista-opciones' }, e.valores.map((v) => h('button', { type: 'button', class: 'opcion', onclick: () => ver(v, e) }, v, h('span', { class: 'flecha', 'aria-hidden': 'true' }, '›'))),
          h('button', { type: 'button', class: 'opcion suave', onclick: () => ver('', e) }, 'Ver todos')));
      const m = abrirModal({ titulo: c.nombre, cuerpo });
      paso1();
    }

    // Misma pinta que los botones Línea / Marca: la pregunta y dos botones
    function preguntaRegalo(nombre, responder) {
      return h('div', {}, h('p', { class: 'pregunta-regalo' }, `¿${nombre} de regalo?`), h('div', { class: 'tabs-eje' },
        h('button', { type: 'button', class: 'tab-eje', onclick: () => responder(true) }, 'Sí'),
        h('button', { type: 'button', class: 'tab-eje', onclick: () => responder(false) }, 'No')));
    }
    const preguntarRegalo = (nombre) => new Promise((ok) => {
      const m = abrirModal({ titulo: 'Regalo', cuerpo: preguntaRegalo(nombre, (si) => { m.cerrar(); ok(si); }) });
      m.el.addEventListener('click', (e) => { if (e.target === m.el || e.target.closest('[aria-label="Cerrar"]')) ok(null); });
    });
    const regalable = (p) => esRegalable(p, categorias.find((c) => c.id === p.categoriaId));
    /** Lo que ya se contestó al entrar por Línea (undefined = todavía no se pregunta). */
    const respuestaRegalo = (p) => (!q && p.categoriaId === catSel ? filtro?.regalo : undefined);

    // Un toque agrega el artículo; otro toque sobre uno ya elegido lo quita del ticket.
    // Cuando vienes de "Recibo actual" (modo edición) elegir otro cambia el anterior en lugar de sumarlo
    // (armazón, tipo de mica y material; los tratamientos sí se pueden combinar).
    function alternar(p) {
      const puesta = carrito.lineas.find((l) => l.productoId === p.id), r = respuestaRegalo(p);
      if (puesta && r !== undefined && regalable(p) && !!puesta.regalo !== r) { if (r) puesta.regalo = true; else delete puesta.regalo; cambio(); return; }
      // Corrigiendo el recibo: tocar el mismo artículo deja poner o quitar su descuento
      if (edicion && puesta && conPromo(p) && !puesta.regalo) { ofrecerDescuento(p, puesta.precio, puesta.promo).then((x) => { if (x === null) return; if (x) puesta.promo = x; else delete puesta.promo; cambio(); }); return; }
      if (enCarrito(p.id)) { carrito.lineas = carrito.lineas.filter((l) => l.productoId !== p.id); cambio(); return; }
      if (edicion && !/tratamiento/i.test(p.grupo || '')) {
        carrito.lineas = carrito.lineas.filter((l) => { const o = porId.get(l.productoId); return !(o && o.id !== p.id && o.categoriaId === p.categoriaId && (o.grupo || '') === (p.grupo || '')); });
      }
      return agregar(p);
    }
    // Tocar un artículo en "Recibo actual": se abre su categoría en el Mostrador para cambiarlo.
    function editarArticulo(l, cerrarRecibo, volver) {
      const p = porId.get(l.productoId);
      if (!p?.categoriaId) { cerrarRecibo?.(); return editarLinea(l, () => reciboActual(api)); }
      cerrarRecibo?.();
      const cat = categorias.find((c) => c.id === p.categoriaId);
      catSel = p.categoriaId; q = ''; buscar.value = ''; filtro = null;
      const eje = (cat?.ejes || []).find((e) => p.ejes?.[e.nombre]);
      if (eje) filtro = { eje: eje.nombre, valor: p.ejes[eje.nombre], ejes: cat.ejes };
      edicion = true; root.firstChild.classList.remove('ver-ticket');
      pintarChips(); pintarProductos(); pintarBanner();
    }
    function pintarBanner() {
      banner.hidden = !edicion;
      banner.replaceChildren(h('span', {}, '✏️ Editando el recibo: elige el artículo nuevo'),
        h('button', { class: 'btn chico primario', type: 'button', onclick: () => { edicion = false; pintarBanner(); reciboActual(api); } }, 'Listo, ver recibo'));
    }
    // Descuento propio del artículo (se pone en Catálogo): el vendedor decide si lo da. Sin marcar la casilla se cobra el precio normal.
    const conPromo = (p) => p?.descuento > 0;
    const casillaPromo = (pct, marcada, alCambiar) => {
      const c = h('input', { type: 'checkbox', checked: marcada, onchange: () => alCambiar?.() });
      return { c, el: h('label', { class: 'campo campo-check promo-casilla' }, c, h('span', {}, `Aplicar ${pct} % de descuento`)) };
    };
    const ofrecerDescuento = (p, precio, actual = 0) => new Promise((ok) => {
      const pct = p.descuento, baja = montoPromo({ promo: pct }, precio), total = h('strong', {});
      const pintar = () => { total.textContent = money(cas.c.checked ? precio - baja : precio); }, cas = casillaPromo(pct, !!actual, pintar); pintar();
      const m = abrirModal({ titulo: p.nombre, cuerpo: h('div', { class: 'promo' },
        h('p', { class: 'promo-msg' }, `🏷️ Tiene ${pct} % de descuento`),
        h('div', { class: 'tot' }, h('span', {}, 'Precio normal'), h('span', {}, money(precio))),
        h('div', { class: 'tot' }, h('span', {}, 'Con descuento'), h('span', {}, `${money(precio - baja)} (ahorra ${money(baja)})`)),
        cas.el, h('div', { class: 'tot grande' }, h('span', {}, 'Se cobra'), total)),
      acciones: [{ texto: 'Cancelar', onClick: () => ok(null) }, { texto: actual || enCarrito(p.id) ? 'Guardar' : 'Agregar', clase: 'primario', onClick: () => ok(cas.c.checked ? pct : 0) }] });
      m.el.addEventListener('click', (e) => { if (e.target === m.el || e.target.closest('[aria-label="Cerrar"]')) ok(null); });
    });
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
      let regalo = false;
      if (regalable(p)) {
        regalo = respuestaRegalo(p) ?? await preguntarRegalo(p.nombre);
        if (regalo === null) return; // cerró la ventana: no se agrega
      }
      const promo = regalo || !conPromo(p) || !precio ? 0 : await ofrecerDescuento(p, precio);
      if (promo === null) return; // cerró la ventana: no se agrega
      const ya = !p.precioAbierto && p.vendidoPor !== 'peso' && carrito.lineas.find((l) => l.productoId === p.id && !l.nota && l.precio === precio && !!l.regalo === regalo && (l.promo || 0) === promo && l.nombre === p.nombre + sufijo);
      if (ya) ya.cantidad += cantidad;
      else carrito.lineas.push({ id: uid(), productoId: p.id, nombre: p.nombre + sufijo, cantidad, precio, costo: p.costo || 0, vendidoPor: p.vendidoPor || 'pieza', gravable: !!p.impuesto, conCantidad: !!p.conCantidad, nota: '', ...(regalo ? { regalo: true } : {}), ...(promo ? { promo } : {}) });
      cambio();
    }
    function revisarExistencia(p, extra) {
      if (!p.seguirInventario) return true;
      const hay = existenciaEn(p, cfg.app.sucursales.find((s) => s.id === carrito.sucursalId)?.nombre);
      const total = enCarrito(p.id) + extra;
      if (total <= hay) return true;
      if (fl.vender_sin_existencia === false) { toast(`Solo hay ${num(hay)} de ${p.nombre}`, 'error'); return false; }
      toast(`Ojo: solo hay ${num(hay)} de ${p.nombre} en inventario`, 'aviso');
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

    // Cotización abierta en el ticket: se avisa y se ofrece Guardar o Cerrar
    let cotBase = null;
    const llaveCot = () => JSON.stringify([carrito.lineas.map((l) => [l.productoId, l.nombre, l.cantidad, l.precio, !!l.regalo, l.promo || 0]), carrito.descuento, carrito.iva, carrito.clienteId, carrito.plazo]);
    const marcarCotAbierta = () => { cotBase = { id: carrito.cuentaId, llave: llaveCot() }; };
    async function cerrarCotizacion() {
      const sinCambios = cotBase && cotBase.id === carrito.cuentaId && cotBase.llave === llaveCot();
      if (!sinCambios && !(await confirmar('Si hiciste cambios y no los guardaste, se pierden. La cotización sigue guardada como estaba. ¿Cerrarla?', { si: 'Cerrar sin guardar' }))) return;
      carrito = nuevoCarrito(carrito.mostrador); cotBase = null; cambio(); pintarPend();
      toast('Cotización cerrada: sigue guardada en Cotizaciones', 'ok');
    }
    function pintarTicket() {
      const tot = totales();
      const n = carrito.lineas.filter((l) => l.precio > 0).reduce((a, l) => a + (l.vendidoPor === 'peso' ? 1 : l.cantidad), 0);
      barraMovil.replaceChildren(h('span', {}, `🧾 Mostrador ${carrito.mostrador || 1} (${num(n)})`), h('strong', {}, money(tot.total)));
      barraMovil.hidden = n === 0;
      const cab = h('div', { class: 'tk-cab' + (carrito.clienteNombre ? ' con-cliente' : '') },
        h('button', { class: 'btn volver ocultar-escritorio', type: 'button', onclick: () => root.firstChild.classList.remove('ver-ticket') }, '← Productos'),
        h('button', { class: 'btn chico tk-cliente', type: 'button', onclick: elegirCliente }, carrito.clienteNombre ? '👤 ' + carrito.clienteNombre : '👤 Cliente'),
        tp?.activo ? h('select', { 'aria-label': 'Tipo de pedido', onchange: (e) => { carrito.tipoPedido = e.target.value; persistir(); } },
          tp.opciones.map((o) => h('option', { value: o.id, selected: carrito.tipoPedido === o.id }, o.nombre))) : null);
      const lineas = h('div', { class: 'tk-lineas' }, carrito.lineas.length ? carrito.lineas.map((l, i) => {
        if (l.precio <= 0) return null; // los artículos en $0 (ej. CR-W) son referencia interna: no salen en el ticket
        const s = tot.lineas[i].subtotal;
        const fila = h('div', { class: 'tk-l' },
          h('div', { class: 'tk-l-info', onclick: () => editarLinea(l) },
            h('strong', {}, l.nombre), h('div', { class: 'sub' }, `${num(l.cantidad)}${l.vendidoPor === 'peso' ? ' kg/l' : ''} × ${money(l.precio)}`),
            textoRebaja(l, s),
            l.nota ? h('div', { class: 'sub nota' }, '↳ ' + l.nota) : null),
          l.vendidoPor === 'peso' || !l.conCantidad ? null : h('div', { class: 'cant' },
            h('button', { type: 'button', 'aria-label': 'Quitar uno', onclick: () => cantidad(l, -1) }, '−'),
            h('span', {}, num(l.cantidad)),
            h('button', { type: 'button', 'aria-label': 'Agregar uno', onclick: () => cantidad(l, +1) }, '+')),
          h('strong', { class: 'tk-l-total' }, verImporte(l, s)));
        return deslizable(fila, () => { carrito.lineas = carrito.lineas.filter((x) => x !== l); cambio(); });
      }) : [h('p', { class: 'vacio' }, 'Toca un producto para agregarlo.')]);

      const filas = [h('div', { class: 'tot' }, h('span', {}, 'Subtotal'), h('span', {}, money(tot.subtotal - tot.regalos)))];
      if (tot.descuento - tot.regalos) filas.push(h('div', { class: 'tot' }, h('span', {}, 'Descuento' + (carrito.descuento?.nombre ? ` (${carrito.descuento.nombre})` : '')), h('span', {}, '−' + money(tot.descuento - tot.regalos))));
      const iva = (cfg.app.impuestos || []).find((i) => i.activo !== false);
      if (iva) filas.push(h('label', { class: 'tot sub tot-iva' },
        h('span', {}, h('input', { type: 'checkbox', checked: !!carrito.iva, onchange: (e) => { carrito.iva = e.target.checked; cambio(); } }), ` ${iva.nombre} ${iva.tasa}%`),
        h('span', {}, carrito.iva ? '+' + money(tot.impuestoAgregado) : money(0))));
      filas.push(h('div', { class: 'tot grande' }, h('span', {}, 'Total'), h('span', {}, money(tot.total))));

      const vacioTk = !carrito.lineas.length;
      const acc = h('div', { class: 'tk-acc' },
        fl.permitir_descuento ? h('button', { class: 'btn', type: 'button', disabled: vacioTk, onclick: elegirDescuento }, '％ Descuento') : null,
        optica ? h('button', { class: 'btn', type: 'button', onclick: abrirCuentas }, `🧾 Cotizaciones${cuentasN ? ` (${cuentasN})` : ''}`)
          : fl.permitir_cuentas_abiertas ? h('button', { class: 'btn', type: 'button', onclick: abrirCuentas }, `📋 Cuentas${cuentasN ? ` (${cuentasN})` : ''}`) : null,
        optica ? h('button', { class: 'btn', type: 'button', onclick: abrirTickets }, `🎫 Mostrador ${carrito.mostrador || 1}${ticketsN ? ` (de ${ticketsN + 1})` : ''}`)
          : fl.permitir_cuentas_abiertas ? h('button', { class: 'btn', type: 'button', disabled: vacioTk, onclick: guardarCuenta }, '💾 Guardar') : null,
        h('button', { class: 'btn', type: 'button', disabled: vacioTk && !carrito.cuentaId, onclick: vaciar }, '🗑 Vaciar'));
      const bannerCot = carrito.folioCot && carrito.cuentaId ? h('div', { class: 'banner-cot' },
        h('div', {}, h('strong', {}, `🧾 Cotización C${carrito.folioCot} abierta`), h('div', { class: 'sub' }, 'Para conservar los cambios toca Guardar cotización.')),
        h('div', { class: 'banner-cot-bt' },
          h('button', { class: 'btn primario chico', type: 'button', onclick: guardarComoCotizacion }, '💾 Guardar cotización'),
          h('button', { class: 'btn chico', type: 'button', onclick: cerrarCotizacion }, 'Cerrar'))) : null;
      panel.replaceChildren(cab, bannerCot, lineas, h('div', { class: 'tk-pie' }, filas, acc,
        h('button', { class: 'btn primario enorme', type: 'button', disabled: vacioTk, onclick: cobrar }, `${t('venta.cobrar', 'Cobrar')} ${money(tot.total)}`)));
    }

    function cantidad(l, d) {
      const p = porId.get(l.productoId);
      if (d > 0 && p && !revisarExistencia(p, d)) return;
      l.cantidad += d;
      if (l.cantidad <= 0) carrito.lineas = carrito.lineas.filter((x) => x !== l);
      cambio();
    }

    function editarLinea(l, despues) {
      const cant = h('input', { type: 'number', step: 'any', min: '0', value: l.cantidad, class: 'grande' });
      const precio = h('input', { type: 'number', step: '0.01', value: dePesos(l.precio) });
      const nota = h('input', { type: 'text', value: l.nota || '', placeholder: optica ? 'Ej. color, de pasta o de metal…' : ['taqueria', 'cafeteria', 'restaurante'].includes(perfil) ? 'Ej. sin cebolla, bien cocido…' : 'Ej. color, tamaño u otro detalle…' });
      const abierto = porId.get(l.productoId)?.precioAbierto, pct = l.regalo ? 0 : l.promo || porId.get(l.productoId)?.descuento || 0, promo = pct > 0 ? casillaPromo(pct, !!l.promo) : null;
      abrirModal({
        titulo: l.nombre,
        cuerpo: h('div', { class: 'formulario' },
          h('label', { class: 'campo' }, h('span', {}, 'Cantidad'), cant),
          abierto ? h('label', { class: 'campo' }, h('span', {}, 'Precio ($)'), precio) : null,
          promo?.el,
          fl.permitir_notas_en_linea ? h('label', { class: 'campo' }, h('span', {}, 'Nota'), nota) : null),
        acciones: [
          { texto: 'Quitar del ticket', clase: 'peligro', onClick: () => { carrito.lineas = carrito.lineas.filter((x) => x !== l); cambio(); despues?.(); } },
          { texto: 'Guardar', clase: 'primario', onClick: () => {
            const c = Number(cant.value);
            if (!(c > 0)) { toast('La cantidad debe ser mayor a cero', 'error'); return false; }
            l.cantidad = c; l.nota = nota.value.trim();
            if (abierto) l.precio = aCentavos(precio.value);
            if (promo?.c.checked) l.promo = pct; else delete l.promo;
            cambio(); despues?.();
          } },
        ],
      });
    }

    async function vaciar() {
      if (carrito.lineas.length && !(await confirmar('¿Vaciar el ticket actual?', { si: 'Vaciar', peligro: true }))) return;
      carrito = nuevoCarrito(carrito.mostrador);
      cambio();
    }

    // ---------- Descuento ----------
    function elegirDescuento() {
      const subtotal = totales().subtotal - totales().regalos; // los regalos no entran en el descuento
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
      elegirClienteRecibo(cfg, {
        actualId: carrito.clienteId, actualNombre: carrito.clienteId ? '' : carrito.clienteNombre, permitirMostrador: optica && !(await reciboRequiereCliente()), sinAdicion: carrito.lineas.some((l) => /monofocal/i.test(l.nombre)),
        alPoner: (c) => { carrito.clienteId = c.id || null; carrito.clienteNombre = c.nombre; cambio(); },
        alQuitar: () => { carrito.clienteId = null; carrito.clienteNombre = ''; cambio(); },
      });
    }

    // ---------- Cuentas abiertas (mesas / pedidos en espera) ----------
    async function guardarCuenta() {
      const nombre = await pedirValor({ titulo: 'Guardar cuenta', etiqueta: 'Nombre (mesa, cliente o nota)', tipo: 'text', valor: carrito.cuentaNombre || '', texto: 'Guardar' });
      if (nombre == null) return;
      const id = carrito.cuentaId || uid();
      await db.guardar('cuentas', { ...carrito, id, cuentaId: id, cuentaNombre: nombre.trim() || 'Sin nombre', fecha: new Date().toISOString() });
      carrito = nuevoCarrito(carrito.mostrador);
      await refrescarCuentas();
      toast('Cuenta guardada', 'ok'); cambio();
    }
    const refrescarCuentas = async () => {
      const todas = await db.todos('cuentas');
      cuentasN = todas.filter((c) => c.tipo !== 'ticket' && mio(c)).length; ticketsN = todas.filter((c) => c.tipo === 'ticket').length;
    };
    const nuevoCarrito = (n = 1) => { const c = vacio(); c.mostrador = n || 1; if (tp?.activo) c.tipoPedido = tp.opciones[0]?.id || null; return c; };
    /** Guarda el ticket en curso como "ticket en espera" (otra venta al mismo tiempo). */
    async function aparcarActual(forzar = false) {
      if (!forzar && !carrito.lineas.length && !carrito.clienteId) return;
      const id = carrito.ticketId || uid();
      await db.guardar('cuentas', { ...carrito, id, ticketId: id, tipo: 'ticket', cuentaNombre: carrito.clienteNombre || 'Sin cliente', fecha: new Date().toISOString() });
    }
    const quitarMarcas = (c) => { const { fecha, ticketId, tipo, ...resto } = c; return resto; };

    async function abrirCuentas() {
      const cs = (await db.todos('cuentas')).filter((c) => c.tipo !== 'ticket' && mio(c)).sort((a, b) => b.fecha.localeCompare(a.fecha));
      // El título es el nombre actual del cliente (si se corrige o se agrega después, se actualiza solo)
      const clientesPor = new Map((await db.todos('clientes')).map((x) => [x.id, x.nombre]));
      const tituloDe = (c) => clientesPor.get(c.clienteId) || c.clienteNombre || (c.tipo === 'cotizacion' ? 'Sin nombre de cliente' : c.cuentaNombre);
      const cargarCuenta = async (c, cerrar) => {
        if (optica) await aparcarActual();
        else if (carrito.lineas.length && !(await confirmar('El ticket actual se reemplazará. ¿Continuar?', { si: 'Continuar' }))) return;
        const { fecha, ...resto } = c;
        carrito = { ...vacio(), ...resto, cuentaId: c.id, ticketId: undefined, mostrador: carrito.mostrador || 1 }; marcarCotAbierta();
        await refrescarCuentas(); cerrar(); cambio(); pintarPend();
        root.firstChild.classList.add('ver-ticket'); // en el celular abre el ticket con la cotización
      };
      const m = abrirModal({
        titulo: optica ? 'Cotizaciones' : 'Cuentas abiertas',
        cuerpo: cs.length ? h('div', { class: 'lista' }, cs.map((c) => {
          const tot = totalesTicket(c, cfg.app.impuestos).total;
          return h('div', { class: 'fila-lista' },
            h('button', { class: 'fila-btn', type: 'button', onclick: () => cargarCuenta(c, m.cerrar) }, h('strong', {}, tituloDe(c)), h('div', { class: 'sub' }, `${varios(c.lineas.length, 'artículo')} · ${fmtFecha(c.fecha)}${c.tipo === 'cotizacion' ? ' · vigencia hasta ' + new Date(c.venceVigencia).toLocaleDateString('es-MX') : ''}${deQuien(c)}`)),
            h('strong', {}, money(tot)),
            h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Eliminar', onclick: async () => {
              if (!(await confirmar(`¿Eliminar “${tituloDe(c)}”?`, { si: 'Eliminar', peligro: true }))) return;
              await db.borrar('cuentas', c.id); if (carrito.cuentaId === c.id) carrito.cuentaId = null;
              await refrescarCuentas(); m.cerrar(); cambio(); pintarPend(); abrirCuentas();
            } }, '🗑'));
        })) : h('p', { class: 'vacio' }, optica ? 'Todavía no hay cotizaciones. Arma un ticket y toca “Guardar ticket como cotización”.' : 'No hay cuentas guardadas. Agrega productos y toca “Guardar”.'),
        acciones: [{ texto: 'Cerrar' }, optica ? { texto: 'Guardar ticket como cotización', clase: 'primario', onClick: () => { if (!carrito.lineas.some((l) => l.precio > 0)) { toast('Agrega al menos un artículo con precio', 'error'); return false; } guardarComoCotizacion(); } } : null].filter(Boolean),
      });
    }

    // ---------- Tickets simultáneos (varios clientes a la vez) ----------
    async function abrirTickets() {
      const otros = (await db.todos('cuentas')).filter((c) => c.tipo === 'ticket').sort((a, b) => (a.mostrador || 0) - (b.mostrador || 0));
      const activar = async (c, cerrar) => {
        await aparcarActual();
        await db.borrar('cuentas', c.id);
        carrito = { ...vacio(), ...quitarMarcas(c) };
        await refrescarCuentas(); cerrar(); cambio();
      };
      const resumen = (c) => `${c.cuentaNombre || 'Sin cliente'} · ${varios(c.lineas.filter((l) => l.precio > 0).length, 'artículo')}`;
      const filas = [{ n: carrito.mostrador || 1, actual: true }, ...otros.map((c) => ({ n: c.mostrador || 1, c }))].sort((a, b) => a.n - b.n);
      const m = abrirModal({
        titulo: 'Mostradores adicionales',
        cuerpo: h('div', { class: 'lista' }, filas.map(({ n, actual, c }) => actual
          ? h('div', { class: 'fila-lista actual' }, h('div', { class: 'fila-btn' }, h('strong', {}, `Mostrador ${n} · en pantalla`), h('div', { class: 'sub' }, resumen({ cuentaNombre: carrito.clienteNombre, lineas: carrito.lineas }))), h('strong', {}, money(totales().total)))
          : h('div', { class: 'fila-lista' },
            h('button', { class: 'fila-btn', type: 'button', onclick: () => activar(c, m.cerrar) }, h('strong', {}, `Mostrador ${n}`), h('div', { class: 'sub' }, resumen(c))),
            h('strong', {}, money(totalesTicket(c, cfg.app.impuestos).total)),
            h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Eliminar mostrador', onclick: async () => {
              if (!(await confirmar(`¿Eliminar el Mostrador ${n}?`, { si: 'Eliminar', peligro: true }))) return;
              await db.borrar('cuentas', c.id); await refrescarCuentas(); m.cerrar(); cambio(); abrirTickets();
            } }, '🗑')))),
        acciones: [{ texto: 'Cerrar' }, { texto: '+ Más mostrador', clase: 'primario', onClick: async () => {
          await aparcarActual(true); await refrescarCuentas();
          const usados = new Set([(carrito.mostrador || 1), ...(await db.todos('cuentas')).filter((c) => c.tipo === 'ticket').map((c) => c.mostrador || 1)]);
          let n = 1; while (usados.has(n)) n++;
          carrito = nuevoCarrito(); carrito.mostrador = n; cambio();
        } }],
      });
    }

    // ---------- Cotizaciones y anticipos a la vista (abajo del mostrador) ----------
    const pend = h('div', { class: 'pend' });
    async function pintarPend() {
      if (!optica) return;
      const [cs, vs] = await Promise.all([db.todos('cuentas'), db.todos('ventas')]);
      const nc = cs.filter((c) => c.tipo === 'cotizacion' && mio(c)).length, na = vs.filter((v) => v.estado === 'pendiente' && mio(v)).length;
      pend.replaceChildren(
        h('button', { class: 'btn pend-btn ant', type: 'button', onclick: abrirAnticipos }, 'Anticipos', h('span', { class: 'pend-n' }, String(na))),
        h('button', { class: 'btn pend-btn cot', type: 'button', onclick: abrirCotizaciones }, 'Cotizaciones', h('span', { class: 'pend-n' }, String(nc))),
        ...(veRecibos(cfg, ctx.usuario) && porEnviar.length ? [h('button', { class: 'btn pend-btn enviar', type: 'button', 'aria-label': `Recibos ${soloInforma() ? 'no enviados' : 'por enviar'}: ${porEnviar.length}`, onclick: () => abrirRecibos(cfg) }, soloInforma() ? 'No enviado' : 'Enviar', h('span', { class: 'pend-n' }, String(porEnviar.length)))] : []));
    }
    // Precio o artículo nuevo desde otro celular: se refresca aquí mismo, sin perder la categoría ni lo del recibo
    const alLlegarDatos = async () => {
      if (!grid.isConnected) { removeEventListener('datos-compartidos', alLlegarDatos); return; }
      const [ps, cs] = await Promise.all([db.todos('productos'), db.todos('categorias')]);
      productos.splice(0, productos.length, ...aLaVenta(ps)); categorias.splice(0, categorias.length, ...ordenarCategorias(cs));
      porId.clear(); for (const p of productos) porId.set(p.id, p);
      if (catSel && catSel !== '_sin' && !categorias.some((c) => c.id === catSel)) { catSel = null; filtro = null; }
      pintarChips(); pintarProductos(); await refrescarCuentas(); pintarPend();
    };
    addEventListener('datos-compartidos', alLlegarDatos);
    const alCambiarRecibos = () => { if (pend.isConnected) pintarPend(); else removeEventListener('recibos-por-enviar', alCambiarRecibos); };
    setTimeout(() => addEventListener('recibos-por-enviar', alCambiarRecibos), 0);
    /** Anticipos en filas: primero el pago programado más próximo. */
    async function abrirAnticipos() {
      const ants = (await db.todos('ventas')).filter((v) => v.estado === 'pendiente' && mio(v))
        .sort((a, b) => (a.programado?.fecha || '9999').localeCompare(b.programado?.fecha || '9999') || a.fecha.localeCompare(b.fecha));
      const m = abrirModal({
        titulo: 'Anticipos',
        cuerpo: ants.length ? h('div', { class: 'lista' }, ants.map((v) => {
          const lista = (v.programados?.length ? v.programados : v.programado ? [v.programado] : []).filter((x) => x.fecha);
          const prox = lista.slice().sort((a, b) => a.fecha.localeCompare(b.fecha))[0] || null;
          return h('div', { class: 'fila-lista' },
            h('button', { class: 'fila-btn', type: 'button', onclick: () => { m.cerrar(); abrirAnticipo(v); } },
              h('strong', {}, v.clienteNombre || `Recibo #${v.folio}`),
              h('div', { class: 'sub' }, prox ? `Próximo pago: ${prox.fecha.split('-').reverse().join('/')}${lista.length > 1 ? ` (${lista.length} pagos)` : ''}` : 'Sin fecha de pago', deQuien(v))),
            h('strong', {}, 'Debe ' + money(v.saldo)),
            !esJefe(cfg, ctx.usuario) ? null : h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': 'Avisar al cliente por WhatsApp', title: 'Avisar al cliente por WhatsApp', onclick: async () => window.open(await enlaceWhatsApp(cfg, v, prox), '_blank', 'noopener') }, '💬'));
        })) : h('p', { class: 'vacio' }, 'No hay anticipos pendientes.'),
        acciones: [{ texto: 'Cerrar' }],
      });
    }
    async function abrirCotizaciones() { await abrirCuentas(); }
    async function cargarCotizacion(c) {
      await aparcarActual();
      carrito = { ...vacio(), ...quitarMarcas(c), cuentaId: c.id, mostrador: carrito.mostrador || 1 }; marcarCotAbierta();
      await refrescarCuentas(); cambio(); pintarPend();
      root.firstChild.classList.add('ver-ticket');
      toast(`Cotización C${c.folioCot} en el ticket`, 'ok');
    }
    /** Carga el anticipo en el ticket: se ve el recibo completo, se puede agregar algo y cobrar el saldo. */
    async function abrirAnticipo(v) {
      await aparcarActual();
      const pagado = v.pagos.reduce((a, p) => a + p.monto, 0);
      carrito = { ...vacio(), mostrador: carrito.mostrador || 1, anticipoId: v.id, anticipoFolio: v.folio, anticipoPagado: pagado,
        clienteId: v.clienteId || null, clienteNombre: v.clienteNombre || '', sucursalId: carrito.sucursalId || null,
        iva: (v.impuestos || []).some((i) => i.monto > 0), anticipoRecargo: v.recargo || 0,
        descuento: v.descuentoInfo ? { ...v.descuentoInfo } : null, tipoPedido: v.tipoPedido || null, nota: v.nota || '',
        lineas: v.lineas.map((l) => ({ id: uid(), productoId: l.productoId, nombre: l.nombre, cantidad: l.cantidad, precio: l.precio, costo: l.costo || 0, vendidoPor: l.vendidoPor || 'pieza', gravable: true, conCantidad: false, nota: l.nota || '', ...(l.regalo ? { regalo: true } : {}), ...(l.promo ? { promo: l.promo } : {}) })) };
      await refrescarCuentas(); cambio(); pintarPend();
      reciboActual(api);
    }

    // ---------- Cobro ----------
    const api = {
      cfg, ctx, carrito: () => carrito, totales, persistir, cambio, elegirCliente, editarLinea, editarArticulo,
      cotizacion: () => guardarComoCotizacion(),
      async registrar(pagos, extra) {
        ordenarLineas();
        const venta = carrito.anticipoId ? await cobrarSaldo(cfg, carrito.anticipoId, pagos, carrito) : await registrarVenta(cfg, carrito, pagos, ctx.usuario, extra);
        carrito = nuevoCarrito(carrito.mostrador);
        await persistir(); await refrescarCuentas(); pintarPend();
        mostrarRecibo(venta);
        if (fl.imprimir_ticket_al_cobrar) imprimirNodo(ticketNodo(venta, cfg), esJefe(cfg, ctx.usuario));
        await ctx.recargar();
        return venta;
      },
    };
    async function falta_cliente() {
      if (!optica || carrito.clienteId || !(await reciboRequiereCliente())) return false;
      elegirCliente(); return true;
    }
    /** Con un tipo de mica (monofocal, bifocal, progresivo…) la graduación es obligatoria. */
    const esTipoMica = (l) => l.precio > 0 && (/tipo de mica/i.test(porId.get(l.productoId)?.grupo || '') || /^(monofocal|bifocal|progresivo)/i.test(l.nombre));
    const tieneGrad = (g) => ['od', 'oi'].some((o) => g?.[o] && (g[o].esf != null || g[o].cil != null));
    async function falta_graduacion(siguiente) {
      if (!optica || carrito.anticipoId || !carrito.lineas.some(esTipoMica) || !carrito.clienteId) return false;
      const c = await db.obtener('clientes', carrito.clienteId);
      if (!c || tieneGrad(c.graduacion)) return false;
      const sinAdicion = carrito.lineas.some((l) => /monofocal/i.test(l.nombre));
      const pedir = () => abrirGraduacion(cfg, c.nombre, c.graduacion || null, async (g, privacidad) => {
        if (!tieneGrad(g)) { toast('Captura al menos esfera o cilindro de un ojo', 'error'); return setTimeout(pedir, 50); }
        await db.guardar('clientes', { ...c, ...conGraduacion(c, g), ...(privacidad || c.privacidad ? { privacidad } : {}) }); toast('Graduación guardada', 'ok'); siguiente?.();
      }, { sinAdicion, privacidad: c.privacidad || null });
      pedir();
      return true;
    }
    async function cobrar() {
      if (edicion) { edicion = false; pintarBanner(); }
      if (await falta_cliente()) return;
      if (await falta_graduacion(cobrar)) return;
      if (fl.pedir_cliente && !carrito.clienteId) { toast('Falta elegir el cliente', 'error'); return elegirCliente(); }
      if (!carrito.lineas.some((l) => l.precio > 0)) { toast('Agrega al menos un artículo con precio', 'error'); return; }
      if (optica) return reciboActual(api);
      abrirCobro({ cfg, total: totales().total, permitirAnticipo: false, alRegistrar: (pagos, extra) => api.registrar(pagos, extra) });
    }

    async function guardarComoCotizacion() {
      if (carrito.anticipoId) { toast('Este recibo ya es un anticipo: cóbralo o ciérralo', 'error'); return; }
      if (await falta_cliente()) return;
      if (await falta_graduacion(guardarComoCotizacion)) return;
      try {
        const c = await guardarCotizacion(cfg, carrito, ctx.usuario);
        const recibo = cotizacionComoRecibo(cfg, c);
        carrito = nuevoCarrito(carrito.mostrador);
        await refrescarCuentas();
        await persistir(); pintarPend();
        abrirModal({
          titulo: 'Cotización guardada ✅', cuerpo: ticketNodo(recibo, cfg),
          acciones: [{ texto: '🖨 Imprimir', onClick: () => { imprimirNodo(ticketNodo(recibo, cfg), esJefe(cfg, ctx.usuario)); return false; } }, { texto: 'Listo', clase: 'primario' }],
        });
        cambio();
      } catch (e) { toast(e.message || 'No se pudo guardar la cotización', 'error'); }
    }

    // Vuelve a la pantalla de inicio del Mostrador (categorías) con el ticket vacío.
    function irAInicio() {
      catSel = vista === 'todo' ? '' : null; filtro = null; q = ''; buscar.value = ''; edicion = false; pintarBanner();
      root.firstChild.classList.remove('ver-ticket'); pintarChips(); pintarProductos(); pintarTicket();
    }
    function mostrarRecibo(venta) {
      const nodo = ticketNodo(venta, cfg), jefe = esJefe(cfg, ctx.usuario);
      abrirModal({
        titulo: venta.estado === 'pendiente' ? 'Anticipo registrado ✅' : 'Venta registrada ✅',
        cuerpo: h('div', {}, venta.cambio ? h('div', { class: 'cobro-total cambio' }, 'Cambio', h('strong', {}, money(venta.cambio))) : null, nodo, enlacePapel()),
        // El vendedor no manda nada al cliente: su equipo no tiene el número del negocio
        acciones: [
          // Con servidor, solo el aparato del administrador abre WhatsApp aquí mismo; los demás piden el envío
          pideEnvio() ? { texto: 'Pedir WhatsApp', onClick: async () => { if (await pedirWhatsApp(cfg, venta) === false) return false; irAInicio(); } } : jefe && { texto: 'WhatsApp', onClick: async () => { await enviarTicket(cfg, venta, true); irAInicio(); } },
          { texto: '🖨 Imprimir', onClick: () => { imprimirNodo(ticketNodo(venta, cfg), esJefe(cfg, ctx.usuario)); irAInicio(); } },
          jefe ? { texto: 'Compartir', clase: 'primario', onClick: async () => { await enviarTicket(cfg, venta, false); irAInicio(); } } : { texto: 'Listo', clase: 'primario', onClick: () => irAInicio() },
        ].filter(Boolean),
      });
    }

    root.replaceChildren(h('div', { class: 'venta' },
      h('section', { class: 'venta-productos' + (optica ? ' con-pend' : '') }, banner, buscar, cabMost, chips, grid, optica ? pend : null),
      panel, barraMovil));
    pintarChips(); pintarProductos(); pintarTicket(); pintarPend();
  },
};
