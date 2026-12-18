// Carga los archivos de la carpeta /config y los combina con los datos del negocio
// que se editan dentro de la app (Ajustes → Datos del negocio).
import { ajuste } from './db.js';

async function leer(ruta) {
  const r = await fetch(ruta, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`No se pudo leer ${ruta}`);
  return r.json();
}

export async function cargarConfig() {
  const [app, ui, flujos] = await Promise.all([leer('config/app.json'), leer('config/ui.json'), leer('config/flujos.json')]);
  const propios = await ajuste('negocio', {});
  app.negocio = { ...app.negocio, ...propios };
  const cfg = { app, ui, flujos };
  cfg.t = (clave, defecto) => ui.textos?.[clave] ?? defecto ?? clave;
  return cfg;
}

export function aplicarTema(ui) {
  const t = ui.tema || {};
  const r = document.documentElement.style;
  if (t.color_principal) r.setProperty('--principal', t.color_principal);
  if (t.color_fondo) r.setProperty('--fondo', t.color_fondo);
  if (t.color_texto) r.setProperty('--texto', t.color_texto);
  if (t.radio) r.setProperty('--radio', t.radio);
}
