// Colores y tonos de un artículo (ej. Entintado). El precio es el mismo para todos.
import { h, abrirModal, toast } from './util.js';

const fotoImg = (src, tam = 56) => (src ? h('img', { src, alt: '', class: 'muestra', style: { width: tam + 'px', height: tam + 'px' } }) : h('span', { class: 'muestra vacia', style: { width: tam + 'px', height: tam + 'px' } }));
const clave = (c, t) => `${c}|${t}`;

/** Editor dentro del formulario del artículo. Devuelve {el, leer()} (leer() = null si no lleva colores y tonos). */
export function editorVariantes(actual) {
  const v = actual ? { colores: [...actual.colores], tonos: [...actual.tonos], fotos: { ...actual.fotos } } : { colores: [], tonos: [], fotos: {} };
  let activo = !!actual;
  let c = 0, t = 0;
  const cont = h('div', { class: 'variantes' });
  const marca = h('input', { type: 'checkbox', checked: activo, onchange: (e) => { activo = e.target.checked; if (activo && !v.colores.length) { v.colores.push('Color 1'); v.tonos.push('Tono 1'); } pintar(); } });

  function chips(lista, sel, alElegir, alAgregar, titulo) {
    return h('div', {}, h('div', { class: 'variantes-cab' }, h('h3', {}, titulo), h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Agregar ' + titulo, onclick: alAgregar }, '+')),
      h('div', { class: 'chips-var' }, lista.map((n, i) => h('button', { type: 'button', class: 'chip-var' + (i === sel ? ' on' : ''), onclick: () => alElegir(i) }, (i === sel ? '✓ ' : '') + n))));
  }
  function pintar() {
    if (!activo) { cont.replaceChildren(); return; }
    c = Math.min(c, v.colores.length - 1); t = Math.min(t, v.tonos.length - 1);
    const col = v.colores[c], ton = v.tonos[t];
    const nomC = h('input', { type: 'text', value: col, onchange: (e) => renombrar('colores', c, e.target.value) });
    const nomT = h('input', { type: 'text', value: ton, onchange: (e) => renombrar('tonos', t, e.target.value) });
    const archivo = h('input', { type: 'file', accept: 'image/*', onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      v.fotos[clave(col, ton)] = await reducir(f); pintar(); toast('Foto guardada para ' + col + ' · ' + ton, 'ok');
    } });
    cont.replaceChildren(
      h('div', { class: 'var-previa' }, fotoImg(v.fotos[clave(col, ton)], 64), h('div', {}, h('strong', {}, `${col} · ${ton}`), h('div', { class: 'sub' }, v.fotos[clave(col, ton)] ? 'Color orientativo' : 'Sin foto de muestra'))),
      chips(v.colores, c, (i) => { c = i; pintar(); }, () => { v.colores.push('Color ' + (v.colores.length + 1)); c = v.colores.length - 1; pintar(); }, 'Color'),
      chips(v.tonos, t, (i) => { t = i; pintar(); }, () => { v.tonos.push('Tono ' + (v.tonos.length + 1)); t = v.tonos.length - 1; pintar(); }, 'Tono'),
      h('label', { class: 'campo' }, h('span', {}, 'Nombre del color'), nomC),
      h('label', { class: 'campo' }, h('span', {}, 'Nombre del tono'), nomT),
      h('label', { class: 'campo' }, h('span', {}, 'Foto de la muestra'), archivo),
      h('div', { class: 'fila-acc' },
        v.colores.length > 1 ? h('button', { class: 'btn chico peligro', type: 'button', onclick: () => quitar('colores', c) }, 'Quitar este color') : null,
        v.tonos.length > 1 ? h('button', { class: 'btn chico peligro', type: 'button', onclick: () => quitar('tonos', t) }, 'Quitar este tono') : null),
      h('p', { class: 'sub' }, 'El precio y el costo son los mismos para todos los colores y tonos.'));
  }
  function renombrar(lista, i, nuevo) {
    nuevo = nuevo.trim(); if (!nuevo) return pintar();
    const viejo = v[lista][i]; v[lista][i] = nuevo;
    const f = {};
    for (const [k, val] of Object.entries(v.fotos)) { const [a, b] = k.split('|'); f[lista === 'colores' ? clave(a === viejo ? nuevo : a, b) : clave(a, b === viejo ? nuevo : b)] = val; }
    v.fotos = f; pintar();
  }
  function quitar(lista, i) {
    const n = v[lista][i]; v[lista].splice(i, 1);
    for (const k of Object.keys(v.fotos)) { const [a, b] = k.split('|'); if ((lista === 'colores' ? a : b) === n) delete v.fotos[k]; }
    pintar();
  }
  pintar();
  const el = h('div', {}, h('label', { class: 'campo-si' }, marca, ' Este artículo tiene colores y tonos'), cont);
  return { el, leer: () => (activo && v.colores.length && v.tonos.length ? v : null) };
}

function reducir(archivo, lado = 96) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const m = Math.min(img.width, img.height), k = document.createElement('canvas');
      k.width = k.height = lado;
      k.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, lado, lado);
      URL.revokeObjectURL(img.src); res(k.toDataURL('image/jpeg', 0.8));
    };
    img.src = URL.createObjectURL(archivo);
  });
}

/** Al vender: pide color y tono. Devuelve "Color · Tono" o null si cancela. */
export function elegirVariante(p) {
  return new Promise((res) => {
    const v = p.variantes; let c = 0, t = 0, hecho = false;
    const fin = (x) => { if (!hecho) { hecho = true; res(x); } };
    const cont = h('div', { class: 'variantes' });
    const pintar = () => cont.replaceChildren(
      h('div', { class: 'var-previa' }, fotoImg(v.fotos?.[clave(v.colores[c], v.tonos[t])], 64), h('strong', {}, `${v.colores[c]} · ${v.tonos[t]}`)),
      h('h3', {}, 'Color'), h('div', { class: 'chips-var' }, v.colores.map((n, i) => h('button', { type: 'button', class: 'chip-var' + (i === c ? ' on' : ''), onclick: () => { c = i; pintar(); } }, (i === c ? '✓ ' : '') + n))),
      h('h3', {}, 'Tono'), h('div', { class: 'chips-var' }, v.tonos.map((n, i) => h('button', { type: 'button', class: 'chip-var con-foto' + (i === t ? ' on' : ''), onclick: () => { t = i; pintar(); } }, fotoImg(v.fotos?.[clave(v.colores[c], n)], 40), (i === t ? '✓ ' : '') + n))));
    pintar();
    const m = abrirModal({ titulo: p.nombre, cuerpo: cont, acciones: [{ texto: 'Cancelar', onClick: () => fin(null) }, { texto: 'Agregar', clase: 'primario', onClick: () => fin(`${v.colores[c]} · ${v.tonos[t]}`) }] });
    m.el.addEventListener('click', (e) => { if (e.target === m.el) fin(null); });
  });
}
