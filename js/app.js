import { cargarConfig, aplicarTema } from './config.js';
import { configurarMoneda, h, toast, abrirModal, icono } from './util.js';
import { elegirClienteRecibo } from './views/clientes.js';
import { ponerClienteEnRecibo, reciboConMonofocal, clienteDelRecibo, reciboRequiereCliente, nombreClienteRecibo } from './views/venta.js';
import { cargarPersonal, guardarPersonal, pedirAcceso, puedeVer, codigoValido, hashPin, nuevaSal, leerPregunta, respuestaValida, etiquetaSucursal } from './acceso.js';
import { diasDesdeRespaldo } from './respaldo.js';
import * as db from './db.js';
import { asegurarPerfil } from './perfil.js';
import { copiaAutomatica, respaldarAhora } from './drive.js';
import { revisarRecordatorios } from './recordatorios.js';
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
  let menu = menuTodo;
  let usuario = null;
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
    franja, aviso, avisoDrive, avisoPagos, contenido));

  const ctx = { cfg, get usuario() { return usuario; }, recargar: () => mostrar(actual), esOscuro, alternarTema: () => tema.cambiar(esOscuro() ? 'claro' : 'oscuro') };
  let actual = null;

  function pintarRed() {
    const on = navigator.onLine;
    estadoRed.replaceChildren(on ? '' : '· Sin internet');
    estadoRed.title = on ? 'En línea' : 'Sin internet: todo sigue funcionando';
    estadoRed.className = 'red ' + (on ? 'on' : 'off');
  }
  addEventListener('online', pintarRed); addEventListener('offline', pintarRed); pintarRed();

  // Copia automática en Google Drive (si el dueño la conectó): al abrir, al volver el internet y cada 30 minutos.
  // Chrome solo deja abrir la ventanita de Google si hay un toque del usuario. Por eso, cuando toca copia,
  // se hace sola en el siguiente toque normal (al vender, etc.), sin avisos. Solo si falla varias veces
  // y quien usa la app es el dueño, se le muestra el botón.
  let esperaToque = false, fallos = 0;
  const copiaDrive = () => copiaAutomatica(cfg, { alNecesitarToque: () => { esperaToque = true; } }).catch(() => {});
  const botonCopia = () => {
    avisoDrive.hidden = false;
    avisoDrive.replaceChildren('☁️ Falta renovar el permiso de Google para la copia en Drive. ',
      h('button', { class: 'btn chico primario', type: 'button', onclick: async () => {
        try { await respaldarAhora(cfg); fallos = 0; avisoDrive.hidden = true; toast('Copia guardada en tu Drive', 'ok'); } catch (e) { toast(e.message || 'No se pudo guardar la copia', 'error'); }
      } }, 'Renovar y guardar copia'));
  };
  document.addEventListener('pointerdown', async () => {
    if (!esperaToque) return;
    esperaToque = false;
    try { await respaldarAhora(cfg, { silencioso: true }); fallos = 0; avisoDrive.hidden = true; }
    catch (e) { if (++fallos >= 3 && usuario?.rol === 'dueno') botonCopia(); }
  }, true);
  const pagosHoy = () => revisarRecordatorios(cfg, usuario, avisoPagos).catch(() => {});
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
    if (!hayDatos || (dias !== null && dias < cada)) { aviso.hidden = true; return; }
    aviso.hidden = false;
    aviso.replaceChildren('💾 ' + (dias === null ? 'Aún no has hecho un respaldo.' : `Hace ${dias} días que no haces un respaldo.`) + ' ',
      h('a', { href: '#ajustes/respaldo' }, 'Hacerlo ahora'));
  }

  async function mostrar(ruta) {
    let [id, ...resto] = String(ruta || '').split('/');
    ctx.sub = resto.join('/');
    if (!VISTAS[id] || !menu.some((m) => m.id === id)) { ctx.sub = ''; id = menu.some((m) => m.id === cfg.ui.inicio) ? cfg.ui.inicio : menu[0].id; }
    actual = ruta;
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
    items.push(h('button', { type: 'button', class: 'menu-accion', onclick: () => { cerrarMenu(false); bloquear(); } }, cfg.t('menu.cambiar_perfil', cfg.ui.menu_cambiar_perfil || 'Cambiar perfil de prueba')));
    nav.replaceChildren(...items);
    try { await VISTAS[id].render(contenido, ctx); }
    catch (e) { console.error(e); contenido.replaceChildren(h('div', { class: 'vista' }, h('h1', {}, 'Algo salió mal'), h('p', {}, e.message))); toast('Error: ' + e.message, 'error'); }
    revisarRespaldo();
  }
  addEventListener('hashchange', () => mostrar(location.hash.slice(1)));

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
    usuario = await pedirAcceso(cfg, lista, { alRecuperar: recuperar });
    menu = menuTodo.filter((m) => puedeVer(cfg, usuario, m.id)); setTimeout(pagosHoy, 1500);
    pintarFranja();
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
  const teniaControl = !!navigator.serviceWorker.controller;
  // Una versión nueva ya se descargó: se avisa para que la uses cuando termines lo que estás haciendo.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!teniaControl || document.getElementById('aviso-version')) return;
    document.body.append(h('div', { id: 'aviso-version', class: 'aviso-version' }, 'Hay una versión nueva. ',
      h('button', { class: 'btn chico primario', type: 'button', onclick: () => location.reload() }, 'Actualizar')));
  });
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Sin modo sin-internet:', e)));
}
