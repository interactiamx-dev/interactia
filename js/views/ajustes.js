import * as db from '../db.js';
import { exportarRespaldo, restaurarRespaldo, validarRespaldo, exportarCSV, cargarEjemplos, cargarCatalogoInicial, diasDesdeRespaldo, VERSION_APP } from '../respaldo.js';
import { h, abrirModal, confirmar, formulario, toast, fmtFecha } from '../util.js';
import { cargarPersonal, guardarPersonal, crearEmpleado, nuevoCodigoRecuperacion, hashPin, nuevaSal } from '../acceso.js';
import { modoTema } from '../config.js';

export default {
  id: 'ajustes',
  async render(root, ctx) {
    const { cfg } = ctx;
    const ultimo = await db.ajuste('ultimo_respaldo', null);
    const f = formulario([
      { id: 'nombre', etiqueta: 'Nombre del negocio', tipo: 'texto', requerido: true },
      { id: 'telefono', etiqueta: 'Teléfono', tipo: 'texto' },
      { id: 'direccion', etiqueta: 'Dirección', tipo: 'texto' },
      { id: 'rfc', etiqueta: 'RFC (opcional)', tipo: 'texto' },
      { id: 'pie_ticket', etiqueta: 'Mensaje al final del ticket', tipo: 'texto' },
    ], cfg.app.negocio);
    const archivo = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: restaurar });

    async function restaurar() {
      const fArch = archivo.files[0]; archivo.value = '';
      if (!fArch) return;
      try {
        const r = validarRespaldo(JSON.parse(await fArch.text()));
        const ok = await confirmar(`Este respaldo es del ${fmtFecha(r.fecha)} y tiene ${r.datos.ventas.length} ventas y ${r.datos.productos.length} productos.\n\nAl restaurar se BORRAN los datos que hay ahora en este equipo y se reemplazan por los del respaldo. ¿Continuar?`, { si: 'Sí, restaurar', no: 'No', peligro: true });
        if (!ok) return;
        await restaurarRespaldo(r);
        toast('Respaldo restaurado', 'ok'); setTimeout(() => location.reload(), 800);
      } catch (e) { toast(e.message || 'No se pudo leer el archivo', 'error'); }
    }

    const seccion = (titulo, ayuda, ...cont) => h('section', { class: 'caja' }, h('h3', {}, titulo), ayuda ? h('p', { class: 'sub' }, ayuda) : null, ...cont);
    const dias = await diasDesdeRespaldo();
    let personal = await cargarPersonal();
    const roles = Object.entries(cfg.ui.roles || {}).filter(([k]) => !k.startsWith('_'));
    const largo = cfg.flujos.acceso?.largo_pin || 4;
    const cajaPersonal = h('div', {});

    function pintarPersonal() {
      cajaPersonal.replaceChildren(
        personal.length ? h('div', { class: 'lista' }, personal.map((e) => h('div', { class: 'fila-lista estatica' },
          h('div', { class: 'crece' }, h('strong', {}, e.nombre), h('div', { class: 'sub' }, cfg.ui.roles?.[e.rol]?.nombre || e.rol)),
          h('button', { class: 'btn chico', type: 'button', onclick: () => cambiarPin(e) }, 'Cambiar PIN'),
          h('button', { class: 'btn chico peligro', type: 'button', onclick: () => quitar(e) }, 'Quitar'))))
          : h('p', { class: 'vacio' }, 'Sin personal: cualquiera que abra la app puede vender y ver todo.'),
        h('button', { class: 'btn primario', type: 'button', onclick: agregar }, personal.length ? '+ Agregar persona' : '+ Crear mi PIN de dueño'));
    }
    async function agregar() {
      const primera = !personal.length;
      const nombre = h('input', { type: 'text', placeholder: 'Nombre' });
      const rol = h('select', {}, roles.map(([k, r]) => h('option', { value: k }, r.nombre)));
      if (primera) { rol.value = 'dueno'; rol.disabled = true; }
      const pin = h('input', { type: 'password', inputmode: 'numeric', maxlength: largo, placeholder: `${largo} números`, autocomplete: 'off', class: 'grande' });
      abrirModal({
        titulo: primera ? 'Tu PIN de dueño' : 'Agregar persona',
        cuerpo: h('div', { class: 'formulario' },
          h('label', { class: 'campo' }, h('span', {}, 'Nombre'), nombre),
          h('label', { class: 'campo' }, h('span', {}, 'Puesto'), rol),
          h('label', { class: 'campo' }, h('span', {}, `PIN (${largo} números)`), pin)),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          if (!nombre.value.trim()) { toast('Escribe el nombre', 'error'); return false; }
          if (!new RegExp(`^\\d{${largo}}$`).test(pin.value)) { toast(`El PIN debe tener ${largo} números`, 'error'); return false; }
          try { personal = [...personal, await crearEmpleado(personal, { nombre: nombre.value, rol: rol.value, pin: pin.value })]; }
          catch (e) { toast(e.message, 'error'); return false; }
          await guardarPersonal(personal); pintarPersonal();
          if (primera) {
            const codigo = await nuevoCodigoRecuperacion();
            setTimeout(() => abrirModal({ titulo: 'Anota tu código de recuperación',
              cuerpo: h('div', {}, h('p', {}, 'Si olvidas tu PIN, este código es la única forma de recuperarlo. Se muestra una sola vez.'), h('p', { class: 'cobro-total' }, h('strong', {}, codigo))),
              acciones: [{ texto: 'Ya lo anoté', clase: 'primario' }] }));
          }
          toast('Guardado. Desde ahora la app pedirá PIN.', 'ok');
        } }],
      });
    }
    function cambiarPin(e) {
      const pin = h('input', { type: 'password', inputmode: 'numeric', maxlength: largo, placeholder: `${largo} números`, autocomplete: 'off', class: 'grande' });
      abrirModal({ titulo: `Nuevo PIN de ${e.nombre}`, cuerpo: h('label', { class: 'campo' }, h('span', {}, 'Nuevo PIN'), pin),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          if (!new RegExp(`^\\d{${largo}}$`).test(pin.value)) { toast(`El PIN debe tener ${largo} números`, 'error'); return false; }
          const ocupado = (await Promise.all(personal.filter((x) => x.id !== e.id).map(async (x) => (await hashPin(pin.value, x.sal)) === x.pin))).some(Boolean);
          if (ocupado) { toast('Ese PIN ya lo usa otra persona', 'error'); return false; }
          e.sal = nuevaSal(); e.pin = await hashPin(pin.value, e.sal);
          await guardarPersonal(personal); toast('PIN cambiado', 'ok');
        } }] });
    }
    async function quitar(e) {
      if (e.rol === 'dueno' && personal.filter((x) => x.rol === 'dueno').length === 1) return toast('Debe quedar al menos un dueño', 'error');
      if (!(await confirmar(`¿Quitar a ${e.nombre}? Sus ventas anteriores se conservan.`, { si: 'Quitar', peligro: true }))) return;
      personal = personal.filter((x) => x.id !== e.id); await guardarPersonal(personal);
      if (!personal.length) toast('Sin personal: la app ya no pedirá PIN', 'aviso');
      pintarPersonal();
    }
    pintarPersonal();

    root.replaceChildren(h('div', { class: 'vista' },
      h('div', { class: 'vista-cab' }, h('h1', {}, 'Ajustes')),

      seccion('💾 Respaldo de tu información', 'Tus datos viven en este equipo. El respaldo es un archivo que guardas aparte (por ejemplo en tu Google Drive, carpeta 03_Respaldos_de_datos). Hazlo al cerrar el día.',
        h('p', {}, ultimo ? `Último respaldo: ${fmtFecha(ultimo)} (hace ${dias} día${dias === 1 ? '' : 's'})` : 'Todavía no has hecho ningún respaldo.'),
        h('div', { class: 'botones-grid' },
          h('button', { class: 'btn primario', type: 'button', onclick: async () => { const n = await exportarRespaldo(); toast('Respaldo descargado: ' + n, 'ok'); setTimeout(() => location.reload(), 1200); } }, '⬇️ Exportar respaldo'),
          h('button', { class: 'btn', type: 'button', onclick: () => archivo.click() }, '⬆️ Restaurar respaldo'), archivo)),

      seccion('📄 Exportar a Excel (CSV)', 'Archivos que se abren en Excel o Google Sheets.',
        h('div', { class: 'botones-grid' }, ['ventas', 'productos', 'clientes'].map((k) => h('button', { class: 'btn', type: 'button', onclick: () => exportarCSV(k) }, k[0].toUpperCase() + k.slice(1))))),

      seccion('🏪 Datos del negocio', 'Aparecen en el ticket.', f.el,
        h('button', { class: 'btn primario', type: 'button', onclick: async () => {
          const err = f.validar(); if (err) return toast(err, 'error');
          await db.guardarAjuste('negocio', f.leer()); toast('Datos guardados', 'ok'); setTimeout(() => location.reload(), 600);
        } }, 'Guardar datos')),

      seccion('🔐 Personal y PIN', 'Cada persona entra con su PIN y ve solo lo que su puesto permite. El PIN es un candado de este equipo, no una cuenta en internet.', cajaPersonal,
        personal.length ? h('button', { class: 'btn', type: 'button', onclick: () => ctx.bloquear?.() }, '🔒 Bloquear ahora') : null),

      seccion('🎨 Apariencia', 'Claro, oscuro o el que use tu equipo. También puedes cambiarlo con el botón de arriba.',
        h('label', { class: 'campo' }, h('span', {}, 'Vista del Mostrador (pantalla de Venta)'),
          h('select', { 'aria-label': 'Vista del Mostrador', onchange: (e) => { localStorage.setItem('interactia_vista', e.target.value); toast('Listo. Ve a Venta para verla.', 'ok'); } },
            [['filas', 'En filas'], ['cuadros', 'En cuadros'], ['todo', 'Todo junto (categorías arriba y productos)']].map(([v, t]) => h('option', { value: v, selected: (localStorage.getItem('interactia_vista') || cfg.ui.venta?.vista_mostrador || 'filas') === v }, t)))),
        h('select', { 'aria-label': 'Modo de pantalla', onchange: (e) => { localStorage.setItem('interactia_tema', e.target.value); location.reload(); } },
          [['claro', 'Claro'], ['oscuro', 'Oscuro'], ['auto', 'Automático']].map(([v, t]) => h('option', { value: v, selected: modoTema(cfg.ui) === v }, t)))),

      seccion('📦 Catálogo inicial', 'Carga las categorías y productos de tu archivo config/catalogo_inicial.json. No duplica lo que ya exista, así que puedes volver a pulsarlo cuando se agreguen artículos nuevos al archivo.',
        h('button', { class: 'btn primario', type: 'button', onclick: async () => {
          try { const r = await cargarCatalogoInicial(); toast(`Listo: ${r.categorias} categoría(s) y ${r.productos} producto(s) nuevos`, 'ok'); }
          catch (e) { toast(e.message, 'error'); }
        } }, 'Cargar catálogo inicial')),

      seccion('🧪 Datos de ejemplo', 'Carga productos y clientes de prueba para practicar. Puedes borrarlos después desde Catálogo.',
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          if (!(await confirmar('Se agregarán productos, categorías y un cliente de ejemplo. ¿Continuar?', { si: 'Cargar ejemplos' }))) return;
          await cargarEjemplos(); toast('Datos de ejemplo cargados', 'ok');
        } }, 'Cargar datos de ejemplo')),

      seccion('🔄 Aplicación', `Versión ${VERSION_APP}. Si cambiaste archivos de configuración y no ves el cambio, actualiza.`,
        h('div', { class: 'botones-grid' },
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            for (const k of await caches.keys()) await caches.delete(k);
            for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
            location.reload();
          } }, 'Actualizar la aplicación'),
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            const ok = await navigator.storage?.persist?.();
            toast(ok ? 'Listo: el navegador protegerá tus datos' : 'El navegador no lo permitió. Instala la app (menú → Instalar) y haz respaldos seguido.', ok ? 'ok' : 'aviso');
          } }, 'Proteger mis datos'))),
    ));
  },
};
