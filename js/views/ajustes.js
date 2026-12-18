import * as db from '../db.js';
import { exportarRespaldo, restaurarRespaldo, validarRespaldo, exportarCSV, cargarEjemplos, diasDesdeRespaldo, VERSION_APP } from '../respaldo.js';
import { h, abrirModal, confirmar, formulario, toast, fmtFecha } from '../util.js';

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
