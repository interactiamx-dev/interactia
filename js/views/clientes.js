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

const SIN_GRAD = () => ({ origen: 'nueva', od: {}, oi: {} });
const f2 = (n, signo) => (n == null ? '—' : (signo && n > 0 ? '+' : '') + Number(n).toFixed(2));

/** Texto corto de una graduación: OD +1.50 −0.75 × 90 · OI … */
export function resumenGraduacion(g) {
  if (!g) return '';
  const ojo = (n, o) => (o && Object.values(o).some((v) => v != null) ? `${n} ${f2(o.esf, true)} ${f2(o.cil, true)} × ${o.eje ?? '—'}${o.add != null ? ' · Add ' + f2(o.add, true) : ''}` : '');
  return [ojo('OD', g.od), ojo('OI', g.oi)].filter(Boolean).join('   ');
}

/** Ventana "Graduación": ojo derecho (OD) y ojo izquierdo (OI). alGuardar(graduacion). */
export function abrirGraduacion(cfg, nombre, grad, alGuardar) {
  const g = grad || SIN_GRAD();
  const orig = cfg.flujos.clientes_form?.origenes_receta || [{ id: 'nueva', nombre: 'Graduación nueva', ayuda: 'Examen de {negocio}' }];
  const ayudaDe = (id) => (orig.find((o) => o.id === id)?.ayuda || '').replace('{negocio}', cfg.app.negocio.nombre);
  const ayuda = h('p', { class: 'sub' }, ayudaDe(g.origen));
  const origen = h('select', { onchange: () => { ayuda.textContent = ayudaDe(origen.value); } }, orig.map((o) => h('option', { value: o.id, selected: o.id === g.origen }, o.nombre)));
  const cajas = {};
  const campo = (ojo, id, etiqueta, signo) => {
    const v = g[ojo]?.[id];
    const inp = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '—', value: v == null ? '' : String(Math.abs(v)), class: 'grad-num' });
    let negativo = v != null && v < 0;
    const sig = signo ? h('button', { type: 'button', class: 'grad-signo', 'aria-label': 'Cambiar entre + y −', onclick: () => { negativo = !negativo; sig.textContent = negativo ? '−' : '+'; } }, negativo ? '−' : '+') : null;
    cajas[ojo + id] = { inp, signo: () => (signo ? (negativo ? -1 : 1) : id === 'cil' ? -1 : 1) };
    return h('div', { class: 'campo' }, h('span', {}, etiqueta), h('div', { class: 'grad-fila' }, sig, inp));
  };
  const col = (ojo, titulo) => h('div', { class: 'grad-col' }, h('h3', {}, titulo),
    campo(ojo, 'esf', 'Esfera', true), campo(ojo, 'cil', 'Cilindro', false), campo(ojo, 'eje', 'Eje', false), campo(ojo, 'add', 'Adición', false));
  const leer = () => {
    const sal = { origen: origen.value, od: {}, oi: {}, fecha: new Date().toISOString() };
    for (const ojo of ['od', 'oi']) {
      for (const [id, max] of [['esf', 20], ['cil', 8], ['eje', 180], ['add', 4]]) {
        const caja = cajas[ojo + id];
        const t = caja.inp.value.replace(',', '.').trim();
        if (t === '') { sal[ojo][id] = null; continue; }
        const n = Number(t);
        const nom = `${id === 'esf' ? 'Esfera' : id === 'cil' ? 'Cilindro' : id === 'eje' ? 'Eje' : 'Adición'} ${ojo.toUpperCase()}`;
        if (!Number.isFinite(n) || Math.abs(n) > max) return { error: `${nom}: debe estar entre 0 y ${max}` };
        if (id !== 'eje' && Math.round(n * 4) !== n * 4) return { error: `${nom}: usa pasos de 0.25` };
        if (id === 'eje' && !Number.isInteger(n)) return { error: `${nom}: el eje es un número entero` };
        sal[ojo][id] = id === 'eje' ? n : n === 0 ? 0 : n * caja.signo();
      }
      if (sal[ojo].cil != null && sal[ojo].cil !== 0 && sal[ojo].eje == null) return { error: `Falta el eje del ${ojo.toUpperCase()}` };
    }
    return { grad: sal };
  };
  abrirModal({
    titulo: 'Graduación',
    cuerpo: h('div', {},
      h('div', { class: 'grad-cab' }, h('strong', {}, nombre || 'Cliente'), h('div', { class: 'sub' }, 'Pendiente de asignar a un lente')),
      h('label', { class: 'campo' }, h('span', {}, 'Origen de la receta'), origen), ayuda,
      h('div', { class: 'grad-cols' }, col('od', 'OD'), col('oi', 'OI'))),
    acciones: [
      { texto: 'Cancelar' },
      { texto: 'Guardar graduación', clase: 'primario', onClick: () => {
        const r = leer();
        if (r.error) { toast(r.error, 'error'); return false; }
        alGuardar?.(r.grad);
      } },
    ],
  });
}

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
          const c = { ...(cliente || { id: uid(), creado: new Date().toISOString() }), ...f.leer(), extra: fe ? fe.leer() : cliente?.extra || {} };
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
  let grad = base.graduacion || null;
  const nombre = h('input', { type: 'text', value: base.nombre || '', autocomplete: 'off' });
  const edad = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 120, value: base.edad ?? '' });
  const tel = h('input', { type: 'tel', inputmode: 'numeric', maxlength: 10, value: base.telefono || '', oninput: (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10); } });
  const diab = h('input', { type: 'checkbox', checked: !!base.diabetes });
  const hiper = h('input', { type: 'checkbox', checked: !!base.hipertension });
  const par = base.parentesco || {};
  const conPar = h('input', { type: 'checkbox', checked: !!base.parentesco, onchange: () => { bloquePar.hidden = !conPar.checked; } });
  const acomp = h('input', { type: 'text', value: par.acompanante || '', autocomplete: 'off' });
  const telAcomp = h('input', { type: 'tel', inputmode: 'numeric', maxlength: 10, placeholder: '10 dígitos', value: par.telefono || '', oninput: (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10); } });
  const relacion = h('select', {}, [h('option', { value: '' }, 'Seleccionar'), ...rel.map((r) => h('option', { value: r, selected: r === par.relacion }, r))]);
  const bloquePar = h('div', { hidden: !base.parentesco },
    h('label', { class: 'campo' }, h('span', {}, 'Acompañante'), acomp),
    h('label', { class: 'campo' }, h('span', {}, 'Teléfono del acompañante (opcional)'), telAcomp),
    h('label', { class: 'campo' }, h('span', {}, 'Relación'), relacion));
  const btnGrad = h('button', { type: 'button', class: 'btn-enlace', onclick: () => abrirGraduacion(cfg, nombre.value.trim(), grad, (g) => { grad = g; pintarGrad(); }) });
  const resumen = h('p', { class: 'sub' });
  const pintarGrad = () => { btnGrad.textContent = grad ? 'Editar graduación' : 'Agregar graduación'; resumen.textContent = resumenGraduacion(grad); resumen.hidden = !resumen.textContent; };
  pintarGrad();
  const chk = (inp, txt) => h('label', { class: 'campo campo-check' }, inp, h('span', {}, txt));

  abrirModal({
    titulo: 'Agregar cliente', accionTitulo: buscar,
    cuerpo: h('div', { class: 'formulario' },
      h('label', { class: 'campo' }, h('span', {}, 'Nombre'), nombre),
      h('div', { class: 'fila-2' }, h('label', { class: 'campo', style: { maxWidth: '7rem' } }, h('span', {}, 'Edad'), edad), h('label', { class: 'campo' }, h('span', {}, 'Teléfono'), tel)),
      h('div', { class: 'fila-2' }, chk(diab, 'Diabetes'), chk(hiper, 'Hipertensión')),
      btnGrad, resumen,
      chk(conPar, 'Parentesco'), bloquePar),
    acciones: [
      { texto: 'Cancelar' },
      opciones.quitar && cliente ? { texto: 'Quitar del recibo', onClick: () => opciones.quitar() } : null,
      { texto, clase: 'primario', onClick: async () => {
        const n = nombre.value.trim();
        if (!n) { nombre.focus(); toast('Falta llenar: Nombre', 'error'); return false; }
        if (tel.value && tel.value.length !== 10) { tel.focus(); toast('El teléfono debe tener 10 dígitos', 'error'); return false; }
        if (conPar.checked && telAcomp.value && telAcomp.value.length !== 10) { telAcomp.focus(); toast('El teléfono del acompañante debe tener 10 dígitos', 'error'); return false; }
        const c = {
          ...base, nombre: n, edad: edad.value === '' ? null : Number(edad.value), telefono: tel.value,
          diabetes: diab.checked, hipertension: hiper.checked, graduacion: grad,
          parentesco: conPar.checked ? { acompanante: acomp.value.trim(), telefono: telAcomp.value, relacion: relacion.value } : null,
        };
        await db.guardar('clientes', c);
        toast('Cliente guardado', 'ok');
        await alGuardar?.(c);
      } },
    ].filter(Boolean),
  });
}

/** Lista para buscar un cliente que ya existe. alElegir(cliente); alCerrar() si no elige ninguno. */
export async function buscarCliente(alElegir, alCerrar) {
  const todos = (await db.todos('clientes')).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  let f = '', elegido = false;
  const lista = h('div', { class: 'lista corta' });
  const pintar = () => {
    const vis = todos.filter((c) => !f || norm(c.nombre + ' ' + (c.telefono || '')).includes(f)).slice(0, 50);
    lista.replaceChildren(...(vis.length ? vis.map((c) =>
      h('button', { class: 'fila-lista', type: 'button', onclick: () => { elegido = true; m.cerrar(); alElegir(c); } },
        h('div', {}, h('strong', {}, c.nombre), h('div', { class: 'sub' }, c.telefono || 'Sin teléfono'))))
      : [h('p', { class: 'vacio' }, todos.length ? 'No hay resultados.' : 'Todavía no hay clientes.')]));
  };
  const m = abrirModal({
    titulo: 'Buscar cliente',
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
          c.edad ? h('p', {}, c.edad + ' años' + (c.diabetes ? ' · Diabetes' : '') + (c.hipertension ? ' · Hipertensión' : '')) : (c.diabetes || c.hipertension ? h('p', {}, [c.diabetes && 'Diabetes', c.hipertension && 'Hipertensión'].filter(Boolean).join(' · ')) : null),
          c.graduacion && resumenGraduacion(c.graduacion) ? h('p', {}, '👓 ', resumenGraduacion(c.graduacion)) : null,
          c.parentesco ? h('p', { class: 'sub' }, 'Acompañante: ' + [c.parentesco.acompanante, c.parentesco.relacion && '(' + c.parentesco.relacion + ')', c.parentesco.telefono].filter(Boolean).join(' ')) : null,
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
