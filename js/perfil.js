// Primer arranque: el asistente de bienvenida deja la app lista para un negocio nuevo.
// Cada tipo de negocio tiene un archivo en config/perfiles/ con categorías y artículos de ejemplo.
import * as db from './db.js';
import { h } from './util.js';
import { cargarCatalogoInicial } from './respaldo.js';
import { conexion, servidorPropio, unirse } from './servidor.js';
import { estadoSinc, sincronizar } from './sinc.js';

export const TIPOS = [['optica', '👓', 'Óptica'], ['salon', '🎉', 'Salón de eventos'], ['cafeteria', '☕', 'Cafetería'], ['taqueria', '🌮', 'Taquería'], ['restaurante', '🍽️', 'Restaurante'], ['vacio', '➕', 'Otro (empiezo vacío)']];

async function leerPerfil(id) {
  const r = await fetch(`config/perfiles/${id}.json`, { cache: 'no-cache' });
  if (!r.ok) throw new Error('No encontré ese tipo de negocio');
  return r.json();
}

/** Guarda el tipo de negocio y sus datos básicos. Con `respetar` no pisa lo que el dueño ya haya escrito. */
export async function aplicarPerfil(id, { nombre, logo, conEjemplos = true, respetar = false } = {}) {
  const base = id === 'vacio' ? {} : await leerPerfil(id);
  const propios = await db.ajuste('negocio', {});
  const nuevo = { nombre: nombre || base.negocio?.nombre || 'Mi negocio', logo: logo ?? base.negocio?.logo ?? '' };
  await db.guardarAjuste('negocio', respetar ? { ...nuevo, ...propios } : { ...propios, ...nuevo });
  await db.guardarAjuste('perfil', id);
  if (conEjemplos && id !== 'vacio') await cargarCatalogoInicial();
}

export async function reducirLogo(archivo, max = 500) {
  const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(archivo); });
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('No pude leer esa imagen')); img.src = url; });
  const w = Math.min(max, img.width), c = document.createElement('canvas');
  c.width = w; c.height = Math.round((img.height * w) / img.width);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

/** Si el equipo es nuevo muestra la bienvenida; si ya tenía datos (MX Óptica) los conserva. */
export async function asegurarPerfil(contenedor) {
  if (await db.ajuste('perfil', null)) return;
  const url = new URLSearchParams(location.search).get('perfil');
  if (url && /^[a-z]+$/.test(url)) {
    try { await aplicarPerfil(url, { conEjemplos: false }); history.replaceState(null, '', location.pathname + location.hash); return; } catch { /* sigue al asistente */ }
  }
  const hayDatos = (await db.todos('productos')).length || (await db.todos('ventas')).length || (await db.ajuste('personal', [])).length;
  if (hayDatos) { await aplicarPerfil('mxoptica', { conEjemplos: false, respetar: true }); return; }
  const srv = await servidorPropio();
  if (srv?.reclamado) return conectar(contenedor, srv);
  await bienvenida(contenedor);
}

/** Celular nuevo en la dirección del negocio: con el código del dueño baja todo y queda listo. */
function conectar(contenedor, srv) {
  return new Promise((resolver) => {
    const codigo = h('input', { type: 'text', class: 'grande', placeholder: 'XXXX XXXX', maxlength: 12, autocomplete: 'off', autocapitalize: 'characters', 'aria-label': 'Código' }), msg = h('div', { class: 'pin-msg', role: 'alert' });
    const ir = async () => {
      if (codigo.value.replace(/[^a-z0-9]/gi, '').length !== 8) { msg.textContent = 'El código tiene 8 letras y números'; codigo.focus(); return; }
      boton.disabled = true; msg.textContent = '';
      try {
        if (!conexion()) await unirse(srv.url, codigo.value);
        boton.textContent = 'Bajando tus datos…';
        for (let i = 0; i < 40 && !(await estadoSinc()).listo; i++) { if (i) await new Promise((r) => setTimeout(r, 1500)); await sincronizar(); }
        if (!(await estadoSinc()).listo) throw new Error('Se conectó, pero faltan datos. Revisa el internet y vuelve a tocar Conectar.');
        await aplicarPerfil(srv.perfil || 'vacio', { conEjemplos: false, respetar: true });
        resolver();
      } catch (e) { msg.textContent = e.message; boton.disabled = false; boton.textContent = 'Conectar'; }
    };
    const boton = h('button', { class: 'btn primario enorme', type: 'button', onclick: ir }, 'Conectar');
    contenedor.replaceChildren(h('div', { class: 'bienvenida' },
      h('img', { src: 'icons/icon-192.png', alt: '', class: 'bienv-marca' }), h('h1', {}, 'Conecta este aparato'),
      h('p', { class: 'sub' }, 'Pide el código al dueño. Lo saca en su celular: Configuración → Equipos conectados → Agregar aparato.'),
      h('label', { class: 'campo' }, h('span', {}, 'Código'), codigo), msg, boton));
  });
}

function bienvenida(contenedor) {
  return new Promise((resolver) => {
    let tipo = '', logo = '';
    const nombre = h('input', { type: 'text', placeholder: 'Ej. Taquería El Güero', autocomplete: 'off', class: 'grande' });
    const ejemplos = h('input', { type: 'checkbox', checked: true });
    const msg = h('div', { class: 'pin-msg', role: 'alert' });
    const vistaLogo = h('img', { class: 'bienv-logo', alt: '', hidden: true });
    const archivo = h('input', { type: 'file', accept: 'image/*', onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { logo = await reducirLogo(f); vistaLogo.src = logo; vistaLogo.hidden = false; } catch (er) { msg.textContent = er.message; }
    } });
    const tarjetas = TIPOS.map(([id, emoji, texto]) => h('button', { type: 'button', class: 'bienv-tipo', 'data-tipo': id, onclick: () => {
      tipo = id; tarjetas.forEach((t) => t.classList.toggle('on', t.dataset.tipo === id)); ejemplos.disabled = id === 'vacio'; msg.textContent = '';
    } }, h('span', { class: 'bienv-emoji' }, emoji), h('span', {}, texto)));
    const empezar = h('button', { class: 'btn primario enorme', type: 'button', onclick: async () => {
      if (!nombre.value.trim()) { msg.textContent = 'Escribe el nombre de tu negocio'; nombre.focus(); return; }
      if (!tipo) { msg.textContent = 'Elige qué tipo de negocio tienes'; return; }
      empezar.disabled = true; empezar.textContent = 'Preparando…';
      try {
        await aplicarPerfil(tipo, { nombre: nombre.value.trim(), logo, conEjemplos: ejemplos.checked && tipo !== 'vacio' });
        resolver();
      } catch (e) { msg.textContent = e.message; empezar.disabled = false; empezar.textContent = 'Empezar'; }
    } }, 'Empezar');
    contenedor.replaceChildren(h('div', { class: 'bienvenida' },
      h('img', { src: 'icons/icon-192.png', alt: '', class: 'bienv-marca' }),
      h('h1', {}, 'Bienvenido a Interactia'),
      h('p', { class: 'sub' }, 'Tu punto de venta. Unas preguntas y queda listo. Todo lo podrás cambiar después.'),
      h('label', { class: 'campo' }, h('span', {}, 'Nombre de tu negocio *'), nombre),
      h('div', { class: 'campo' }, h('span', {}, '¿Qué tipo de negocio es? *'), h('div', { class: 'bienv-tipos' }, tarjetas)),
      h('label', { class: 'campo campo-check' }, ejemplos, h('span', {}, 'Cargar artículos de ejemplo (los puedes cambiar o borrar)')),
      h('label', { class: 'campo' }, h('span', {}, 'Logotipo (opcional)'), archivo, vistaLogo),
      msg, empezar));
  });
}
