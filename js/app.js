import { cargarConfig, aplicarTema } from './config.js';
import { configurarMoneda, h, toast, abrirModal, icono, varios } from './util.js';
import { elegirClienteRecibo } from './views/clientes.js';
import { ponerClienteEnRecibo, reciboConMonofocal, clienteDelRecibo, reciboRequiereCliente, nombreClienteRecibo } from './views/venta.js';
import { sesion, cargarPersonal, guardarPersonal, pedirAcceso, puedeVer, codigoValido, hashPin, nuevaSal, leerPregunta, respuestaValida, etiquetaSucursal } from './acceso.js';
import { diasDesdeRespaldo } from './respaldo.js';
import { prepararExistencias } from './existencias.js';
import { iniciarSinc, sincronizar } from './sinc.js';
import * as db from './db.js';
import { asegurarPerfil } from './perfil.js';
import { copiaAutomatica, respaldarAhora } from './drive.js';
import { veRecibos, abrirRecibos, ponerAlDia } from './servidor.js';
import { revisarRecordatorios, pagosVencidos, abrirRecordatorios } from './recordatorios.js';
import venta from './views/venta.js';
import catalogo from './views/catalogo.js';
import inventario from './views/inventario.js';
import clientes from './views/clientes.js';
import reportes from './views/reportes.js';
import ajustes from './views/ajustes.js';
import { iniciarAtras } from './atras.js';
import caja from './views/caja.js';
import ingresos from './views/ingresos.js';

const VISTAS = Object.fromEntries([venta, catalogo, inventario, clientes, reportes, ajustes, caja, ingresos].map((v) => [v.id, v]));
const app = document.getElementById('app');

async function iniciar() {
  let cfg;
  try { await asegurarPerfil(app); cfg = await cargarConfig(); }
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
  sesion.cfg = cfg; await prepararExistencias();
  let menu = menuTodo;
  let usuario = null, hayEmpleados = false; // con empleados dados de alta, sin usuario = pantalla de PIN
  const contenido = h('main', { id: 'contenido' });
  const nav = h('nav', { class: 'menu', 'aria-label': 'Secciones', hidden: true });
  const btnMenu = h('button', { class: 'btn-menu', type: 'button', 'aria-label': 'Menú principal', 'aria-expanded': 'false', onclick: (e) => { e.stopPropagation(); cerrarMenu(nav.hidden); } }, '☰');
  function cerrarMenu(abrir = false) { nav.hidden = !abrir; btnMenu.setAttribute('aria-expanded', String(abrir)); }
  addEventListener('click', () => cerrarMenu(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarMenu(false); });
  const estadoRed = h('span', { class: 'red' });
  const franja = h('div', { class: 'franja' });
  const pintarFranja = () => { franja.replaceChildren((usuario ? [etiquetaSucursal(cfg, usuario) || cfg.app.negocio.nombre, usuario.nombre] : [cfg.app.negocio.nombre]).join(' · '), ' ', estadoRed); };
  pintarFranja();
  const aviso = h('div', { class: 'aviso-top', hidden: true });
  const avisoDrive = h('div', { class: 'aviso-top', hidden: true });
  const avisoPagos = h('div', { class: 'aviso-top', hidden: true });
  const esOscuro = () => document.documentElement.dataset.tema === 'oscuro';
  const btnUsuario = h('button', { class: 'btn-cab usuario', type: 'button', 'aria-label': 'Agregar cliente', title: 'Agregar cliente', onclick: async () => {
    const sinAdicion = await reciboConMonofocal();
    elegirClienteRecibo(cfg, { sinAdicion, actualId: await clienteDelRecibo(), actualNombre: await nombreClienteRecibo(), permitirMostrador: !(await reciboRequiereCliente()) && ['optica','mxoptica'].includes(await db.ajuste('perfil','')), alPoner: async (c) => { await ponerClienteEnRecibo(c); toast('Cliente añadido al recibo', 'ok'); if (actual === 'venta') mostrar('venta'); }, alQuitar: async () => { await ponerClienteEnRecibo(null); if (actual === 'venta') mostrar('venta'); } });
  } }, icono('usuario', 24));
  app.replaceChildren(h('div', { class: 'marco' },
    h('header', { class: 'cab' }, btnMenu, h('strong', { class: 'marca' }, cfg.app.negocio.logo ? h('img', { src: cfg.app.negocio.logo, alt: cfg.app.negocio.nombre }) : cfg.app.negocio.nombre), h('div', { class: 'cab-der' }, btnUsuario), nav),
    franja, h('div', { class: 'avisos-top' }, aviso, avisoDrive, avisoPagos), contenido));

  const ctx = { cfg, get usuario() { return usuario; }, recargar: () => mostrar(actual), esOscuro, alternarTema: () => tema.cambiar(esOscuro() ? 'claro' : 'oscuro') };
  let actual = null;

  function pintarRed() {
    const on = navigator.onLine;
    estadoRed.replaceChildren(on ? '' : '· Sin internet');
    estadoRed.title = on ? 'En línea' : 'Sin internet: todo sigue funcionando';
    estadoRed.className = 'red ' + (on ? 'on' : 'off');
  }
  addEventListener('online', pintarRed); addEventListener('offline', pintarRed); pintarRed();

  // Copia en Google Drive (si el dueño la conectó). Renovar el permiso abre una ventana de Google, así que la app
  // nunca lo intenta sola: una vez al día le muestra al dueño un botón, que se puede dejar para más tarde.
  const DIA = 24 * 3600e3, pospuesto = () => Date.now() - Number(localStorage.getItem('drive_mas_tarde') || 0) < DIA;
  const botonCopia = () => {
    if ((usuario ? usuario.rol !== 'dueno' : hayEmpleados) || pospuesto() || !avisoDrive.hidden) return;
    const guardar = h('button', { class: 'btn chico primario', type: 'button', onclick: async () => {
      guardar.disabled = true;
      try { await respaldarAhora(cfg); avisoDrive.hidden = true; toast('Copia guardada en tu Drive', 'ok'); } catch (e) { toast(e.message || 'No se pudo guardar la copia', 'error'); }
      guardar.disabled = false;
    } }, 'Guardar copia');
    avisoDrive.replaceChildren(h('div', {}, '☁️ Toca guardar la copia de hoy en tu Drive.'), h('div', { class: 'aviso-btns' }, guardar,
      h('button', { class: 'btn chico', type: 'button', onclick: () => { localStorage.setItem('drive_mas_tarde', Date.now()); avisoDrive.hidden = true; } }, 'Más tarde')));
    avisoDrive.hidden = false;
  };
  const copiaDrive = () => copiaAutomatica(cfg, { alNecesitarToque: botonCopia }).catch(() => {});
  // Tocar la notificación abre la lista de pagos (después del PIN, si hace falta)
  const pide = new URLSearchParams(location.search); let ver = pide.has('recibos') ? 'recibos' : pide.has('ventas') ? 'ventas' : pide.has('pagos') ? 'pagos' : null;
  const mostrarPagos = async () => {
    if (!ver || (hayEmpleados && !usuario)) return;
    const que = ver; ver = null;
    if (que === 'ventas') { if (menu.some((m) => m.id === 'reportes')) location.hash = '#reportes'; return; }
    if (que === 'recibos') { if (veRecibos(cfg, usuario)) abrirRecibos(cfg); return; }
    const lista = await pagosVencidos(cfg, usuario); if (lista.length) abrirRecordatorios(cfg, lista, usuario);
  };
  // Servidor: recibos por enviar y avisos con la app cerrada
  const servidorAlDia = () => { if (!hayEmpleados || usuario) ponerAlDia(cfg, usuario); };
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data === 'recibo-nuevo') return servidorAlDia();
    if (e.data === 'venta-nueva') return sincronizar();
    if (e.data === 'ver-ventas' || e.data === 'ver-pagos' || e.data === 'ver-recibos') { ver = e.data.slice(4); mostrarPagos(); }
  });
  addEventListener('online', servidorAlDia); document.addEventListener('visibilitychange', () => { if (!document.hidden) servidorAlDia(); });
  // Datos compartidos: lo que llega de otro celular se muestra cuando no estorba
  iniciarSinc(); let llego = null, tocado = 0;
  ['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, () => { tocado = Date.now(); }, { passive: true }));
  addEventListener('datos-compartidos', (e) => { if (e.detail.includes('ajustes')) reinicio.pedir(); if (!document.querySelector('#contenido .cuadricula')) llego = true; mostrarLlegado(); }); // el Mostrador se refresca solo
  const mostrarLlegado = () => {
    if (!llego || document.querySelector('.modal-fondo, .pin') || document.activeElement?.matches?.('input, textarea, select') || Date.now() - tocado < 10000) return;
    llego = null; if (!hayEmpleados || usuario) mostrar(actual);
  };
  setInterval(mostrarLlegado, 3000);
  setInterval(servidorAlDia, 5 * 60000); setTimeout(servidorAlDia, 2500);
  const pagosHoy = () => { if (hayEmpleados && !usuario) return; revisarRecordatorios(cfg, usuario, avisoPagos).catch((e) => console.warn('Recordatorios:', e)); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pagosHoy(); });
  setInterval(pagosHoy, 15 * 60000); setTimeout(pagosHoy, 4000);
  addEventListener('online', copiaDrive);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) copiaDrive(); });
  setInterval(copiaDrive, 30 * 60000);
  setTimeout(copiaDrive, 3000);

  async function revisarRespaldo() {
    const cada = cfg.app.respaldo?.recordar_cada_dias ?? 7;
    const dias = await diasDesdeRespaldo();
    const hayDatos = (await db.todos('ventas')).length > 0;
    // El respaldo es cosa del dueño: a vendedores y administrador no se les pide nada
    const noEsDueno = hayEmpleados && usuario?.rol !== 'dueno';
    if (noEsDueno || !hayDatos || (dias !== null && dias < cada)) { aviso.hidden = true; return; }
    aviso.hidden = false;
    aviso.replaceChildren('💾 ' + (dias === null ? 'Aún no has hecho un respaldo.' : `Hace ${varios(dias, 'día')} que no haces un respaldo.`) + ' ',
      h('a', { href: '#ajustes/respaldo', class: 'toque' }, 'Hacerlo ahora'));
  }

  let vuelta = 0, pintada = 0, tapada = 0, seccion = '';
  async function mostrar(ruta) {
    const mia = ++vuelta;
    let [id, ...resto] = String(ruta || '').split('/');
    ctx.sub = resto.join('/');
    if (!VISTAS[id] || !menu.some((m) => m.id === id)) { ctx.sub = ''; id = menu.some((m) => m.id === cfg.ui.inicio) ? cfg.ui.inicio : menu[0].id; }
    actual = ruta; seccion = id;
    const rutaId = (r) => String(r).split('/')[0];
    const enlace = (href, texto, activo, extra = {}) => h('a', { href: '#' + href, class: (activo ? 'activo ' : '') + (extra.clase || ''), 'aria-current': activo ? 'page' : null }, texto);
    const items = menu.filter((m) => !m.oculto).map((m) => {
      if (!m.hijos) return enlace(m.id, cfg.t('menu.' + m.id, m.texto), m.id === id);
      const hijos = m.hijos.filter((x) => menu.some((y) => y.id === rutaId(x.ir)));
      const abierto = id === m.id || (m.hijos.some((x) => rutaId(x.ir) === id));
      const det = h('details', { class: 'menu-grupo', open: abierto },
        h('summary', {}, cfg.t('menu.' + m.id, m.texto), h('span', { class: 'flecha-menu', 'aria-hidden': 'true' }, '›')),
        ...hijos.map((x) => enlace(x.ir, x.texto, actual === x.ir, { clase: 'sub-item' })));
      det.addEventListener('click', (e) => { if (e.target.closest('summary')) e.stopPropagation(); });
      return det;
    });
    items.push(h('button', { type: 'button', class: 'menu-accion', onclick: () => { cerrarMenu(false); bloquear(); } }, cfg.t('menu.cambiar_perfil', cfg.ui.menu_cambiar_perfil || '🔒 Cambiar de persona')));
    nav.replaceChildren(...items);
    try { await VISTAS[id].render(contenido, ctx); }
    catch (e) { console.error(e); contenido.replaceChildren(h('div', { class: 'vista' }, h('h1', {}, 'Algo salió mal'), h('p', {}, e.message))); toast('Error: ' + e.message, 'error'); }
    // Una sección lenta que termina después de haber cambiado a otra no se queda encima
    // (la nueva puede seguir cargando sobre una pantalla que la lenta ya tapó: se anota y se vuelve a pintar)
    if (mia === vuelta) { pintada = mia; if (tapada === mia) return mostrar(actual); } else if (pintada === vuelta) return mostrar(actual); else tapada = vuelta;
    revisarRespaldo();
  }
  addEventListener('hashchange', () => { const r = location.hash.slice(1); if (r !== actual) mostrar(r); });
  iniciarAtras({
    ruta: () => actual,
    // Lo mismo que hace la flecha de la pantalla; sin flecha, al Mostrador
    volverA: () => contenido.querySelector('.cab-nav [data-volver]')?.dataset.volver ?? (seccion === (menu.some((m) => m.id === cfg.ui.inicio) ? cfg.ui.inicio : menu[0].id) ? null : cfg.ui.inicio),
    ir: mostrar,
    cerrarMenu: () => { const abierto = !nav.hidden; cerrarMenu(false); return abierto; },
    avisarSalida: () => toast('Regresa otra vez para salir', 'ok'),
  });

  // ---- Acceso por PIN (solo si ya hay personal dado de alta) ----
  let fallosRecuperar = 0, esperaRecuperar = 0;
  async function recuperar(overlay, entrar, modo = 'codigo') {
    const largo = cfg.flujos.acceso?.largo_pin || 4;
    const pregunta = await leerPregunta();
    const porPregunta = modo === 'pregunta' && pregunta;
    const codigo = h('input', { type: 'text', placeholder: porPregunta ? 'Tu respuesta' : 'XXXX-XXXX', autocomplete: 'off', class: 'grande' });
    const nuevo = h('input', { type: 'password', inputmode: 'numeric', maxlength: largo, placeholder: `Nuevo PIN de ${largo} números`, autocomplete: 'off' });
    const m = abrirModal({
      titulo: 'Recuperar acceso',
      cuerpo: h('div', { class: 'formulario' },
        h('label', { class: 'campo' }, h('span', {}, porPregunta ? pregunta : 'Código de recuperación (te lo dimos al crear tu PIN)'), codigo),
        h('label', { class: 'campo' }, h('span', {}, 'Nuevo PIN'), nuevo),
        pregunta ? h('button', { class: 'btn chico', type: 'button', onclick: () => { m.cerrar(); recuperar(overlay, entrar, porPregunta ? 'codigo' : 'pregunta'); } }, porPregunta ? 'Mejor uso mi código de recuperación' : 'No tengo el código: usar mi pregunta secreta') : null),
      acciones: [{ texto: 'Cancelar' }, { texto: 'Cambiar PIN', clase: 'primario', onClick: async () => {
        if (Date.now() < esperaRecuperar) { toast(`Espera ${Math.ceil((esperaRecuperar - Date.now()) / 1000)} segundos`, 'error'); return false; }
        if (!(await (porPregunta ? respuestaValida(codigo.value) : codigoValido(codigo.value)))) {
          if (++fallosRecuperar >= 5) { fallosRecuperar = 0; esperaRecuperar = Date.now() + 30000; }
          toast(porPregunta ? 'Respuesta incorrecta' : 'Código incorrecto', 'error'); return false;
        }
        fallosRecuperar = 0;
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
    hayEmpleados = true;
    usuario = await pedirAcceso(cfg, lista, { alRecuperar: recuperar }); sesion.usuario = usuario;
    menu = menuTodo.filter((m) => puedeVer(cfg, usuario, m.id)); setTimeout(pagosHoy, 1500); copiaDrive(); setTimeout(servidorAlDia, 800);
    pintarFranja();
    armarInactividad();
    await mostrar(location.hash.slice(1)); mostrarPagos();
  }
  async function bloquear() {
    const lista = await cargarPersonal();
    if (!lista.length) return;
    // Las ventanas abiertas se cierran: si no, quedan encima del PIN y se ven sin permiso
    document.querySelectorAll('.modal-fondo').forEach((m) => m.remove());
    usuario = sesion.usuario = null; avisoDrive.hidden = true; avisoPagos.hidden = true; clearTimeout(temporizador);
    await entrar(lista);
  }
  ctx.bloquear = bloquear;

  const personal = await cargarPersonal();
  if (personal.length) { await entrar(personal); } else { await mostrar(location.hash.slice(1)); mostrarPagos(); }
}

// La app se vuelve a abrir sola (versión nueva o cambios del negocio) en un momento que no estorbe: en la pantalla
// del PIN o tras un rato sin tocar nada, y nunca con una ventana abierta (un cobro a medias).
const reinicio = (() => {
  let pendiente = false, ultimoToque = Date.now();
  ['pointerdown', 'keydown'].forEach((ev) => addEventListener(ev, () => { ultimoToque = Date.now(); }, { passive: true }));
  const aplicar = () => {
    if (!pendiente || document.querySelector('.modal-fondo')) return;
    const enPin = document.querySelector('.pin') && !document.querySelector('.pin-puntos .lleno');
    const escribiendo = document.activeElement?.matches?.('input, textarea, select');
    if (enPin || (!escribiendo && Date.now() - ultimoToque > 2 * 60000)) { pendiente = false; location.reload(); }
  };
  setInterval(aplicar, 5000);
  return { pedir() { pendiente = true; aplicar(); } };
})();

// Al abrir: si hay versión nueva se pone antes de mostrar nada, sin tener que abrir dos veces. Espera poco y sin internet abre igual.
const alCargar = navigator.serviceWorker?.controller;
async function versionNueva() {
  const sw = navigator.serviceWorker;
  if (!alCargar || !navigator.onLine) return false;
  const espera = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(ok, ms, false))]);
  const cambio = new Promise((ok) => { sw.addEventListener('controllerchange', () => ok(true), { once: true }); if (sw.controller !== alCargar) ok(true); });
  const reg = await sw.getRegistration(); if (!reg) return false;
  const hay = await espera(reg.update().then(() => !!(reg.installing || reg.waiting) || sw.controller !== alCargar), 3000);
  if (!hay) return false;
  app.replaceChildren(h('p', { class: 'cargando' }, 'Actualizando…'));
  return espera(cambio, 12000);
}
versionNueva().catch(() => false).then((si) => (si ? location.reload() : iniciar()));

if ('serviceWorker' in navigator) {
  const teniaControl = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (teniaControl) reinicio.pedir(); });
  addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      // Con la app abierta todo el día también se revisa si hay algo nuevo
      const buscar = () => reg.update().catch(() => {});
      setInterval(buscar, 30 * 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) buscar(); });
    } catch (e) { console.warn('Sin modo sin-internet:', e); }
  });
}
