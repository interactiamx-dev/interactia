// Imagen o icono de un artículo (se ve en el Mostrador y en el Catálogo).
import { h } from './util.js';

// Iconos de óptica, siempre en turquesa (color definido en css/app.css: .art-ico).
export const ICONOS_OPTICA = [
  ['armazon', 'Armazón', 'M2 14a4 4 0 108 0 4 4 0 00-8 0zM14 14a4 4 0 108 0 4 4 0 00-8 0zM10 14h4M2 14l2-7M22 14l-2-7'],
  ['sol', 'Lentes de sol', 'M3 9h18l-1 6a3 3 0 01-3 2h-2a3 3 0 01-3-3 3 3 0 00-2 0 3 3 0 01-3 3H7a3 3 0 01-3-2z'],
  ['mica', 'Mica', 'M12 4c4 0 8 3.5 8 8s-4 8-8 8-8-3.5-8-8 4-8 8-8zM8 10a5 5 0 013-2'],
  ['ojo', 'Ojo', 'M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12zM12 9a3 3 0 100 6 3 3 0 000-6z'],
  ['examen', 'Examen de la vista', 'M4 5h16M7 10h10M9 15h6M11 20h2'],
  ['contacto', 'Lente de contacto', 'M4 14a8 8 0 0116 0zM6 17.5h12'],
  ['liquido', 'Líquido', 'M9 3h6v3H9zM8 6h8l1 3v10a2 2 0 01-2 2H9a2 2 0 01-2-2V9zM10 13h4'],
  ['pano', 'Paño de limpieza', 'M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM19 15l1 2 2 1-2 1-1 2-1-2-2-1 2-1z'],
  ['estuche', 'Estuche', 'M3 8a2 2 0 012-2h14a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 11h18M10 11v2h4v-2'],
  ['ajuste', 'Ajuste o reparación', 'M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z'],
  ['cordon', 'Cordón', 'M7 3c-2 4-2 10 2 14a4 4 0 006 0c4-4 4-10 2-14M7 3h10'],
  ['etiqueta', 'Etiqueta', 'M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82zM7 7h.01'],
  ['paquete', 'Paquete', 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8'],
  ['trabajo', 'Trabajo en laboratorio', 'M9 3h6v3H9zM6 5H5a1 1 0 00-1 1v14a1 1 0 001 1h14a1 1 0 001-1V6a1 1 0 00-1-1h-1M8 11h8M8 15h5'],
];

export function iconoOptica(id, tam = 24) {
  const d = ICONOS_OPTICA.find(([k]) => k === id)?.[2];
  if (!d) return null;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: tam, height: tam, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); svg.append(path);
  return svg;
}

/** Lo que se dibuja junto al nombre del artículo: su imagen, o su icono, o nada. */
export function visualArticulo(p, tam = 44) {
  if (p.imagen) return h('img', { class: 'art-img', src: p.imagen, alt: '', width: tam, height: tam, loading: 'lazy' });
  const ic = p.icono && iconoOptica(p.icono, Math.round(tam * 0.62));
  return ic ? h('span', { class: 'art-ico', style: { width: tam + 'px', height: tam + 'px' } }, ic) : null;
}

function reducir(archivo, lado = 240) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, lado / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src); res(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => rej(new Error('No pude leer esa imagen'));
    img.src = URL.createObjectURL(archivo);
  });
}

/** Editor para el formulario del artículo: subir una imagen o elegir un icono. */
export function editorImagen(actual = {}) {
  let imagen = actual.imagen || '', icono = actual.icono || '';
  const previa = h('div', { class: 'imagen-previa' });
  const rejilla = h('div', { class: 'iconos-rejilla', role: 'group', 'aria-label': 'Iconos de óptica' });
  const quitar = h('button', { class: 'btn chico', type: 'button', onclick: () => { imagen = ''; icono = ''; pintar(); } }, 'Quitar');
  const archivo = h('input', { type: 'file', accept: 'image/*', onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { imagen = await reducir(f); icono = ''; pintar(); } catch (er) { previa.textContent = er.message; }
    e.target.value = '';
  } });
  function pintar() {
    const v = visualArticulo({ imagen, icono }, 72);
    previa.replaceChildren(v || h('span', { class: 'sub' }, 'Sin imagen ni icono'));
    quitar.hidden = !imagen && !icono;
    rejilla.replaceChildren(...ICONOS_OPTICA.map(([id, nombre]) => h('button', {
      type: 'button', class: 'icono-op' + (id === icono && !imagen ? ' on' : ''), title: nombre, 'aria-label': nombre, 'aria-pressed': String(id === icono && !imagen),
      onclick: () => { icono = id; imagen = ''; pintar(); },
    }, iconoOptica(id, 26))));
  }
  pintar();
  return {
    el: h('div', { class: 'editor-imagen' },
      h('div', { class: 'imagen-fila' }, previa, h('div', {}, h('label', { class: 'campo' }, h('span', {}, 'Subir una imagen'), archivo), quitar)),
      h('p', { class: 'sub' }, 'O elige un icono:'), rejilla),
    leer: () => ({ imagen, icono }),
  };
}
