import { cargarConfig, aplicarTema } from './config.js';
import { configurarMoneda, h, toast } from './util.js';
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
  aplicarTema(cfg.ui);
  configurarMoneda(cfg.app.moneda);
  document.title = `${cfg.app.negocio.nombre} · Interactia`;
  navigator.storage?.persist?.().catch(() => {});

  const menu = cfg.ui.menu.filter((m) => m.activo !== false && VISTAS[m.id]);
  const contenido = h('main', { id: 'contenido' });
  const nav = h('nav', { class: 'menu', 'aria-label': 'Secciones' });
  const aviso = h('div', { class: 'aviso-top', hidden: true });
  const estadoRed = h('span', { class: 'red' });
  app.replaceChildren(h('div', { class: 'marco' },
    h('header', { class: 'cab' }, h('strong', { class: 'marca' }, cfg.app.negocio.nombre), estadoRed),
    aviso, nav, contenido));

  const ctx = { cfg, recargar: () => mostrar(actual) };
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
    if (!VISTAS[id] || !menu.some((m) => m.id === id)) id = cfg.ui.inicio in VISTAS ? cfg.ui.inicio : menu[0].id;
    actual = id;
    nav.replaceChildren(...menu.map((m) => h('a', { href: '#' + m.id, class: m.id === id ? 'activo' : '', 'aria-current': m.id === id ? 'page' : null },
      h('span', { class: 'ico', 'aria-hidden': 'true' }, m.icono), h('span', {}, cfg.t('menu.' + m.id, m.texto)))));
    try { await VISTAS[id].render(contenido, ctx); }
    catch (e) { console.error(e); contenido.replaceChildren(h('div', { class: 'vista' }, h('h1', {}, 'Algo salió mal'), h('p', {}, e.message))); toast('Error: ' + e.message, 'error'); }
    revisarRespaldo();
  }
  addEventListener('hashchange', () => mostrar(location.hash.slice(1)));
  await mostrar(location.hash.slice(1));
}

iniciar();

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Sin modo sin-internet:', e)));
}
