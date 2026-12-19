import { cargarConfig, aplicarTema } from './config.js';
import { configurarMoneda, h, toast, abrirModal } from './util.js';
import { cargarPersonal, guardarPersonal, pedirAcceso, puedeVer, codigoValido, hashPin, nuevaSal } from './acceso.js';
import { diasDesdeRespaldo } from './respaldo.js';
import * as db from './db.js';
import venta from './views/venta.js';
import catalogo from './views/catalogo.js';
import inventario from './views/inventario.js';
import clientes from './views/clientes.js';
import reportes from './views/reportes.js';
import ajustes from './views/ajustes.js';

const VISTAS = Object.fromEntries([venta, catalogo, inventario, clientes, reportes, ajustes].map((v) => [v.id, v]));
const app = document.getElementById('app');

async function iniciar() {
  let cfg;
  try { cfg = await cargarConfig(); }
  catch (e) {
    app.replaceChildren(h('div', { class: 'error-config' }, h('h1', {}, 'No pude leer la configuración'), h('p', {}, e.message),
      h('p', {}, 'Revisa que los archivos de la carpeta config no tengan errores (una coma de más o de menos suele ser la causa).')));
    return;
  }
  const tema = aplicarTema(cfg.ui);
  configurarMoneda(cfg.app.moneda);
  document.title = `${cfg.app.negocio.nombre} · Interactia`;
  navigator.storage?.persist?.().catch(() => {});

  const menuTodo = cfg.ui.menu.filter((m) => m.activo !== false && VISTAS[m.id]);
  let menu = menuTodo;
  let usuario = null;
  const contenido = h('main', { id: 'contenido' });
  const nav = h('nav', { class: 'menu', 'aria-label': 'Secciones' });
  const aviso = h('div', { class: 'aviso-top', hidden: true });
  const estadoRed = h('span', { class: 'red' });
  const btnTema = h('button', { class: 'btn-cab', type: 'button', 'aria-label': 'Cambiar entre modo claro y oscuro', onclick: () => {
    const oscuro = document.documentElement.dataset.tema === 'oscuro';
    tema.cambiar(oscuro ? 'claro' : 'oscuro'); pintarTema();
  } });
  const btnUsuario = h('button', { class: 'btn-cab', type: 'button', hidden: true, onclick: () => bloquear() });
  const pintarTema = () => { btnTema.textContent = document.documentElement.dataset.tema === 'oscuro' ? '☀️ Claro' : '🌙 Oscuro'; };
  pintarTema();
  app.replaceChildren(h('div', { class: 'marco' },
    h('header', { class: 'cab' }, h('strong', { class: 'marca' }, cfg.app.negocio.nombre), h('div', { class: 'cab-der' }, estadoRed, btnTema, btnUsuario)),
    aviso, nav, contenido));

  const ctx = { cfg, get usuario() { return usuario; }, recargar: () => mostrar(actual) };
  let actual = null;

  function pintarRed() {
    const on = navigator.onLine;
    estadoRed.textContent = on ? '● En línea' : '● Sin internet (todo sigue funcionando)';
    estadoRed.className = 'red ' + (on ? 'on' : 'off');
  }
  addEventListener('online', pintarRed); addEventListener('offline', pintarRed); pintarRed();

  async function revisarRespaldo() {
    const cada = cfg.app.respaldo?.recordar_cada_dias ?? 7;
    const dias = await diasDesdeRespaldo();
    const hayDatos = (await db.todos('ventas')).length > 0;
    if (!hayDatos || (dias !== null && dias < cada)) { aviso.hidden = true; return; }
    aviso.hidden = false;
    aviso.replaceChildren('💾 ' + (dias === null ? 'Aún no has hecho un respaldo.' : `Hace ${dias} días que no haces un respaldo.`) + ' ',
      h('a', { href: '#ajustes' }, 'Hacerlo ahora'));
  }

  async function mostrar(id) {
    if (!VISTAS[id] || !menu.some((m) => m.id === id)) id = menu.some((m) => m.id === cfg.ui.inicio) ? cfg.ui.inicio : menu[0].id;
    actual = id;
    nav.replaceChildren(...menu.map((m) => h('a', { href: '#' + m.id, class: m.id === id ? 'activo' : '', 'aria-current': m.id === id ? 'page' : null },
      h('span', { class: 'ico', 'aria-hidden': 'true' }, m.icono), h('span', {}, cfg.t('menu.' + m.id, m.texto)))));
    try { await VISTAS[id].render(contenido, ctx); }
    catch (e) { console.error(e); contenido.replaceChildren(h('div', { class: 'vista' }, h('h1', {}, 'Algo salió mal'), h('p', {}, e.message))); toast('Error: ' + e.message, 'error'); }
    revisarRespaldo();
  }
  addEventListener('hashchange', () => mostrar(location.hash.slice(1)));

  // ---- Acceso por PIN (solo si ya hay personal dado de alta) ----
  async function recuperar(overlay, entrar) {
    const largo = cfg.flujos.acceso?.largo_pin || 4;
    const codigo = h('input', { type: 'text', placeholder: 'XXXX-XXXX', autocomplete: 'off', class: 'grande' });
    const nuevo = h('input', { type: 'password', inputmode: 'numeric', maxlength: largo, placeholder: `Nuevo PIN de ${largo} números`, autocomplete: 'off' });
    abrirModal({
      titulo: 'Recuperar acceso',
      cuerpo: h('div', { class: 'formulario' },
        h('label', { class: 'campo' }, h('span', {}, 'Código de recuperación (te lo dimos al crear tu PIN)'), codigo),
        h('label', { class: 'campo' }, h('span', {}, 'Nuevo PIN'), nuevo)),
      acciones: [{ texto: 'Cancelar' }, { texto: 'Cambiar PIN', clase: 'primario', onClick: async () => {
        if (!(await codigoValido(codigo.value))) { toast('Código incorrecto', 'error'); return false; }
        if (!new RegExp(`^\\d{${largo}}$`).test(nuevo.value)) { toast(`El PIN debe tener ${largo} números`, 'error'); return false; }
        const lista = await cargarPersonal();
        const otro = (await Promise.all(lista.map(async (e) => (await hashPin(nuevo.value, e.sal)) === e.pin))).some(Boolean);
        if (otro) { toast('Ese PIN ya lo usa otra persona', 'error'); return false; }
        const dueno = lista.find((e) => e.rol === 'dueno');
        if (!dueno) { toast('No hay un dueño dado de alta', 'error'); return false; }
        dueno.sal = nuevaSal(); dueno.pin = await hashPin(nuevo.value, dueno.sal);
        await guardarPersonal(lista);
        toast('PIN cambiado', 'ok'); entrar(dueno);
      } }],
    });
  }

  let temporizador;
  function armarInactividad() {
    clearTimeout(temporizador);
    const min = cfg.flujos.acceso?.bloquear_tras_minutos;
    if (!usuario || !min) return;
    temporizador = setTimeout(() => bloquear(), min * 60000);
  }
  ['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, armarInactividad, { passive: true }));

  async function entrar(lista) {
    usuario = await pedirAcceso(cfg, lista, { alRecuperar: recuperar });
    menu = menuTodo.filter((m) => puedeVer(cfg, usuario, m.id));
    btnUsuario.hidden = false;
    btnUsuario.textContent = `👤 ${usuario.nombre} · Cambiar`;
    armarInactividad();
    await mostrar(location.hash.slice(1));
  }
  async function bloquear() {
    const lista = await cargarPersonal();
    if (!lista.length) return;
    usuario = null; clearTimeout(temporizador);
    await entrar(lista);
  }
  ctx.bloquear = bloquear;

  const personal = await cargarPersonal();
  if (personal.length) { await entrar(personal); } else { await mostrar(location.hash.slice(1)); }
}

iniciar();

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Sin modo sin-internet:', e)));
}
