import { conexion } from '../servidor.js';
import { abrirVenta, filaRecibo } from '../venta_completa.js';
import { sesion, misClientes, sucursalNueva, eligeSucursal, deSucursal, puedeVerRegistro } from '../acceso.js';
import * as db from '../db.js';
import { h, abrirModal, confirmar, formulario, toast, uid, money, fmtFecha, icono, norm, navConfig } from '../util.js';

export function camposCliente(cfg) {
  return [
    { id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true },
    { id: 'telefono', etiqueta: 'Teléfono', tipo: 'texto' },
    { id: 'email', etiqueta: 'Correo electrónico', tipo: 'texto' },
    { id: 'notas', etiqueta: 'Notas', tipo: 'area' },
  ];
}

/** Primera letra de cada palabra en mayúscula: juan ruiz → Juan Ruiz */
export const mayusculas = (t) => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s.\-'])([a-záéíóúüñ])/g, (_, a, b) => a + b.toUpperCase());
const SIN_GRAD = () => ({ origen: 'nueva', od: {}, oi: {} });
const f2 = (n, signo) => (n == null ? '—' : (signo && n > 0 ? '+' : '') + Number(n).toFixed(2));

/** Una línea por ojo: [{ ojo:'OD', texto:'Esf +1.00 · Cil −2.25 · Eje 0° · Add +1.00' }] */
export function lineasGraduacion(g) {
  if (!g) return [];
  return ['od', 'oi'].map((k) => {
    const o = g[k];
    if (!o || !Object.values(o).some((v) => v != null)) return null;
    const partes = [`Esf ${f2(o.esf, true)}`, `Cil ${f2(o.cil, true)}`, `Eje ${o.eje ?? '—'}°`];
    if (o.add != null) partes.push(`Add ${f2(o.add, true)}`);
    return { ojo: k.toUpperCase(), texto: partes.join(' · ') };
  }).filter(Boolean);
}

/** Texto corto de una graduación: OD +1.50 −0.75 × 90 · OI … */
export function resumenGraduacion(g) {
  if (!g) return '';
  const ojo = (n, o) => (o && Object.values(o).some((v) => v != null) ? `${n} ${f2(o.esf, true)} ${f2(o.cil, true)} × ${o.eje ?? '—'}${o.add != null ? ' · Add ' + f2(o.add, true) : ''}` : '');
  return [ojo('OD', g.od), ojo('OI', g.oi)].filter(Boolean).join('   ');
}

/** Pone una graduación al cliente. Lo capturado el mismo día es corrección; si la que tenía es de otro día, se queda en su expediente. */
export function conGraduacion(c, g) {
  const vieja = c.graduacion, ojos = (x) => JSON.stringify(['od', 'oi'].map((o) => ['esf', 'cil', 'eje', 'add'].map((k) => x?.[o]?.[k] ?? null)));
  if (!g || !lineasGraduacion(vieja).length) return { graduacion: g || vieja || null };
  if (ojos(vieja) === ojos(g)) return { graduacion: { ...g, fecha: vieja.fecha || g.fecha } };
  const dia = (x) => (x.fecha ? new Date(x.fecha).toDateString() : '');
  return dia(vieja) === dia(g) ? { graduacion: g } : { graduacion: g, graduaciones: [vieja, ...(c.graduaciones || [])] };
}
/** Expediente del cliente: graduación actual con su fecha, las anteriores y los botones para actualizarlo (cualquier puesto). */
export function expediente(cfg, c, alCambiar) {
  const dia = (g) => (g?.fecha ? new Date(g.fecha).toLocaleDateString('es-MX', { dateStyle: 'medium' }) : 'sin fecha'), tabla = lineasGraduacion(c.graduacion).length ? tablaGraduacion(c.graduacion) : null, optica = !!tabla || ['optica', 'mxoptica'].includes(cfg.perfil);
  const nueva = () => abrirGraduacion(cfg, c.nombre, null, async (g, privacidad) => {
    if (!lineasGraduacion(g).length) { toast('Captura al menos un ojo', 'error'); return; }
    const hoy = (await db.obtener('clientes', c.id)) || c; // lo más reciente, por si cambió en otro celular
    await db.guardar('clientes', { ...hoy, ...conGraduacion(hoy, g), ...(privacidad || hoy.privacidad ? { privacidad } : {}) }); toast('Graduación guardada en su expediente', 'ok'); alCambiar();
  }, { privacidad: c.privacidad || null });
  const viejas = (c.graduaciones || []).filter((g) => lineasGraduacion(g).length);
  return h('div', { class: 'expediente' },
    tabla ? [h('div', { class: 'ra-et' }, `Graduación actual · ${dia(c.graduacion)}`), tabla] : null,
    viejas.length ? h('details', {}, h('summary', {}, `Graduaciones anteriores (${viejas.length})`), viejas.map((g) => [h('div', { class: 'ra-et' }, dia(g)), tablaGraduacion(g)])) : null,
    h('div', { class: 'fila-form' },
      h('button', { class: 'btn chico', type: 'button', onclick: async () => abrirFormCliente(cfg, (await db.obtener('clientes', c.id)) || c, alCambiar, { edita: true }) }, '✎ Editar datos'),
      optica ? h('button', { class: 'btn chico', type: 'button', onclick: nueva }, '+ Graduación nueva') : null));
}

/** Aviso de privacidad del negocio, para leerlo en pantalla. */
export function verPrivacidad(cfg) {
  const a = cfg.privacidad;
  abrirModal({ titulo: a.titulo, cuerpo: h('div', { class: 'aviso-priv' }, a.secciones.flatMap(([t, p]) => [h('h3', {}, t), h('p', {}, p)]), h('p', { class: 'sub' }, `Última actualización: ${a.actualizado}.`)), acciones: [{ texto: 'Cerrar', clase: 'primario' }] });
}

/** Ventana "Graduación": ojo derecho (OD) y ojo izquierdo (OI). alGuardar(graduacion, privacidad): cuándo aceptó el aviso, o null. */
export function abrirGraduacion(cfg, nombre, grad, alGuardar, { sinAdicion = false, privacidad = null } = {}) {
  const acepta = h('input', { type: 'checkbox', checked: !!privacidad, 'aria-label': 'El cliente aceptó el aviso de privacidad' });
  const leerPriv = () => (!cfg.privacidad ? privacidad : !acepta.checked ? null : privacidad || { fecha: new Date().toISOString(), version: cfg.privacidad.version, por: sesion.usuario?.nombre || '' });
  const g = grad || SIN_GRAD();
  const orig = cfg.flujos.clientes_form?.origenes_receta || [{ id: 'nueva', nombre: 'Graduación nueva', ayuda: 'Examen de {negocio}' }];
  const ayudaDe = (id) => (orig.find((o) => o.id === id)?.ayuda || '').replace('{negocio}', cfg.app.negocio.nombre);
  const ayuda = h('p', { class: 'sub' }, ayudaDe(g.origen));
  const origen = h('select', { onchange: () => { ayuda.textContent = ayudaDe(origen.value); } }, orig.map((o) => h('option', { value: o.id, selected: o.id === g.origen }, o.nombre)));
  const cajas = {};
  const NOMBRES = { esf: 'Esfera', cil: 'Cilindro', eje: 'Eje', add: 'Adición' };
  const MAXIMO = { esf: 20, cil: 8, eje: 180, add: 4 };
  // Mientras escribes solo se aceptan números (y un punto). Al pasar a otro campo se acomoda solo:
  // 1 → 1.00 · 2.5 → 2.50 · 25 → 0.25 · 075 → 0.75 · 225 → 2.25 · 1050 → 10.50
  const acomodar = (id, texto) => {
    const t = texto.replace(',', '.').replace(/[^0-9.]/g, '');
    if (t === '' || t === '.') return '';
    if (id === 'eje') return String(Math.min(180, Number(t.replace(/\D/g, '') || 0)));
    if (t.includes('.')) return Number(t.replace(/\.(?=.*\.)/g, '') || 0).toFixed(2);
    const n = Number(t);
    return (t.length <= 2 && n <= MAXIMO[id] ? n : n / 100).toFixed(2);
  };
  const validoUno = (id, valor) => (id === 'eje' ? Number.isInteger(Number(valor)) : Math.round(Number(valor) * 4) === Number(valor) * 4);
  const alSalir = (inp, id, ojo) => {
    inp.value = acomodar(id, inp.value);
    const malo = inp.value !== '' && (Number(inp.value) > MAXIMO[id] || !validoUno(id, inp.value));
    inp.classList.toggle('malo', malo);
    if (malo) toast(Number(inp.value) > MAXIMO[id] ? `${NOMBRES[id]}: no puede pasar de ${MAXIMO[id]}` : 'Solo se permite .00, .25, .50 o .75', 'error');
    if (id === 'add') { // la adición es una sola: el otro ojo copia el mismo valor
      const otro = cajas[(ojo === 'od' ? 'oi' : 'od') + 'add'].inp;
      otro.value = inp.value; otro.classList.toggle('malo', malo);
    }
  };
  const campo = (ojo, id, signo) => {
    const v = g[ojo]?.[id];
    const apagado = id === 'add' && sinAdicion;
    const ini = v == null || apagado ? '' : id === 'eje' ? String(v) : Math.abs(v).toFixed(2);
    const inp = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '—', value: ini, class: 'grad-num', disabled: apagado,
      'aria-label': `${NOMBRES[id]} ${ojo.toUpperCase()}`,
      oninput: () => { inp.value = inp.value.replace(',', '.').replace(id === 'eje' ? /\D/g : /[^0-9.]/g, ''); inp.classList.remove('malo'); },
      onblur: () => alSalir(inp, id, ojo) });
    let negativo = v != null && v < 0;
    // Esfera: botón + / −. Cilindro siempre −. Adición siempre +.
    const sig = id === 'esf' ? h('button', { type: 'button', class: 'grad-signo', 'aria-label': 'Cambiar entre + y −', onclick: () => { negativo = !negativo; sig.textContent = negativo ? '−' : '+'; } }, negativo ? '−' : '+')
      : id === 'cil' ? h('span', { class: 'grad-signo fijo' }, '−')
      : id === 'add' ? h('span', { class: 'grad-signo fijo' }, '+') : null;
    cajas[ojo + id] = { inp, signo: () => (id === 'esf' ? (negativo ? -1 : 1) : id === 'cil' ? -1 : 1) };
    return h('div', { class: 'grad-celda' }, sig, inp);
  };
  const fila = (ojo, titulo) => [h('strong', { class: 'grad-ojo' }, titulo), campo(ojo, 'esf'), campo(ojo, 'cil'), campo(ojo, 'eje'), campo(ojo, 'add')];
  const cuadro = h('div', { class: 'grad-tabla' },
    h('span', {}), ...['Esfera', 'Cilindro', 'Eje', 'Adición'].map((t) => h('span', { class: 'grad-tit' }, t)),
    ...fila('od', 'OD'), ...fila('oi', 'OI'));
  const leer = () => {
    const sal = { origen: origen.value, od: {}, oi: {}, fecha: new Date().toISOString() };
    for (const ojo of ['od', 'oi']) {
      for (const id of ['esf', 'cil', 'eje', 'add']) {
        const caja = cajas[ojo + id];
        caja.inp.value = acomodar(id, caja.inp.value);
        const t = caja.inp.value.trim();
        if (t === '' || (id === 'add' && sinAdicion)) { sal[ojo][id] = null; continue; }
        const n = Number(t);
        const nom = `${NOMBRES[id]} ${ojo.toUpperCase()}`;
        if (n > MAXIMO[id]) { caja.inp.focus(); return { error: `${nom}: no puede pasar de ${MAXIMO[id]}` }; }
        if (!validoUno(id, n)) { caja.inp.focus(); return { error: `${nom}: solo se permite .00, .25, .50 o .75` }; }
        sal[ojo][id] = id === 'eje' ? n : n === 0 ? 0 : id === 'add' ? n : n * caja.signo();
      }
      if (sal[ojo].cil != null && sal[ojo].cil !== 0 && sal[ojo].eje == null) return { error: `Falta el eje del ${ojo.toUpperCase()}` };
    }
    return { grad: sal };
  };
  abrirModal({
    titulo: 'Graduación',
    cuerpo: h('div', {},
      h('div', { class: 'grad-cab' }, h('div', { class: 'crece' }, h('strong', {}, nombre || 'Cliente'), h('div', { class: 'sub' }, 'Pendiente de asignar a un lente')),
        cfg.privacidad ? h('div', { class: 'grad-priv' }, h('label', {}, acepta), h('button', { class: 'btn-icono acc', type: 'button', title: 'Aviso de privacidad', 'aria-label': 'Leer el aviso de privacidad', onclick: () => verPrivacidad(cfg) }, icono('aviso'))) : null),
      h('label', { class: 'campo' }, h('span', {}, 'Origen de la receta'), origen), ayuda,
      sinAdicion ? h('p', { class: 'sub' }, 'Mica monofocal: no lleva adición.') : null,
      cuadro),
    acciones: [
      { texto: 'Cancelar' },
      { texto: 'Guardar graduación', clase: 'primario', onClick: () => {
        const r = leer();
        if (r.error) { toast(r.error, 'error'); return false; }
        alGuardar?.(r.grad, leerPriv());
      } },
    ],
  });
}

/** Última compra de cada cliente (también anticipos; no cuentan las canceladas). */
function ultimaVenta(ventas) {
  const u = new Map();
  for (const v of ventas) if (v.clienteId && v.estado !== 'cancelada' && v.fecha > (u.get(v.clienteId) || '')) u.set(v.clienteId, v.fecha);
  return u;
}
/** Primero el de la venta más reciente (día y hora). El que no ha comprado se acomoda por cuándo se registró. */
const recientes = (ventas) => { const u = ultimaVenta(ventas), f = (c) => u.get(c.id) || c.creado || ''; return (a, b) => f(b).localeCompare(f(a)) || a.nombre.localeCompare(b.nombre, 'es'); };

/** Dueño y administrador eligen de qué sucursal es el cliente; el del vendedor es de la suya. */
const selectorSucursal = (c) => h('select', {}, h('option', { value: '' }, 'La de su primera compra'), sesion.cfg.app.sucursales.map((x) => h('option', { value: x.nombre, selected: x.nombre === c.sucursal }, x.nombre)));
const sucursalDe = (sel, c) => { const s = sel ? sel.value : c.sucursal || sucursalNueva(); return s || c.sucursal ? { sucursal: s || '' } : {}; };

/**
 * Ventana "Agregar cliente". En óptica lleva edad, diabetes, hipertensión, graduación y parentesco;
 * en los demás negocios, los datos de contacto básicos.
 * opciones: { texto: letrero del botón principal, quitar: función si el cliente ya está en el recibo }
 */
export async function abrirFormCliente(cfg, cliente, alGuardar, opciones = {}) {
  const perfil = await db.ajuste('perfil', '');
  const optica = perfil === 'optica' || perfil === 'mxoptica';
  const texto = opciones.texto || 'Guardar';
  const reabrir = (c) => setTimeout(() => abrirFormCliente(cfg, c, alGuardar, opciones));
  const buscar = {
    etiqueta: 'Buscar cliente', icono: '🔍',
    onClick: (cerrar) => { cerrar(); buscarCliente((c) => reabrir(c), () => reabrir(cliente)); },
  };

  if (!optica) {
    const extras = cfg.flujos.campos_extra?.clientes || [];
    const f = formulario(camposCliente(cfg), cliente || {});
    const fe = extras.length ? formulario(extras, cliente?.extra || {}) : null;
    abrirModal({
      titulo: cliente ? 'Editar cliente' : 'Agregar cliente', accionTitulo: buscar,
      cuerpo: h('div', {}, f.el, fe?.el),
      acciones: [
        { texto: 'Cancelar' },
        opciones.quitar && cliente ? { texto: 'Quitar del recibo', onClick: () => opciones.quitar() } : null,
        { texto, clase: 'primario', onClick: async () => {
          const err = f.validar() || fe?.validar();
          if (err) { toast(err, 'error'); return false; }
          const c = { ...(cliente || { id: uid(), creado: new Date().toISOString() }), ...f.leer(), ...sucursalDe(null, cliente || {}), extra: fe ? fe.leer() : cliente?.extra || {} };
          await db.guardar('clientes', c);
          toast('Cliente guardado', 'ok');
          await alGuardar?.(c);
        } },
      ].filter(Boolean),
    });
    return;
  }

  // ---- Formulario de óptica ----
  const rel = cfg.flujos.clientes_form?.relaciones || ['Esposo(a)', 'Hijo(a)', 'Padre / madre', 'Otro'];
  const base = cliente || { id: uid(), creado: new Date().toISOString() };
  let grad = base.graduacion || null, privacidad = base.privacidad || null;
  const nombre = h('input', { type: 'text', value: base.nombre || '', autocomplete: 'off', autocapitalize: 'words', onblur: () => { nombre.value = mayusculas(nombre.value); } });
  const edad = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 120, value: base.edad ?? '' });
  const tel = h('input', { type: 'tel', inputmode: 'numeric', maxlength: 10, value: base.telefono || '', oninput: (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10); } });
  const diab = h('input', { type: 'checkbox', checked: !!base.diabetes });
  const hiper = h('input', { type: 'checkbox', checked: !!base.hipertension });
  const notas = h('input', { type: 'text', maxlength: 200, value: base.notas || '', autocomplete: 'off', placeholder: 'Cualquier observación del cliente' });
  const par = base.parentesco || {};
  const conPar = h('input', { type: 'checkbox', checked: !!base.parentesco, onchange: () => { bloquePar.hidden = !conPar.checked; } });
  const acomp = h('input', { type: 'text', value: par.acompanante || '', autocomplete: 'off', autocapitalize: 'words', onblur: () => { acomp.value = mayusculas(acomp.value); } });
  const telAcomp = h('input', { type: 'tel', inputmode: 'numeric', maxlength: 10, placeholder: '10 dígitos', value: par.telefono || '', oninput: (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10); } });
  const relacion = h('select', {}, [h('option', { value: '' }, 'Seleccionar'), ...rel.map((r) => h('option', { value: r, selected: r === par.relacion }, r))]);
  const bloquePar = h('div', { class: 'formulario', hidden: !base.parentesco },
    h('label', { class: 'campo' }, h('span', {}, 'Acompañante'), acomp),
    h('label', { class: 'campo' }, h('span', {}, 'Teléfono del acompañante (opcional)'), telAcomp),
    h('label', { class: 'campo' }, h('span', {}, 'Relación'), relacion));
  const btnGrad = h('button', { type: 'button', class: 'btn-enlace', onclick: () => abrirGraduacion(cfg, nombre.value.trim(), grad, (g, p) => { grad = g; privacidad = p; pintarGrad(); }, { sinAdicion: !!opciones.sinAdicion, privacidad }) });
  const resumen = h('div', { class: 'grad-resumen' });
  const pintarGrad = () => {
    btnGrad.textContent = grad ? 'Editar graduación' : 'Agregar graduación';
    const t = tablaGraduacion(grad);
    resumen.replaceChildren(...(t ? [t] : []));
    resumen.hidden = !t;
  };
  pintarGrad();
  const suc = eligeSucursal() ? selectorSucursal(base) : null;
  const chk = (inp, txt) => h('label', { class: 'campo campo-check' }, inp, h('span', {}, txt));

  async function guardar(cb) {
    const n = mayusculas(nombre.value);
    if (!n) { nombre.focus(); toast('Falta llenar: Nombre', 'error'); return false; }
    if (tel.value.length !== 10) { tel.focus(); toast('El teléfono debe tener 10 dígitos', 'error'); return false; }
    if (conPar.checked && telAcomp.value && telAcomp.value.length !== 10) { telAcomp.focus(); toast('El teléfono del acompañante debe tener 10 dígitos', 'error'); return false; }
    const c = {
      ...base, nombre: n, edad: edad.value === '' ? null : Number(edad.value), telefono: tel.value,
      diabetes: diab.checked, hipertension: hiper.checked, notas: notas.value.trim(), ...conGraduacion(base, grad), ...(privacidad || base.privacidad ? { privacidad } : {}), ...sucursalDe(suc, base),
      parentesco: conPar.checked ? { acompanante: acomp.value.trim(), telefono: telAcomp.value, relacion: relacion.value } : null,
    };
    await db.guardar('clientes', c);
    toast('Cliente guardado', 'ok');
    await cb?.(c);
  }

  const modalCli = abrirModal({
    titulo: opciones.edita ? 'Editar cliente' : 'Agregar cliente', accionTitulo: opciones.edita ? null : buscar,
    cuerpo: h('div', { class: 'formulario' },
      h('label', { class: 'campo' }, h('span', {}, 'Nombre'), nombre),
      h('div', { class: 'fila-2' }, h('label', { class: 'campo', style: { maxWidth: '7rem' } }, h('span', {}, 'Edad'), edad), h('label', { class: 'campo' }, h('span', {}, 'Teléfono'), tel)),
      h('div', { class: 'fila-2' }, chk(diab, 'Diabetes'), chk(hiper, 'Hipertensión')),
      h('label', { class: 'campo' }, h('span', {}, 'Notas'), notas),
      suc ? h('label', { class: 'campo' }, h('span', {}, 'Sucursal'), suc) : null,
      btnGrad, resumen,
      chk(conPar, 'Parentesco'), bloquePar),
    acciones: [
      { texto: 'Cancelar' },
      opciones.quitar && cliente ? { texto: 'Quitar del recibo', onClick: () => opciones.quitar() } : null,
      opciones.secundario ? { texto: opciones.secundario.texto, onClick: () => guardar(opciones.secundario.alGuardar) } : null,
      { texto, clase: 'primario', onClick: () => guardar(alGuardar) },
    ].filter(Boolean),
  });
  modalCli.el.querySelector('.modal-acciones')?.classList.add('compactas');
}

/**
 * Lista "Añadir cliente al ticket" (como en el piloto): buscar, AÑADIR CLIENTE NUEVO y clientes recientes.
 * En negocios que no son óptica abre directo el formulario sencillo.
 * o: { actualId, sinAdicion, alPoner(c), alQuitar() }
 */
export async function elegirClienteRecibo(cfg, o = {}) {
  const perfil = await db.ajuste('perfil', '');
  const optica = perfil === 'optica' || perfil === 'mxoptica';
  const opts = { texto: 'Añadir al recibo', secundario: { texto: 'Añadir cliente', alGuardar: () => toast('Cliente agregado', 'ok') }, sinAdicion: !!o.sinAdicion, quitar: o.actualId ? o.alQuitar : null };
  if (!optica) return abrirFormCliente(cfg, o.actualId ? await db.obtener('clientes', o.actualId) : null, o.alPoner, opts);
  const todos = (await misClientes()).sort(recientes(await db.todos('ventas')));
  let f = '';
  const lista = h('div', { class: 'lista cli-lista' });
  const poner = (c) => { m.cerrar(); o.alPoner?.(c); };
  const editar = (c) => { m.cerrar(); abrirFormCliente(cfg, c, o.alPoner, { ...opts, quitar: c.id === o.actualId ? o.alQuitar : null }); };
  const fila = (c, actual) => h('div', { class: 'fila-lista cli-fila' + (actual ? ' actual' : '') },
    h('button', { class: 'fila-btn', type: 'button', onclick: () => poner(c) },
      h('strong', {}, c.nombre), h('div', { class: 'sub' }, [c.telefono || 'Sin teléfono', c.edad ? `${c.edad} años` : '', deSucursal(c)].filter(Boolean).join(' · '))),
    h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Editar cliente', onclick: () => editar(c) }, '✎'));
  const pintar = () => {
    const vis = todos.filter((c) => !f || norm(c.nombre + ' ' + (c.telefono || '')).includes(f)).slice(0, 80);
    const act = !f && o.actualId ? todos.find((c) => c.id === o.actualId) : null;
    lista.replaceChildren(...[
      !act && !f && o.actualNombre ? h('div', { class: 'cli-seccion' }, 'En este ticket') : null,
      !act && !f && o.actualNombre ? h('div', { class: 'cli-actual' }, h('div', { class: 'fila-lista' }, h('strong', {}, o.actualNombre)), o.alQuitar ? h('button', { class: 'btn chico', type: 'button', onclick: () => { m.cerrar(); o.alQuitar(); } }, 'Quitar del ticket') : null) : null,
      act ? h('div', { class: 'cli-seccion' }, 'En este ticket') : null,
      act ? h('div', { class: 'cli-actual' }, fila(act, true), o.alQuitar ? h('button', { class: 'btn chico', type: 'button', onclick: () => { m.cerrar(); o.alQuitar(); } }, 'Quitar del ticket') : null) : null,
      h('div', { class: 'cli-seccion' }, f ? 'Resultados' : 'Clientes recientes'),
      ...(vis.length ? vis.map((c) => fila(c)) : [h('p', { class: 'vacio' }, todos.length ? 'No hay resultados.' : 'Todavía no hay clientes.')])].filter(Boolean));
  };
  const m = abrirModal({
    titulo: 'Añadir cliente al ticket',
    cuerpo: h('div', {},
      h('input', { type: 'search', class: 'cli-buscar', placeholder: 'Buscar por nombre o teléfono…', autocomplete: 'off', oninput: (e) => { f = norm(e.target.value); pintar(); } }),
      h('button', { class: 'btn primario enorme cli-nuevo', type: 'button', onclick: () => { m.cerrar(); abrirFormCliente(cfg, null, o.alPoner, opts); } }, 'AÑADIR CLIENTE NUEVO'),
      o.permitirMostrador ? h('button', { class: 'btn enorme cli-nuevo', type: 'button', onclick: () => poner({ id: null, nombre: 'Cliente mostrador' }) }, 'CLIENTE MOSTRADOR') : null,
      lista),
    acciones: [{ texto: 'Cerrar' }],
  });
  m.el.firstChild.classList.add('modal-pantalla');
  pintar();
}

/** Lista para buscar un cliente que ya existe. alElegir(cliente); alCerrar() si no elige ninguno. */
export async function buscarCliente(alElegir, alCerrar, titulo) {
  const todos = (await misClientes()).sort(titulo ? recientes(await db.todos('ventas')) : (a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  let f = '', elegido = false;
  const lista = h('div', { class: 'lista corta' });
  const pintar = () => {
    const vis = todos.filter((c) => !f || norm(c.nombre + ' ' + (c.telefono || '')).includes(f)).slice(0, 50);
    lista.replaceChildren(...(vis.length ? vis.map((c) =>
      h('button', { class: 'fila-lista', type: 'button', onclick: () => { elegido = true; m.cerrar(); alElegir(c); } },
        h('div', {}, h('strong', {}, c.nombre), h('div', { class: 'sub' }, [c.telefono || 'Sin teléfono', deSucursal(c)].filter(Boolean).join(' · ')))))
      : [h('p', { class: 'vacio' }, todos.length ? 'No hay resultados.' : 'Todavía no hay clientes.')]));
  };
  const m = abrirModal({
    titulo: titulo || 'Buscar cliente',
    cuerpo: h('div', {}, h('input', { type: 'search', placeholder: 'Nombre o teléfono…', oninput: (e) => { f = norm(e.target.value); pintar(); } }), lista),
    acciones: [{ texto: 'Cerrar', onClick: () => { if (!elegido) alCerrar?.(); } }],
  });
  pintar();
}

export default {
  id: 'clientes',
  async render(root, ctx) {
    const { cfg } = ctx;
    let q = '';
    const lista = h('div', { class: 'lista' });
    const buscar = h('input', { type: 'search', placeholder: 'Buscar por nombre o teléfono…', oninput: (e) => { q = norm(e.target.value); pintar(); } });
    let clientes = [], ventas = [];

    async function cargar() { [clientes, ventas] = await Promise.all([misClientes(), db.todos('ventas')]); ventas = ventas.filter((v) => puedeVerRegistro(cfg, ctx.usuario, v)); pintar(); }
    function resumenDe(c) {
      const vs = ventas.filter((v) => v.clienteId === c.id && v.estado === 'completada');
      return { n: vs.length, total: vs.reduce((a, v) => a + v.total, 0), ult: vs.map((v) => v.fecha).sort().pop() };
    }
    function pintar() {
      const vis = clientes.filter((c) => !q || norm(c.nombre + ' ' + (c.telefono || '')).includes(q)).sort(recientes(ventas)), ults = ultimaVenta(ventas);
      lista.replaceChildren(...(vis.length ? vis.map((c) => {
        const r = resumenDe(c), ultima = ults.get(c.id);
        return h('button', { class: 'fila-lista', type: 'button', onclick: () => detalle(c) },
          h('div', { class: 'crece' }, h('strong', {}, c.nombre), h('div', { class: 'sub' }, [c.telefono, c.email].filter(Boolean).join(' · ') || 'Sin datos de contacto'), eligeSucursal() ? h('div', { class: 'sub' }, deSucursal(c)) : null),
          h('div', { class: 'der' }, h('strong', {}, money(r.total)), h('div', { class: 'sub' }, `${r.n} compra${r.n === 1 ? '' : 's'}`), ultima ? h('div', { class: 'sub' }, fmtFecha(ultima)) : null));
      }) : [h('p', { class: 'vacio' }, clientes.length ? 'No hay resultados.' : 'Todavía no hay clientes. Toca “Nuevo cliente”.')]));
    }
    function detalle(c) {
      const vs = ventas.filter((v) => v.clienteId === c.id).sort((a, b) => b.fecha.localeCompare(a.fecha));
      const m = abrirModal({
        titulo: c.nombre,
        cuerpo: h('div', {},
          h('p', {}, [c.telefono && '📞 ' + c.telefono, c.email && '✉️ ' + c.email].filter(Boolean).join('   ') || 'Sin datos de contacto'),
          eligeSucursal() ? h('p', { class: 'sub' }, deSucursal(c)) : null,
          c.edad ? h('p', {}, c.edad + ' años' + (c.diabetes ? ' · Diabetes' : '') + (c.hipertension ? ' · Hipertensión' : '')) : (c.diabetes || c.hipertension ? h('p', {}, [c.diabetes && 'Diabetes', c.hipertension && 'Hipertensión'].filter(Boolean).join(' · ')) : null),
          c.privacidad ? h('p', { class: 'sub' }, `Aceptó el aviso de privacidad: ${fmtFecha(c.privacidad.fecha)}${c.privacidad.por ? ' · ' + c.privacidad.por : ''}`) : null,
          c.parentesco ? h('p', { class: 'sub' }, 'Acompañante: ' + [c.parentesco.acompanante, c.parentesco.relacion && '(' + c.parentesco.relacion + ')', c.parentesco.telefono].filter(Boolean).join(' ')) : null,
          c.notas ? h('p', { class: 'sub' }, '📝 ' + c.notas) : null,
          expediente(cfg, c, async () => { m.cerrar(); await cargar(); const n = clientes.find((x) => x.id === c.id); if (n) detalle(n); }),
          h('h3', {}, 'Compras'),
          vs.length ? h('div', { class: 'lista' }, vs.slice(0, 30).map((v) => filaRecibo(cfg, v, () => abrirVenta(cfg, v.id, () => { m.cerrar(); cargar(); }), false))) : h('p', { class: 'vacio' }, 'Aún no ha comprado.')),
        acciones: [
          conexion()?.rol === 'vendedor' ? null : { texto: 'Eliminar', clase: 'peligro', onClick: async () => {
            if (!(await confirmar(`¿Eliminar a ${c.nombre}? Sus recibos se conservan.`, { si: 'Eliminar', peligro: true }))) return false;
            await db.borrar('clientes', c.id); toast('Cliente eliminado'); cargar();
          } },
          { texto: 'Cerrar', clase: 'primario' },
        ].filter(Boolean),
      });
    }

    root.replaceChildren(h('div', { class: 'vista' },
      h('div', { class: 'vista-cab con-nav' }, h('h1', {}, 'Clientes'), navConfig(), h('button', { class: 'btn primario', type: 'button', onclick: () => abrirFormCliente(cfg, null, cargar, { texto: 'Añadir cliente' }) }, '+ Nuevo cliente')),
      buscar, lista));
    await cargar();
  },
};

/** Tabla de graduación (Sph / Cyl / Eje / ADD, una fila por ojo): igual en el formulario y en el recibo. */
export function tablaGraduacion(g, props = {}) {
  if (!g || !(g.od || g.oi)) return null;
  const sg = (v) => (v == null || v === '' ? '—' : (Number(v) > 0 ? '+' : Number(v) < 0 ? '−' : '') + Math.abs(Number(v)).toFixed(2));
  const fila = (ojo, x) => h('tr', {}, h('th', {}, ojo), h('td', {}, sg(x?.esf)), h('td', {}, sg(x?.cil)), h('td', {}, x?.eje == null || x?.eje === '' ? '—' : x.eje + '°'), h('td', {}, sg(x?.add)));
  return h('table', { class: 'ra-grad-tabla', ...props },
    h('thead', {}, h('tr', {}, h('th', {}), ['Sph', 'Cyl', 'Eje', 'ADD'].map((t) => h('th', {}, t)))),
    h('tbody', {}, fila('OD', g.od), fila('OI', g.oi)));
}
