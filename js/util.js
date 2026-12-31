// Utilidades de pantalla y formato. Sin dependencias.

export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (['value', 'checked', 'disabled', 'selected'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else e.append(c.nodeType ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return e;
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let fmtMoneda = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
export function configurarMoneda({ locale, codigo }) {
  fmtMoneda = new Intl.NumberFormat(locale, { style: 'currency', currency: codigo });
}
export const money = (centavos) => fmtMoneda.format((Number(centavos) || 0) / 100);
export const aCentavos = (texto) => {
  const n = parseFloat(String(texto ?? '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
export const MAX_PRECIO = 9900000; // $99,000.00 en centavos
export const conComas = (texto) => {
  let t = String(texto ?? '').replace(/[^0-9.]/g, '');
  const i = t.indexOf('.');
  let ent = i < 0 ? t : t.slice(0, i), dec = i < 0 ? null : t.slice(i + 1).replace(/\./g, '').slice(0, 2);
  ent = ent.replace(/^0+(?=\d)/, '');
  if (Number(ent || 0) > 99000) { ent = '99000'; dec = dec == null ? null : '00'; }
  if (ent === '99000' && dec && Number(dec) > 0) dec = '00';
  return (ent || (dec != null ? '0' : '')).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (dec != null ? '.' + dec : '');
};
export const dePesos = (centavos) => ((Number(centavos) || 0) / 100).toFixed(2);
export const num = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toString();

export const fmtFecha = (iso) =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
export const hoyISO = () => new Date().toISOString();
export const sello = () => {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
};
/** varios(1, 'artículo') → «1 artículo»; varios(3, 'artículo') → «3 artículos» */
export const varios = (n, cosa) => `${n} ${cosa}${n === 1 ? '' : 's'}`;
export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function toast(msg, tipo = 'info') {
  let cont = document.getElementById('toasts');
  if (!cont) { cont = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(cont); }
  const t = h('div', { class: 'toast ' + tipo }, msg);
  cont.append(t);
  setTimeout(() => t.remove(), tipo === 'error' ? 6000 : 3000);
}

/** Ventana emergente. acciones: [{texto, clase, onClick(cerrar) -> false para no cerrar}] */
export function abrirModal({ titulo, cuerpo, acciones = [], ancho, accionTitulo }) {
  const cerrar = () => fondo.remove();
  const barra = h('div', { class: 'modal-acciones' }, acciones.map((a) =>
    h('button', {
      class: 'btn ' + (a.clase || ''), type: 'button',
      onclick: async () => { if ((await a.onClick?.(cerrar)) !== false) cerrar(); },
    }, a.texto)));
  const fondo = h('div', { class: 'modal-fondo', onclick: (e) => { if (e.target === fondo) cerrar(); } },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', style: ancho ? { maxWidth: ancho } : null },
      h('div', { class: 'modal-titulo' }, h('h2', {}, titulo), h('span', { class: 'modal-titulo-btns' }, accionTitulo ? h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': accionTitulo.etiqueta, onclick: () => accionTitulo.onClick(cerrar) }, accionTitulo.icono) : null, h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Cerrar', onclick: cerrar }, '✕'))),
      h('div', { class: 'modal-cuerpo' }, cuerpo),
      acciones.length ? barra : null));
  document.body.append(fondo);
  const primero = fondo.querySelector('input:not([type=checkbox]),select,textarea');
  primero?.focus();
  return { cerrar, el: fondo };
}

export function confirmar(mensaje, { si = 'Sí', no = 'No', peligro = false } = {}) {
  return new Promise((res) => {
    let hecho = false;
    const fin = (v) => { if (!hecho) { hecho = true; res(v); } };
    const m = abrirModal({
      titulo: 'Confirmar', cuerpo: h('p', {}, mensaje),
      acciones: [{ texto: no, onClick: () => fin(false) }, { texto: si, clase: peligro ? 'peligro' : 'primario', onClick: () => fin(true) }],
    });
    m.el.addEventListener('click', (e) => { if (e.target === m.el) fin(false); });
  });
}

export function pedirValor({ titulo, etiqueta, valor = '', tipo = 'number', paso = 'any', texto = 'Aceptar' }) {
  return new Promise((res) => {
    let hecho = false;
    const fin = (v) => { if (!hecho) { hecho = true; res(v); } };
    const inp = h('input', { type: tipo, step: paso, inputmode: tipo === 'number' ? 'decimal' : 'text', value: valor, class: 'grande', onkeydown: (e) => { if (e.key === 'Enter') { fin(inp.value); m.cerrar(); } } });
    const m = abrirModal({
      titulo, cuerpo: h('label', { class: 'campo' }, h('span', {}, etiqueta), inp),
      acciones: [{ texto: 'Cancelar', onClick: () => fin(null) }, { texto, clase: 'primario', onClick: () => fin(inp.value) }],
    });
    m.el.addEventListener('click', (e) => { if (e.target === m.el) fin(null); });
    inp.select();
  });
}

/** Formulario hecho a partir de una lista de campos. Devuelve {el, leer(), validar()} */
export function formulario(campos, valores = {}) {
  const ctl = {};
  const filas = campos.map((c) => {
    const v = valores[c.id];
    let ent;
    if (c.tipo === 'si_no') ent = h('input', { type: 'checkbox', checked: !!v });
    else if (c.tipo === 'lista') ent = h('select', {}, [h('option', { value: '' }, '—'), ...(c.opciones || []).map((o) => {
      const [val, txt] = Array.isArray(o) ? o : [o?.id ?? o, o?.nombre ?? o];
      return h('option', { value: val, selected: String(v ?? '') === String(val) }, txt);
    })]);
    else if (c.tipo === 'area') ent = h('textarea', { rows: 3 }, v ?? '');
    else if (c.tipo === 'dinero') {
      ent = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: conComas(dePesos(v)), placeholder: '0.00' });
      // Al tocar el campo se quitan los ceros para escribir de una vez; al salir vuelven los centavos
      ent.addEventListener('focus', () => { if (aCentavos(ent.value) === 0) ent.value = ''; else if (/\.00$/.test(ent.value)) ent.value = ent.value.slice(0, -3); });
      ent.addEventListener('input', () => { ent.value = conComas(ent.value); });
      ent.addEventListener('blur', () => { ent.value = conComas(dePesos(Math.min(aCentavos(ent.value), MAX_PRECIO))); });
    }
    else ent = h('input', { type: { numero: 'number', fecha: 'date' }[c.tipo] || 'text', step: 'any', inputmode: c.tipo === 'numero' ? 'decimal' : null, value: v ?? '', placeholder: c.ayuda || '' });
    if (c.tipo === 'numero') {
      let cero = false;
      ent.addEventListener('focus', () => { cero = ent.value !== '' && Number(ent.value) === 0; if (cero) ent.value = ''; });
      ent.addEventListener('blur', () => { if (cero && ent.value === '') ent.value = '0'; cero = false; });
    }
    ctl[c.id] = ent;
    return h('label', { class: 'campo' + (c.tipo === 'si_no' ? ' campo-check' : '') },
      c.tipo === 'si_no' ? [ent, h('span', {}, c.etiqueta)] : [h('span', {}, c.etiqueta + (c.requerido ? ' *' : '')), ent]);
  });
  const leerUno = (c) => {
    const e = ctl[c.id];
    if (c.tipo === 'si_no') return e.checked;
    if (c.tipo === 'numero') return e.value === '' ? null : Number(e.value);
    if (c.tipo === 'dinero') return Math.min(aCentavos(e.value), MAX_PRECIO);
    return e.value.trim();
  };
  return {
    el: h('div', { class: 'formulario' }, filas),
    campo: (id) => ctl[id],
    leer: () => Object.fromEntries(campos.map((c) => [c.id, leerUno(c)])),
    validar() {
      for (const c of campos) {
        const v = leerUno(c);
        if (c.requerido && (v === '' || v == null)) { ctl[c.id].focus(); return `Falta llenar: ${c.etiqueta}`; }
      }
      return null;
    },
  };
}

export function descargar(nombre, contenido, tipo = 'application/json') {
  const blob = new Blob([contenido], { type: tipo + ';charset=utf-8' });
  const a = h('a', { href: URL.createObjectURL(blob), download: nombre });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function aCSV(filas) {
  const celda = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '\ufeff' + filas.map((f) => f.map(celda).join(',')).join('\r\n');
}

export const ordenarCategorias = (cs) => [...cs].sort((a, b) => (a.orden ?? 1e9) - (b.orden ?? 1e9) || a.nombre.localeCompare(b.nombre, 'es'));

const ICONOS = {
  ver: 'M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  editar: 'M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z',
  copiar: 'M9 9h11v11H9zM5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1',
  borrar: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6',
  atras: 'M19 12H5M12 19l-7-7 7-7',
  mas: 'M12 5v14M5 12h14',
  usuario: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM19 8v6M22 11h-6',
  sol: 'M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  luna: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z',
  casa: 'M3 11l9-8 9 8v10a1 1 0 01-1 1h-5v-7H9v7H4a1 1 0 01-1-1z',
  ocultar: 'M17.9 17.9A10.9 10.9 0 0112 19C5 19 1 12 1 12a18.5 18.5 0 015.1-5.9M9.9 4.2A9 9 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.2 3.2M14.1 14.1a3 3 0 11-4.2-4.2M1 1l22 22',
  archivar: 'M21 8v13H3V8M1 3h22v5H1zM10 12h4',
  aviso: 'M20 11V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h5M7 8h9M7 12h5M20.5 13.5a1.8 1.8 0 012.5 2.5L17 22l-3 1 1-3z',
  asa: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
};
/** Icono de línea (se pinta con el color del texto: currentColor). */
export function icono(nombre, tam = 22) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: tam, height: tam, fill: 'none', stroke: 'currentColor', 'stroke-width': nombre === 'asa' ? 3 : 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const path = document.createElementNS(ns, 'path'); path.setAttribute('d', ICONOS[nombre]); svg.append(path);
  return svg;
}

/** ¿El artículo pertenece a este botón (ej. Línea / Marca) de su categoría? Sin botón asignado cuenta para el primero. */
export const enBoton = (p, ejes, nombre) => (p.tab && ejes.some((e) => e.nombre === p.tab) ? p.tab === nombre : ejes[0]?.nombre === nombre);

/** Si no se ha decidido en el catálogo, los armazones de Línea preguntan solos (así funciona en todos los celulares). */
export const esRegalable = (p, cat) => p.regalable ?? (!!cat && /armaz/i.test(cat.nombre) && /l[ií]nea/i.test(cat.ejes?.[0]?.nombre || '') && enBoton(p, cat.ejes, cat.ejes[0].nombre));

// Nunca mostrar la palabra "null" (o "undefined"/"false") si un hijo viene vacío al armar pantallas.
for (const nombre of ['replaceChildren', 'append', 'prepend']) {
  const orig = Element.prototype[nombre];
  Element.prototype[nombre] = function (...hijos) { return orig.apply(this, hijos.filter((x) => x !== null && x !== undefined && x !== false)); };
}

// Teclado en pantalla: las ventanas se acomodan al espacio que queda libre (no quedan campos detrás del teclado)
// y la tecla azul del teclado muestra una palomita ("listo") en lugar de la flecha de siguiente.
{
  const vv = window.visualViewport;
  const ajustar = () => {
    const r = document.documentElement.style;
    r.setProperty('--vvh', (vv ? vv.height : innerHeight) + 'px');
    r.setProperty('--vvt', (vv ? vv.offsetTop : 0) + 'px');
  };
  vv?.addEventListener('resize', () => { ajustar(); document.activeElement?.scrollIntoView?.({ block: 'center' }); });
  vv?.addEventListener('scroll', ajustar);
  ajustar();
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (!t.matches?.('input, textarea')) return;
    if (t.tagName === 'INPUT' && !t.hasAttribute('enterkeyhint') && !['checkbox', 'radio', 'file', 'date', 'button'].includes(t.type)) t.setAttribute('enterkeyhint', 'done');
    setTimeout(() => t.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 350);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(e.target.type)) setTimeout(() => e.target.blur(), 0);
  });
}

/** Importe con comas, sin tope: 134560 → "1,345.60". */
export const importe = (centavos) => dePesos(centavos).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** Pone las comas mientras se escribe, sin mover el cursor de lugar. */
export function comasAlEscribir(inp) {
  const utiles = (t) => t.replace(/[^0-9.]/g, '').length;
  const antes = utiles(inp.value.slice(0, inp.selectionStart ?? inp.value.length));
  const [ent, ...dec] = inp.value.replace(/[^0-9.]/g, '').split('.');
  inp.value = ent.slice(0, 8).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (dec.length ? '.' + dec.join('').slice(0, 2) : '');
  let pos = 0; for (let n = 0; pos < inp.value.length && n < antes; pos++) if (inp.value[pos] !== ',') n++;
  if (document.activeElement === inp) inp.setSelectionRange(pos, pos);
}

/** Lista que se reordena: se deja pulsado un renglón (o se toma del asa ⠿) y se mueve arriba o abajo. */
export function hacerReordenable(lista, alSoltar) {
  let fila = null, reloj = null, y0 = 0, movio = false, tomada = false;
  // Al soltar una fila que se estaba moviendo no se abre nada
  lista.addEventListener('click', (e) => { if (!tomada) return; tomada = false; e.preventDefault(); e.stopPropagation(); }, true);
  const tomar = (f, id) => { fila = f; movio = false; tomada = true; f.classList.add('arrastrando'); try { lista.setPointerCapture(id); } catch { /* el dedo ya se levantó */ } navigator.vibrate?.(20); };
  lista.addEventListener('pointerdown', (e) => {
    const f = e.target.closest('[data-id]'); tomada = false; if (!f || e.target.closest('button:not(.fila-btn)')) return; // el nombre (fila-btn) sí deja mover
    y0 = e.clientY;
    if (e.target.closest('.asa')) tomar(f, e.pointerId); else reloj = setTimeout(() => tomar(f, e.pointerId), 300);
  });
  lista.addEventListener('pointermove', (e) => {
    if (!fila) { if (Math.abs(e.clientY - y0) > 8) clearTimeout(reloj); return; }
    const otras = [...lista.querySelectorAll('[data-id]')].filter((f) => f !== fila);
    const despues = otras.find((f) => { const r = f.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; }) || null;
    if (despues !== fila.nextElementSibling) { lista.insertBefore(fila, despues); movio = true; }
  });
  lista.addEventListener('touchmove', (e) => { if (fila) e.preventDefault(); }, { passive: false });
  lista.addEventListener('contextmenu', (e) => { if (fila) e.preventDefault(); });
  const soltar = () => {
    clearTimeout(reloj); if (!fila) return;
    fila.classList.remove('arrastrando'); fila = null;
    if (movio) alSoltar([...lista.querySelectorAll('[data-id]')].map((f) => f.dataset.id));
  };
  lista.addEventListener('pointerup', soltar); lista.addEventListener('pointercancel', soltar);
}

/** Botón grande para regresar al Mostrador desde las secciones del menú. */
export const navMostrador = () => h('button', { class: 'btn volver', type: 'button', onclick: () => { location.hash = 'venta'; } }, '← Mostrador');
/** Flecha para regresar y casita para ir al Mostrador: van arriba a la derecha en cada sección de Configuración. */
export const navConfig = (volverA = 'ajustes', texto = 'Volver a Configuración') => h('div', { class: 'cab-nav' },
  h('button', { class: 'btn-icono volver', type: 'button', 'aria-label': texto, 'data-volver': volverA, onclick: () => { location.hash = volverA; } }, icono('atras', 26)),
  h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Ir al Mostrador', onclick: () => { location.hash = 'venta'; } }, icono('casa')));
