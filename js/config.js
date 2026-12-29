// Carga los archivos de la carpeta /config y los combina con los datos del negocio
// que se editan dentro de la app (Configuración → General).
import { ajuste } from './db.js';

async function leer(ruta) {
  const r = await fetch(ruta);
  if (!r.ok) throw new Error(`No se pudo leer ${ruta}`);
  return r.json();
}

export async function cargarConfig() {
  const [app, ui, flujos, avisos] = await Promise.all([leer('config/app.json'), leer('config/ui.json'), leer('config/flujos.json'), leer('config/privacidad.json').catch(() => ({}))]);
  const propios = await ajuste('negocio', {});
  app.negocio = { ...app.negocio, ...propios };
  // Formas de pago y descuentos que se editan dentro de la app reemplazan a los del archivo
  const fp = await ajuste('formas_pago', null);
  app.formas_pago_todas = fp || app.metodos_pago.map((m) => ({ ...m, activo: true }));
  app.metodos_pago = app.formas_pago_todas.filter((m) => m.activo !== false);
  app.descuentos = (await ajuste('descuentos', null)) || app.descuentos;
  // Puestos creados o editados dentro de la app (Configuración → Empleados) se suman a los del archivo
  const rolesPropios = await ajuste('roles', null);
  // Si el negocio ya creó su propio puesto de Administrador, no se duplica
  if (rolesPropios && Object.entries(rolesPropios).some(([k, r]) => k !== 'administrador' && /admin/i.test(r?.nombre || ''))) delete ui.roles.administrador;
  if (rolesPropios) ui.roles = { ...ui.roles, ...rolesPropios, dueno: ui.roles.dueno };
  app.sucursales = (await ajuste('sucursales', null)) || [];
  const perfil = await ajuste('perfil', ''), cfg = { app, ui, flujos, perfil, privacidad: avisos[perfil] || null };
  cfg.t = (clave, defecto) => ui.textos?.[clave] ?? defecto ?? clave;
  return cfg;
}

const CLAVE_TEMA = 'interactia_tema';
export const modoTema = (ui) => localStorage.getItem(CLAVE_TEMA) || ui.tema?.modo || 'claro';

/** Aplica colores (de config/ui.json) y el modo claro / oscuro / auto. */
export function aplicarTema(ui) {
  const t = ui.tema || {};
  let st = document.getElementById('tema-config');
  if (!st) { st = document.createElement('style'); st.id = 'tema-config'; document.head.append(st); }
  const vars = (o) => Object.entries(o || {}).filter(([k]) => !k.startsWith('_')).map(([k, v]) => `--${k.replace(/_/g, '-')}:${v};`).join('');
  st.textContent = `:root{${vars(t.claro)}${t.radio ? `--radio:${t.radio};` : ''}}html[data-tema=oscuro]{${vars(t.oscuro)}}`;
  const poner = () => {
    const m = modoTema(ui);
    const oscuro = m === 'oscuro' || (m === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.tema = oscuro ? 'oscuro' : 'claro';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', oscuro ? '#111C20' : '#007D90');
  };
  poner();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', poner);
  return { cambiar(m) { localStorage.setItem(CLAVE_TEMA, m); poner(); }, actual: () => modoTema(ui) };
}
