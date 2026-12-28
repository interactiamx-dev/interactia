// Turno y corte de caja: abrir con el fondo, anotar entradas y salidas de efectivo, contar y cerrar.
import { abrirTurno, cambiarFondo, cerrarTurno, corteAhora, datosCaja, motivosCaja, moverCaja, movParaVendedor, reglaMotivo } from '../turnos.js';
import { esJefe, limiteSucursal } from '../acceso.js';
import { sincronizar } from '../sinc.js';
import { buscarCliente } from './clientes.js';
import * as db from '../db.js';
import { resumirIngresos } from '../calc.js';
import { h, money, abrirModal, formulario, toast, fmtFecha, navMostrador } from '../util.js';

let elegida = null;
const dif = (d) => (d === 0 ? '✅ Cuadra' : d < 0 ? `Faltan ${money(-d)}` : `Sobran ${money(d)}`);
const linea = (t, v, cls = '') => h('div', { class: 'tot ' + cls }, h('span', {}, t), h('strong', {}, v));

/** Fondo, efectivo cobrado, entradas y salidas, y lo que debe haber en la caja. */
export const lineasCorte = (t, c) => [
  linea('Fondo inicial', money(t.fondo)), linea('+ Cobrado en efectivo', money(c.efectivo)),
  c.entradas ? linea('+ Entradas', money(c.entradas)) : null, c.salidas ? linea('− Salidas', money(c.salidas)) : null, c.devoluciones ? linea('− Devoluciones en efectivo', money(c.devoluciones)) : null,
  linea('Debe haber en caja', money(c.esperado), 'grande')].filter(Boolean);
/** Quién pagó con una forma de pago. comision: muestra también lo que cobró la terminal (solo dueño y administrador). */
export const verPagos = (g, { comision = false, conSucursal = false } = {}) => { const con = comision && g.comision; return abrirModal({ titulo: g.nombre, cuerpo: h('div', {},
  h('div', { class: 'lista' }, g.pagos.length ? g.pagos.map((p) => h('div', { class: 'fila-lista estatica' },
    h('div', { class: 'crece' }, h('strong', {}, p.cliente || 'Sin cliente'), h('div', { class: 'sub' }, [fmtFecha(p.fecha), conSucursal && p.sucursal && '📍 ' + p.sucursal, p.meses && `a ${p.meses} meses`, `recibo ${p.folio}`].filter(Boolean).join(' · '))),
    h('div', { class: 'der' }, h('strong', {}, money(p.monto)), comision && p.comision ? h('div', { class: 'sub' }, 'recibes ' + money(p.recibes)) : null))) : h('p', { class: 'vacio' }, 'Sin pagos en este periodo.')),
  h('section', { class: 'caja' }, con ? [linea('Se cobró', money(g.cobrado)), linea('Comisión de la terminal', '−' + money(g.comision))] : null, linea(comision ? 'Recibes' : 'Total cobrado', money(comision ? g.recibes : g.cobrado), 'grande'))), acciones: [{ texto: 'Cerrar', clase: 'primario' }] }); };

export const filasMovs = (movs, jefe) => movs.map((m) => (jefe ? m : movParaVendedor(m))).map((m) => h('div', { class: 'fila-lista estatica' }, h('div', { class: 'crece' }, h('strong', {}, m.motivo), m.cliente ? h('div', {}, '👤 ' + m.cliente) : null, h('div', { class: 'sub' }, [fmtFecha(m.fecha), m.empleado].filter(Boolean).join(' · '))),
      h('strong', { class: m.clase === 'salida' ? 'texto-aviso' : 'texto-ok' }, (m.clase === 'salida' ? '−' : '+') + money(m.monto))));

export default {
  id: 'caja',
  async render(root, ctx) {
    const { cfg } = ctx, jefe = esJefe(cfg, ctx.usuario), quien = ctx.usuario?.nombre || '', mia = limiteSucursal(cfg, ctx.usuario);
    const todas = (cfg.app.sucursales || []).map((s) => s.nombre), sucs = mia ? [mia] : todas.length > 1 ? todas : [''];
    if (!sucs.includes(elegida)) elegida = sucs[0];
    const cont = h('div', { class: 'vista-caja' });

    const formas = (c, t, hasta) => [h('h3', {}, `Cobrado en el turno · ${c.recibos} recibo${c.recibos === 1 ? '' : 's'}`), ...(Object.keys(c.porForma).length ? [
      ...Object.entries(c.porForma).map(([k, v]) => h('button', { type: 'button', class: 'tot tot-btn', onclick: async () => {
        const g = resumirIngresos((await db.todos('ventas')).filter((x) => !t.sucursal || x.sucursal === t.sucursal), [], new Date(t.fecha), new Date((hasta ? +new Date(hasta) : Date.now()) + 1)).formas.find((x) => x.nombre === k);
        if (g) verPagos(g);
      } }, h('span', {}, k + ' ›'), h('strong', {}, money(v)))),
      linea('Total cobrado', money(Object.values(c.porForma).reduce((a, b) => a + b, 0)), 'grande')] : [h('p', { class: 'vacio' }, 'Todavía no hay cobros.')])];
    const listaMovs = (movs) => filasMovs(movs, jefe);
    async function pintar() {
      const { abierto, cerrados, movs } = await datosCaja(elegida), partes = [];
      if (sucs.length > 1) partes.push(h('div', { class: 'chips' }, sucs.map((s) => h('button', { type: 'button', class: 'chip' + (s === elegida ? ' activo' : ''), onclick: () => { elegida = s; pintar(); } }, s))));
      if (!abierto) {
        partes.push(h('section', { class: 'caja' }, h('h3', {}, '🔒 Caja cerrada'), h('p', { class: 'sub' }, 'Cuenta el dinero que hay en la caja y abre el turno.'),
          h('button', { class: 'btn primario enorme', type: 'button', onclick: () => fondo(null) }, 'Abrir turno')));
      } else {
        const c = await corteAhora(cfg, abierto), suyos = movs.filter((m) => m.fecha >= abierto.fecha).sort((a, b) => b.fecha.localeCompare(a.fecha));
        partes.push(h('section', { class: 'caja' }, h('h3', {}, '🟢 Turno abierto'), h('p', { class: 'sub' }, ['Desde ' + fmtFecha(abierto.fecha), abierto.abrio, elegida && '📍 ' + elegida].filter(Boolean).join(' · ')),
          ...lineasCorte(abierto, c), jefe ? h('button', { class: 'btn chico editar-opciones', type: 'button', onclick: () => fondo(abierto) }, '✏️ Cambiar fondo') : null),
        h('div', { class: 'botones-grid' }, h('button', { class: 'btn', type: 'button', onclick: () => anotar('entrada') }, '+ Entrada'), h('button', { class: 'btn', type: 'button', onclick: () => anotar('salida') }, '− Salida')),
        h('button', { class: 'btn primario enorme', type: 'button', onclick: () => cerrar(abierto) }, 'Cerrar turno y hacer corte'),
        h('section', { class: 'caja' }, ...formas(c, abierto)),
        suyos.length ? h('section', { class: 'caja' }, h('h3', {}, 'Entradas y salidas'), h('div', { class: 'lista' }, listaMovs(suyos))) : null);
      }
      partes.push(h('section', { class: 'caja' }, h('h3', {}, 'Cortes anteriores'), cerrados.length ? h('div', { class: 'lista' }, cerrados.slice(0, 60).map((t) => h('button', { class: 'fila-lista', type: 'button', onclick: () => ver(t, movs) },
        h('div', { class: 'crece' }, h('strong', {}, fmtFecha(t.cerrado)), h('div', { class: 'sub' }, [t.cerro, 'contó ' + money(t.contado)].filter(Boolean).join(' · '))),
        h('strong', { class: t.diferencia < 0 ? 'texto-aviso' : 'texto-ok' }, dif(t.diferencia))))) : h('p', { class: 'vacio' }, 'Aún no hay cortes.')));
      cont.replaceChildren(...partes.filter(Boolean));
    }

    /** Pide el fondo: para abrir el turno (t = null) o para corregir el del turno abierto. */
    function fondo(t) {
      const f = formulario([{ id: 'fondo', etiqueta: '¿Con cuánto efectivo empieza la caja?', tipo: 'dinero' }], { fondo: t?.fondo });
      let escribio = !!t; const c = f.campo('fondo'); if (!t) { c.value = ''; c.addEventListener('input', () => { escribio = c.value.trim() !== ''; }); }
      abrirModal({ titulo: t ? 'Cambiar fondo' : 'Abrir turno', cuerpo: h('div', {}, h('p', { class: 'sub' }, 'Es el dinero que dejas en la caja para dar cambio. Si empieza vacía, escribe 0.'), f.el), acciones: [{ texto: 'Cancelar' }, { texto: t ? 'Guardar' : 'Abrir turno', clase: 'primario', onClick: async () => {
        if (!escribio) { toast('Escribe con cuánto empieza la caja. Si está vacía, pon 0', 'error'); return false; }
        try { if (t) await cambiarFondo(t.id, f.leer().fondo); else await abrirTurno(elegida, f.leer().fondo, quien); toast(t ? 'Fondo cambiado' : 'Turno abierto', 'ok'); } catch (e) { toast(e.message, 'error'); }
        await pintar();
      } }] });
    }
    async function anotar(clase) {
      const m0 = await motivosCaja(), sale = clase === 'salida', dueno = !ctx.usuario || ctx.usuario.rol === 'dueno'; let cliente = null;
      const opciones = m0[clase].filter((o) => jefe || !reglaMotivo(m0, clase, o).jefe), pide = () => sel.value && reglaMotivo(m0, clase, sel.value).cliente;
      const f = formulario([{ id: 'monto', etiqueta: 'Cantidad', tipo: 'dinero' }]);
      const caja = h('div', { class: 'mov-cliente', hidden: true });
      const elegir = () => buscarCliente((c) => { cliente = c; pintarCliente(); }, null, `${sel.value}: ¿de qué cliente es?`);
      const pintarCliente = () => { caja.hidden = !pide(); caja.replaceChildren(h('span', {}, 'Cliente'), h('button', { type: 'button', class: 'btn', onclick: elegir }, cliente ? `👤 ${cliente.nombre} · Cambiar` : '👤 Elegir cliente')); };
      const sel = h('select', { onchange: () => { cliente = null; pintarCliente(); if (pide()) elegir(); } }, h('option', { value: '' }, 'Elige una opción…'), opciones.map((o) => h('option', { value: o }, o)));
      const m = abrirModal({ titulo: sale ? 'Salida de efectivo' : 'Entrada de efectivo', cuerpo: h('div', {},
        h('p', { class: 'sub' }, sale ? 'Dinero que sale de la caja.' : 'Dinero que metes a la caja y no viene de una venta. Lo que pagan los clientes en efectivo se suma solo.'), f.el,
        opciones.length ? h('label', { class: 'campo' }, h('span', {}, sale ? '¿Para qué?' : '¿De dónde viene?'), sel) : h('p', { class: 'vacio' }, 'El dueño todavía no agrega opciones.'), caja,
        dueno ? h('button', { class: 'btn chico editar-opciones', type: 'button', onclick: () => { m.cerrar(); location.hash = 'ajustes/caja'; } }, '✏️ Editar opciones') : null),
      acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
        const v = f.leer(), err = v.monto <= 0 ? 'Escribe la cantidad' : !sel.value ? (sale ? 'Elige para qué es la salida' : 'Elige de dónde viene el dinero') : pide() && !cliente ? 'Falta elegir el cliente' : null;
        if (err) { toast(err, 'error'); return false; }
        const extra = { ...(pide() ? { cliente: cliente.nombre, clienteId: cliente.id } : {}), ...(ctx.usuario && jefe ? { jefe: ctx.usuario.rol === 'dueno' ? 'Dueño' : 'Administrador' } : {}) };
        try { await moverCaja(cfg, elegida, clase, v.monto, sel.value, quien, extra); } catch (e) { toast(jefe || !/tanto/.test(e.message) ? e.message : 'Revisa la cantidad: no hay tanto efectivo', 'error'); return false; }
        toast('Anotado', 'ok'); await pintar();
      } }] });
    }
    async function cerrar(t) {
      const c = await corteAhora(cfg, t);
      const f = formulario([{ id: 'contado', etiqueta: 'Efectivo que contaste (con todo y fondo)', tipo: 'dinero' }, { id: 'nota', etiqueta: 'Nota (opcional)', tipo: 'texto' }]);
      let escribio = false; const con = f.campo('contado'); con.value = ''; con.addEventListener('input', () => { escribio = con.value.trim() !== ''; }); // al salir del campo vacío se pone 0.00 solo: eso no cuenta como contado
      abrirModal({ titulo: 'Corte de caja', cuerpo: h('div', {}, h('p', { class: 'sub' }, 'Cuenta solo billetes y monedas. Tarjeta y transferencias van aparte.'), navigator.onLine ? null : h('p', { class: 'nota-aviso' }, 'Sin internet: pueden faltar cobros de otros celulares de esta sucursal.'), h('section', { class: 'caja' }, ...lineasCorte(t, c)), f.el),
        acciones: [{ texto: 'Volver' }, { texto: 'Cerrar turno', clase: 'primario', onClick: async () => {
          if (!escribio) { toast('Escribe cuánto contaste. Si no hay nada, pon 0', 'error'); return false; }
          await Promise.race([sincronizar(), new Promise((r) => setTimeout(r, 6000))]); // lo cobrado en los otros celulares
          const v = f.leer(); let listo;
          try { listo = await cerrarTurno(cfg, t.id, v.contado, v.nota, quien); } catch (e) { toast(e.message, 'error'); await pintar(); return true; }
          await pintar(); setTimeout(async () => ver(listo, (await datosCaja(t.sucursal)).movs));
        } }] });
    }
    function ver(t, movs) {
      const suyos = movs.filter((m) => m.fecha >= t.fecha && m.fecha <= t.cerrado);
      abrirModal({ titulo: 'Corte de caja', cuerpo: h('div', {},
        h('p', { class: 'sub' }, [t.sucursal && '📍 ' + t.sucursal, `${fmtFecha(t.fecha)} a ${fmtFecha(t.cerrado)}`].filter(Boolean).join(' · ')), h('p', { class: 'sub' }, `Abrió ${t.abrio || '—'} · Cerró ${t.cerro || '—'}`),
        ...lineasCorte(t, t.corte), linea('Contado', money(t.contado)), linea('Resultado', dif(t.diferencia), 'grande ' + (t.diferencia < 0 ? 'texto-aviso' : 'texto-ok')), t.nota ? h('p', {}, '📝 ' + t.nota) : null,
        ...formas(t.corte, t, t.cerrado), ...(suyos.length ? [h('h3', {}, 'Entradas y salidas'), h('div', { class: 'lista' }, listaMovs(suyos))] : [])),
      acciones: [{ texto: 'Cerrar', clase: 'primario' }] });
    }

    root.replaceChildren(h('div', { class: 'vista' }, h('div', { class: 'vista-cab' }, h('h1', {}, 'Turno y caja'), navMostrador()), cont));
    await pintar();
  },
};
