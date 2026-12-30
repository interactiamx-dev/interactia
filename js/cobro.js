// Pantallas de cobro: "Recibo actual" (revisar antes de cobrar), "Cobro" (forma de pago, dividir, anticipo)
// y "Pago a plazos" (meses con tarjeta). Sin dependencias; recibe todo lo que necesita en `api`.
import * as db from './db.js';
import { esJefe } from './acceso.js';
import { h, money, abrirModal, toast, aCentavos, importe, comasAlEscribir, icono } from './util.js';
import { textoRebaja, verImporte } from './ticket.js';
import { esTransferencia, abrirTransferencia } from './transferencia.js';
import { evaluarPagos, totalConPlazo, recargoPlazo, admiteMeses } from './calc.js';
import { abrirFormCliente, abrirGraduacion, tablaGraduacion, conGraduacion } from './views/clientes.js';

/** Icono de calendario con signo de pesos (pagos a meses). */
export function iconoPlazos(tam = 24) {
  const d = document.createElement('span');
  d.innerHTML = `<svg viewBox="0 0 24 24" width="${tam}" height="${tam}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18"/><text x="12" y="18.2" text-anchor="middle" font-size="8.6" font-weight="700" fill="currentColor" stroke="none" font-family="system-ui,sans-serif">$</text></svg>`;
  return d.firstChild;
}

/** ¿Esta persona puede elegir la sucursal de la venta? (dueño y administrador) */
export function puedeElegirSucursal(cfg, usuario) {
  return esJefe(cfg, usuario);
}

const fechaCorta = (iso) => (iso ? iso.split('-').reverse().join('/') : '');

// ---------------------------------------------------------------- Recibo actual
/**
 * api: { cfg, ctx, carrito(), totales(), persistir(), cambio(), elegirCliente(), cotizacion(), registrar(pagos, extra) }
 */
export async function reciboActual(api) {
  const { cfg, ctx } = api;
  const car = () => api.carrito();
  const sucursales = cfg.app.sucursales || [];
  const elige = sucursales.length > 0 && puedeElegirSucursal(cfg, ctx.usuario);
  if (sucursales.length && !car().sucursalId) {
    const s = ctx.usuario?.sucursal;
    car().sucursalId = sucursales.find((x) => x.id === s)?.id || sucursales[0].id;
    api.persistir();
  }
  const cont = h('div', { class: 'recibo-actual' });
  const base = () => api.totales().total;
  // En un anticipo ya registrado se conservan las comisiones acordadas; el plazo del saldo se elige en Cobro
  if (car().anticipoId) {
    const v = await db.obtener('ventas', car().anticipoId);
    if (!v || v.estado !== 'pendiente') { toast('Este anticipo ya no tiene saldo pendiente. Toca Vaciar para limpiar el ticket.', 'aviso'); return; }
    Object.assign(car(), { plazo: null, anticipoRecargo: v.recargo || 0, anticipoPagado: v.pagos.reduce((a, p) => a + p.monto, 0) });
  }
  const recargo = () => (car().anticipoId ? car().anticipoRecargo : car().plazo ? recargoPlazo(base(), car().plazo.comision) : 0);
  const total = () => base() + recargo();

  async function pintar() {
    const cliente = car().clienteId ? await db.obtener('clientes', car().clienteId) : null;
    const tot = api.totales();
    const rolNombre = ctx.usuario ? cfg.ui.roles?.[ctx.usuario.rol]?.nombre || '' : '';
    const sucBloque = sucursales.length ? h('div', { class: 'ra-suc' },
      elige
        ? h('label', { class: 'ra-suc-sel' }, h('span', { 'aria-hidden': 'true' }, '📍'),
          h('select', { 'aria-label': 'Sucursal de la venta', onchange: (e) => { car().sucursalId = e.target.value; api.persistir(); } },
            sucursales.map((s) => h('option', { value: s.id, selected: s.id === car().sucursalId }, s.nombre))))
        : h('div', { class: 'ra-suc-sel' }, '📍 ' + (sucursales.find((s) => s.id === car().sucursalId)?.nombre || '')),
      rolNombre ? h('div', { class: 'sub' }, rolNombre) : null) : null;

    const par = cliente?.parentesco;
    const sinAdicion = car().lineas.some((l) => /monofocal/i.test(l.nombre));
    const editarCliente = () => abrirFormCliente(cfg, cliente, async (c) => { car().clienteNombre = c.nombre; api.persistir(); api.cambio(); pintar(); }, { texto: 'Guardar', sinAdicion });
    const editarGrad = () => abrirGraduacion(cfg, cliente.nombre, cliente.graduacion || null, async (g, privacidad) => { await db.guardar('clientes', { ...cliente, ...conGraduacion(cliente, g), ...(privacidad || cliente.privacidad ? { privacidad } : {}) }); toast('Graduación guardada', 'ok'); pintar(); }, { sinAdicion, privacidad: cliente.privacidad || null });
    const clienteBloque = h('div', { class: 'ra-cliente' + (cliente ? ' ra-tocable' : ''), role: cliente ? 'button' : null, tabindex: cliente ? 0 : null, 'aria-label': cliente ? 'Editar datos del paciente' : null, onclick: cliente ? editarCliente : null },
      cliente
        ? h('div', { class: 'ra-cols' },
          h('div', {}, h('div', { class: 'ra-et' }, 'Paciente'), h('strong', {}, cliente.nombre),
            cliente.edad ? h('div', {}, cliente.edad + ' años') : null,
            contactoIconos(cliente.telefono, esJefe(cfg, ctx.usuario)),
            cliente.diabetes || cliente.hipertension ? h('div', { class: 'ra-et' }, [cliente.diabetes && 'Diabetes', cliente.hipertension && 'Hipertensión'].filter(Boolean).join(' · ')) : null),
          par ? h('div', {}, h('div', { class: 'ra-et' }, par.relacion || 'Acompañante'), h('strong', {}, par.acompanante || ''), par.telefono ? h('div', {}, par.telefono) : null) : null)
        : h('button', { class: 'btn-enlace', type: 'button', onclick: async () => { await api.elegirCliente(); setTimeout(pintar, 400); } }, '+ Agregar cliente al recibo'));

    const visibles = car().lineas.map((l, i) => ({ l, s: tot.lineas[i].subtotal })).filter((x) => x.l.precio > 0);
    const lineas = h('div', { class: 'ra-lineas' }, visibles.map(({ l, s }) => h('div', { class: 'ra-linea ra-tocable', role: 'button', tabindex: 0, 'aria-label': 'Editar ' + l.nombre, onclick: () => api.editarArticulo(l, () => m.cerrar(), pintar) },
      h('span', { class: 'ra-nombre' }, (l.cantidad !== 1 ? `${l.cantidad} × ` : '') + l.nombre, textoRebaja(l, s)), h('span', { class: 'ra-imp' }, verImporte(l, s)))));

    const g = cliente?.graduacion;
    const gradBloque = tablaGraduacion(g, { class: 'ra-grad-tabla ra-tocable', role: 'button', tabindex: 0, 'aria-label': 'Editar graduación', onclick: editarGrad })
      || (cliente ? h('button', { class: 'btn-enlace', type: 'button', style: { margin: '.4rem 1rem' }, onclick: editarGrad }, '+ Agregar graduación') : null);

    const tasa = cfg.app.impuestos?.[0]?.tasa ?? 16;
    cont.replaceChildren(...[
      sucBloque, clienteBloque, gradBloque, lineas,
      h('div', { class: 'ra-totales' },
        h('label', { class: 'campo campo-check' },
          h('input', { type: 'checkbox', checked: !!car().iva, onchange: (e) => { car().iva = e.target.checked; api.persistir(); api.cambio(); pintar(); } }),
          h('span', {}, `Agregar IVA (${tasa}%)`)),
        tot.descuento - tot.regalos ? h('div', { class: 'ra-sub' }, h('span', {}, 'Descuento'), h('span', {}, '−' + money(tot.descuento - tot.regalos))) : null,
        recargo() ? h('div', { class: 'ra-sub' }, h('span', {}, car().plazo ? `Pago a ${car().plazo.meses} meses (${cfg.flujos.pagos_diferidos?.proveedor || 'tarjeta'})` : 'Comisión por pago a meses'), h('span', {}, '+' + money(recargo()))) : null,
        h('div', { class: 'ra-total' }, h('span', {}, 'Total'), h('strong', {}, money(total()))),
        car().anticipoId ? h('div', { class: 'ra-sub' }, h('span', {}, `Ya pagado (anticipo #${car().anticipoFolio})`), h('span', {}, '−' + money(car().anticipoPagado || 0))) : null,
        car().anticipoId ? h('div', { class: 'ra-total' }, h('span', {}, 'Saldo por cobrar'), h('strong', {}, money(total() - (car().anticipoPagado || 0)))) : null)].filter(Boolean));
  }

  const diferido = cfg.flujos.pagos_diferidos?.activo;
  const m = abrirModal({
    titulo: 'Recibo actual', cuerpo: cont, ancho: '560px',
    acciones: [
      diferido && !car().anticipoId ? { texto: iconoPlazos(26), clase: 'plazos-btn', onClick: () => { abrirPlazos({ cfg, base: base(), actual: car().plazo, alElegir: (p) => { car().plazo = p; api.persistir(); pintar(); } }); return false; } } : null,
      car().anticipoId ? null : { texto: 'Cotización', onClick: async () => { await api.cotizacion(); } },
      { texto: car().anticipoId ? 'Cobrar saldo' : 'Cobrar', clase: 'primario', onClick: () => {
        if (cfg.flujos.venta.pedir_cliente && !car().clienteId) { toast('Falta elegir el cliente', 'error'); return false; }
        if (car().anticipoId) {
          const saldo = total() - (car().anticipoPagado || 0);
          if (saldo <= 0) { toast('El total ya está cubierto: quita o ajusta artículos', 'error'); return false; }
          abrirCobro({ cfg, meses: true, total: saldo, permitirAnticipo: false, titulo: 'Cobrar saldo', alRegistrar: async (pagos) => { const v = await api.registrar(pagos, {}); m.cerrar(); return v; } });
          return false;
        }
        abrirCobro({ cfg, meses: true, total: base(), permitirAnticipo: true, plazo: car().plazo, alRegistrar: async (pagos, extra) => { const v = await api.registrar(pagos, extra); m.cerrar(); return v; } });
        return false;
      } },
    ].filter(Boolean),
  });
  m.el.querySelector('.modal').classList.add('modal-recibo');
  await pintar();
}

// ---------------------------------------------------------------- Pago a plazos
/** Tabla de comisiones por plazo. alElegir recibe { meses, comision } o null (quitar el plazo). */
export function abrirPlazos({ cfg, base, actual = null, alElegir }) {
  const conf = cfg.flujos.pagos_diferidos || { plazos: [] };
  let sel = actual?.meses || null;
  const lista = h('div', { class: 'plazos-lista' });
  const nota = h('p', { class: 'sub' });
  const pintar = () => {
    lista.replaceChildren(...conf.plazos.map((p) => {
      const t = totalConPlazo(base, p.comision);
      return h('label', { class: 'plazo-op' },
        h('input', { type: 'radio', name: 'plazo', checked: sel === p.meses, onchange: () => { sel = p.meses; pintar(); } }),
        h('span', { class: 'plazo-meses' }, `${p.meses} meses`),
        h('span', { class: 'plazo-monto' }, h('strong', {}, money(t) + ' total'), h('div', { class: 'sub' }, `Aprox. ${money(Math.round(t / p.meses))}/mes`)));
    }));
    const p = conf.plazos.find((x) => x.meses === sel);
    nota.textContent = p ? `${conf.proveedor || 'El procesador'} cobra ${money(totalConPlazo(base, p.comision) - base)} de comisión por este plazo; se suma al total del cliente.` : '';
  };
  const m = abrirModal({
    titulo: 'Pago a plazos',
    cuerpo: h('div', {},
      h('div', { class: 'ra-sub' }, h('span', {}, 'Total en una sola exhibición'), h('strong', {}, money(base))),
      h('p', { class: 'sub' }, 'Elige el plazo para ver el desglose'), lista, nota),
    acciones: [
      { texto: 'Volver' },
      actual ? { texto: 'Quitar plazo', onClick: () => { alElegir(null); } } : null,
      { texto: 'Usar este plazo', clase: 'primario', onClick: () => {
        const p = conf.plazos.find((x) => x.meses === sel);
        if (!p) { toast('Elige un plazo', 'error'); return false; }
        alElegir({ meses: p.meses, comision: p.comision });
      } },
    ].filter(Boolean),
  });
  pintar();
  return m;
}

// ---------------------------------------------------------------- Cobro
/**
 * opts: { cfg, total (sin comisiones), permitirAnticipo, meses (ofrecer pago a meses), plazo (el elegido en el recibo), titulo, alRegistrar(pagos, extra) -> Promise }
 * Cada pago lleva su propio plazo: { metodo, monto, plazo }. `monto` es la parte de la venta que cubre; la comisión se suma aparte.
 */
export function abrirCobro({ cfg, total: T, permitirAnticipo = true, meses = false, plazo = null, titulo = 'Cobro', alRegistrar }) {
  const metodos = cfg.app.metodos_pago;
  const primero = (metodos.find((x) => /efectivo/i.test(x.nombre)) || metodos.find((x) => x.da_cambio) || metodos[0])?.id; // Cobro siempre empieza en Efectivo
  let modo = 'total'; // total | dividir | anticipo
  const plazos = meses && cfg.flujos.pagos_diferidos?.activo ? cfg.flujos.pagos_diferidos.plazos : [];
  const conMeses = (id) => plazos.length > 0 && admiteMeses(metodos.find((x) => x.id === id), metodos);
  const metodoDe = (f) => metodos.find((x) => x.id === f.metodo);
  const verTransferencia = (f) => abrirTransferencia({ metodo: metodoDe(f), monto: f.monto });
  const recargoDe = (f) => (f.plazo ? recargoPlazo(f.monto, f.plazo.comision) : 0);
  const metodoMeses = plazo && metodos.find((x) => conMeses(x.id))?.id; // si ya eligió plazo en el recibo, empieza con esa forma de pago
  let filas = [{ metodo: metodoMeses || primero, monto: T, manual: false, plazo: metodoMeses ? plazo : null }];
  let progs = [{ fecha: '', monto: 0 }];
  const MAX_PROG = 4;
  const cuerpo = h('div', { class: 'cobro2' });
  const btnOk = h('button', { class: 'btn primario', type: 'button' }, 'Registrar pago total');
  const sum = (arr) => arr.reduce((a, f) => a + f.monto, 0);

  function repartir(i) {
    if (modo === 'dividir' && filas.length > 1) {
      const auto = i === filas.length - 1 ? filas.length - 2 : filas.length - 1;
      filas[auto].monto = Math.max(0, T - sum(filas.filter((_, k) => k !== auto)));
    }
    if (modo === 'anticipo') repartirProg();
  }
  // Reparte en partes iguales (el centavo que sobre va a la primera).
  function igual(total, n) { const b = Math.floor(total / n); return Array.from({ length: n }, (_, k) => b + (k < total - b * n ? 1 : 0)); }
  function repartirIgual() { const parts = igual(T, filas.length); filas.forEach((f, k) => { f.monto = parts[k]; f.manual = false; }); }
  function repartirProg() { const parts = igual(Math.max(0, T - filas[0].monto), progs.length); progs.forEach((x, k) => { x.monto = parts[k]; }); }

  function pintar() {
    const refs = [];
    const caja = (leyenda, contenido, alQuitar) => h('fieldset', { class: 'cobro-caja' }, h('legend', {}, leyenda), contenido,
      alQuitar ? h('button', { class: 'quitar-pago', type: 'button', title: 'Quitar este pago', 'aria-label': 'Quitar ' + leyenda, onclick: alQuitar }, icono('borrar', 20)) : null);
    const filaPago = (f, i, leyenda) => {
      const inp = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', 'aria-label': 'Importe', value: f.monto ? importe(f.monto) : '',
        onblur: () => { inp.value = f.monto ? importe(f.monto) : ''; }, oninput: () => { comasAlEscribir(inp); f.monto = Math.min(aCentavos(inp.value.replace(/[^0-9.]/g, '')), 9999999999); f.manual = true; repartir(i); sincronizar(); } });
      refs[i] = inp;
      const quitar = modo === 'dividir' && filas.length > 1 ? () => {
        filas.splice(i, 1);
        if (filas.length === 1) { modo = 'total'; filas[0].monto = T; filas[0].manual = false; } else repartirIgual();
        pintar();
      } : null;
      return caja(leyenda, h('div', {}, h('div', { class: 'cobro-2col' },
        h('label', { class: 'campo' }, h('span', {}, 'Forma'),
          h('select', { onchange: (e) => { f.metodo = e.target.value; if (!conMeses(f.metodo)) f.plazo = null; pintar(); if (esTransferencia(metodoDe(f))) verTransferencia(f); } }, metodos.map((x) => h('option', { value: x.id, selected: x.id === f.metodo }, x.nombre)))),
        h('label', { class: 'campo' }, h('span', {}, 'Importe'), inp)), mesesDe(f, i),
        esTransferencia(metodoDe(f)) ? h('button', { class: 'btn ver-cuenta', type: 'button', onclick: () => verTransferencia(f) }, 'Ver datos de la cuenta y QR') : null), quitar);
    };
    // Al elegir una forma de pago que permite meses (Tarjeta MP) aparece el plazo de ESE pago
    const mesesDe = (f, i) => {
      if (!conMeses(f.metodo)) return null;
      const op = (p) => { const on = (f.plazo?.meses || 0) === (p?.meses || 0);
        return h('button', { class: 'mes-op' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), onclick: () => { f.plazo = p ? { meses: p.meses, comision: p.comision } : null; pintar(); } }, p ? String(p.meses) : '1 pago'); };
      const det = h('div', { class: 'meses-det' }); (refs.det ||= [])[i] = det;
      return h('div', { class: 'meses' }, h('button', { class: 'meses-tit', type: 'button', title: 'Ver tabla de pagos a meses', onclick: () => {
        if (!f.monto) return toast('Primero escribe el importe', 'aviso');
        abrirPlazos({ cfg, base: f.monto, actual: f.plazo, alElegir: (p) => { f.plazo = p; pintar(); } });
      } }, iconoPlazos(26), 'Pago a meses'), h('div', { class: 'meses-ops' }, op(null), plazos.map(op)), det);
    };
    const por = h('div', { class: 'ra-sub grande' }, h('span', {}, 'Por cobrar'), h('strong', {}, money(T)));
    const aviso = h('div', { class: 'cobro-comision', hidden: true });
    let cajas;
    if (modo === 'anticipo') {
      cajas = [filaPago(filas[0], 0, 'Recibido ahora 1'), ...progs.map((x, k) => {
        const inpFecha = h('input', { type: 'date', value: x.fecha, 'aria-label': 'Fecha del pago', onchange: () => { x.fecha = inpFecha.value; } });
        const inpProg = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0.00', 'aria-label': 'Importe programado', value: x.monto ? importe(x.monto) : '',
          onblur: () => { inpProg.value = x.monto ? importe(x.monto) : ''; }, oninput: () => { comasAlEscribir(inpProg); x.monto = Math.min(aCentavos(inpProg.value.replace(/[^0-9.]/g, '')), 9999999999); sincronizar(); } });
        (refs.prog ||= [])[k] = inpProg;
        const quitarP = progs.length > 1 ? () => { progs.splice(k, 1); repartirProg(); pintar(); } : null;
        return caja(`Programado ${k + 2}`, h('div', {}, h('div', { class: 'cobro-2col' }, h('label', { class: 'campo' }, h('span', {}, 'Fecha (opcional)'), inpFecha), h('label', { class: 'campo' }, h('span', {}, 'Importe'), inpProg))), quitarP);
      })];
    } else {
      cajas = filas.map((f, i) => filaPago(f, i, modo === 'dividir' ? `Pago ${i + 1}` : 'Pago'));
    }
    const botones = h('div', { class: 'cobro-botones' },
      permitirAnticipo ? h('button', { class: 'btn anticipo' + (modo === 'anticipo' ? ' activo' : ''), type: 'button', onclick: () => {
        if (modo === 'anticipo') { modo = 'total'; filas = [{ metodo: filas[0].metodo, monto: T, manual: false, plazo: filas[0].plazo }]; }
        else { modo = 'anticipo'; filas = [{ metodo: filas[0].metodo, monto: 0, manual: true, plazo: filas[0].plazo }]; progs = [{ fecha: '', monto: T }]; }
        pintar();
      } }, 'Anticipo') : null,
      permitirAnticipo && modo === 'anticipo' ? h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': 'Agregar otro pago programado', onclick: () => {
        if (progs.length >= MAX_PROG) return toast('Máximo 4 pagos programados', 'aviso');
        progs.push({ fecha: '', monto: 0 }); repartirProg(); pintar();
      } }, '+') : null,
      modo === 'anticipo' ? null : h('button', { class: 'btn' + (modo === 'dividir' ? ' activo' : ''), type: 'button', onclick: () => {
        if (modo === 'dividir') { modo = 'total'; filas = [{ metodo: filas[0].metodo, monto: T, manual: false, plazo: filas[0].plazo }]; }
        else { modo = 'dividir'; filas = [{ metodo: filas[0].metodo, monto: 0, manual: false, plazo: filas[0].plazo }, { metodo: filas[0].metodo, monto: 0, manual: false }]; repartirIgual(); }
        pintar();
      } }, 'Dividir'),
      modo === 'anticipo' ? null : h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': 'Agregar otra forma de pago', onclick: () => {
        if (modo === 'total') { modo = 'dividir'; filas = [{ metodo: filas[0].metodo, monto: 0, manual: false, plazo: filas[0].plazo }, { metodo: filas[0].metodo, monto: 0, manual: false }]; }
        else filas.push({ metodo: filas[0].metodo, monto: 0, manual: false });
        repartirIgual(); pintar();
      } }, '+'));
    const saldo = h('div', { class: 'ra-sub' }, h('span', {}, 'Saldo por cobrar'), h('strong', { class: 'saldo' }, ''));
    const cambioFila = h('div', { class: 'ra-sub cambio', hidden: true }, h('span', {}, 'Cambio'), h('strong', { class: 'cambio-v' }, ''));
    cuerpo.replaceChildren(por, aviso, ...cajas, botones, saldo, cambioFila);
    cuerpo._refs = refs; cuerpo._saldo = saldo.querySelector('.saldo'); cuerpo._cambio = cambioFila; cuerpo._aviso = aviso; cuerpo._por = por;
    btnOk.textContent = modo === 'anticipo' ? 'Registrar anticipo' : 'Registrar pago total';
    sincronizar();
  }

  function sincronizar() {
    const refs = cuerpo._refs || [];
    filas.forEach((f, i) => { const r = refs[i]; if (r && document.activeElement !== r) r.value = f.monto ? importe(f.monto) : ''; });
    if (modo === 'anticipo' && refs.prog) progs.forEach((x, k) => { const r = refs.prog[k]; if (r && document.activeElement !== r) r.value = x.monto ? importe(x.monto) : ''; });
    filas.forEach((f, i) => { const d = refs.det?.[i]; if (!d) return;
      const t = f.monto + recargoDe(f);
      d.replaceChildren(...(f.plazo && f.monto ? [
        h('div', { class: 'ra-sub grande terminal' }, h('span', {}, 'Cobrar en la terminal'), h('strong', {}, money(t))),
        h('div', { class: 'sub' }, `${f.plazo.meses} pagos mensuales de ${money(Math.ceil(t / f.plazo.meses))}`)] : [])); });
    const com = filas.reduce((a, f) => a + recargoDe(f), 0);
    cuerpo._aviso.hidden = !com;
    cuerpo._por.classList.toggle('con-meses', !!com); // con meses resalta lo que se cobra en la terminal
    cuerpo._aviso.replaceChildren(h('div', { class: 'ra-sub' }, h('span', {}, 'Comisión por meses'), h('span', {}, '+' + money(com))),
      h('div', { class: 'ra-sub' }, h('span', {}, 'Total con comisión'), h('strong', { class: 'total-com' }, money(T + com))));
    let ok;
    if (modo === 'anticipo') {
      const r = filas[0].monto;
      cuerpo._saldo.textContent = money(Math.max(0, T - r));
      cuerpo._cambio.hidden = true;
      ok = r > 0 && r < T && sum(progs) <= T - r;
    } else {
      const ev = evaluarPagos(T, filas.filter((f) => f.monto > 0), metodos);
      cuerpo._saldo.textContent = money(ev.falta);
      cuerpo._cambio.hidden = !ev.ok || !ev.cambio; cuerpo._cambio.querySelector('.cambio-v').textContent = money(ev.cambio);
      ok = ev.ok;
    }
    btnOk.disabled = !ok;
  }

  const m = abrirModal({ titulo, cuerpo, acciones: [], ancho: '520px' });
  const barra = h('div', { class: 'modal-acciones' }, h('button', { class: 'btn', type: 'button', onclick: () => m.cerrar() }, 'Cancelar'), btnOk);
  m.el.querySelector('.modal').append(barra);
  btnOk.onclick = async () => {
    btnOk.disabled = true;
    try {
      const pagos = filas.filter((f) => f.monto > 0).map((f) => ({ metodo: f.metodo, monto: f.monto, plazo: f.plazo || null }));
      const lista = progs.map((x) => ({ fecha: x.fecha || null, monto: x.monto }));
      const proxima = [...lista].filter((x) => x.fecha).sort((a, b) => a.fecha.localeCompare(b.fecha))[0] || lista[0];
      const extra = modo === 'anticipo' ? { anticipo: true, programado: proxima, programados: lista } : {};
      await alRegistrar(pagos, extra);
      m.cerrar();
    } catch (e) { toast(e.message || 'No se pudo cobrar', 'error'); sincronizar(); }
  };
  pintar();
  return m;
}

const SVG_WA = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z"/><path fill="#fff" d="M8.6 7.2c-.2-.4-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.4-.2.3-.9.9-.9 2.2s.9 2.5 1 2.7c.1.2 1.8 2.8 4.400 3.800 2.200.9 2.600.7 3.100.6.500-.1 1.500-.6 1.700-1.200.2-.6.2-1.100.1-1.200-.1-.1-.2-.2-.5-.3l-1.600-.8c-.2-.1-.4-.1-.5.100l-.7.900c-.1.200-.3.200-.5.100-.2-.1-1-.4-1.900-1.200-.7-.6-1.200-1.400-1.300-1.600-.1-.2 0-.4.100-.5l.4-.4c.1-.1.2-.3.200-.4.100-.1 0-.3 0-.4z"/></svg>';
const SVG_TEL = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6.600 10.800a15 15 0 0 0 6.600 6.600l2.200-2.200a1 1 0 0 1 1-.25c1.100.37 2.300.57 3.600.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.500a1 1 0 0 1 1 1c0 1.300.2 2.500.57 3.600a1 1 0 0 1-.25 1z"/></svg>';
/** Iconos para escribirle o llamarle al cliente desde el recibo (usa el teléfono que se registró). */
export function contactoIconos(telefono, conWhatsApp = true) {
  const tel = String(telefono || '').replace(/\D/g, '');
  if (tel.length < 10) return null;
  const mk = (html, href, etiqueta, extra = {}) => {
    const a = h('a', { class: 'ra-contacto-ico', href, 'aria-label': etiqueta, title: etiqueta, onclick: (e) => e.stopPropagation(), ...extra });
    a.innerHTML = html; return a;
  };
  return h('div', { class: 'ra-contacto' },
    conWhatsApp ? mk(SVG_WA, `https://wa.me/52${tel.slice(-10)}`, 'Escribir por WhatsApp', { target: '_blank', rel: 'noopener' }) : null,
    mk(SVG_TEL, `tel:+52${tel.slice(-10)}`, 'Llamar'),
    h('span', { class: 'sub' }, tel.slice(-10)));
}
