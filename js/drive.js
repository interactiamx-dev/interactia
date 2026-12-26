// Copia automática de tus datos en TU Google Drive. El permiso "drive.file" solo deja ver lo que la app crea.
// El navegador no guarda contraseñas ni claves de Google: el permiso dura una hora y para renovarlo
// Google abre una ventana. Por eso la app nunca lo renueva sola: una vez al día muestra un botón al dueño.
import * as db from './db.js';
import { armarRespaldo } from './respaldo.js';
import { sello } from './util.js';
import { respaldarArchivo } from './drive_api.js';

const PERMISO = 'https://www.googleapis.com/auth/drive.file';
let token = null, vence = 0;

/** ID que ya viene con la app para este negocio; si no hay, se usa el que se escribió en pantalla. */
export const clienteIdFijo = async (cfg) => cfg.app.respaldo?.drive_client_id || cfg.app.respaldo?.drive_client_ids?.[await db.ajuste('perfil', '')] || '';
export const leerClienteId = async (cfg) => (await clienteIdFijo(cfg)) || (await db.ajuste('drive_client_id', ''));
export const estadoDrive = () => db.ajuste('drive', { conectado: false, ultima: null });

function cargarGoogle() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = res; s.onerror = () => rej(new Error('No pude conectar con Google. Revisa tu internet.'));
    document.head.append(s);
  });
}

async function pedirToken(clienteId) {
  await cargarGoogle();
  return new Promise((res, rej) => {
    const reloj = setTimeout(() => rej(new Error('Google no respondió')), 240000);
    const falla = (m) => { clearTimeout(reloj); rej(new Error(m)); };
    const cliente = window.google.accounts.oauth2.initTokenClient({
      client_id: clienteId, scope: PERMISO, prompt: '',
      callback: (r) => {
        if (r.error) return falla('Google no dio el permiso. Intenta otra vez.');
        clearTimeout(reloj); token = r.access_token; vence = Date.now() + (Number(r.expires_in) - 60) * 1000; res(token);
      },
      error_callback: (e) => falla(e?.type === 'popup_failed_to_open' ? 'El navegador bloqueó la ventana de Google' : 'Se cerró la ventana de Google sin dar el permiso'),
    });
    cliente.requestAccessToken();
  });
}

const vigente = () => !!token && Date.now() < vence;
/** Pedir permiso SIEMPRE abre una ventana de Google: solo se hace cuando alguien tocó el botón de la copia. */
async function conToken(cfg, silencioso) {
  const id = await leerClienteId(cfg);
  if (!id) throw new Error('Falta el ID de cliente de Google (ver pasos en esta misma pantalla)');
  if (vigente()) return token;
  if (silencioso) throw Object.assign(new Error('Falta el permiso de Google'), { interaccion: true });
  return pedirToken(id);
}

/** Guarda una copia ahora. `silencioso`: nunca abre ventanas; si no hay permiso vigente, falla con `interaccion`. */
export async function respaldarAhora(cfg, { silencioso = false } = {}) {
  const intentar = async () => {
    const t = await conToken(cfg, silencioso);
    const r = await armarRespaldo();
    return respaldarArchivo({ token: t, carpeta: `Interactia respaldos - ${cfg.app.negocio.nombre}`, nombre: `interactia-respaldo-${sello()}.json`, contenido: JSON.stringify(r), conservar: cfg.app.respaldo?.drive_conservar ?? 30 });
  };
  let r;
  try { r = await intentar(); }
  catch (e) { if (e.codigo === 401) { token = null; r = await intentar(); } else throw e; }
  const ahora = new Date().toISOString();
  await db.guardarAjuste('drive', { conectado: true, ultima: ahora });
  await db.guardarAjuste('ultimo_respaldo', ahora);
  return r;
}

export async function desconectar() {
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token, () => {});
  token = null; vence = 0;
  const e = await estadoDrive();
  await db.guardarAjuste('drive', { ...e, conectado: false });
}

/** Se llama al abrir la app, al volver el internet y cada rato. Con permiso vigente la copia se hace sola;
 *  si no, y ya pasó un día sin copia, avisa con `alNecesitarToque` para mostrar el botón (nunca abre ventanas). */
export async function copiaAutomatica(cfg, { alNecesitarToque } = {}) {
  const e = await estadoDrive();
  if (!e.conectado || !navigator.onLine) return;
  const horas = e.ultima ? (Date.now() - Date.parse(e.ultima)) / 3600e3 : Infinity;
  if (horas < (cfg.app.respaldo?.drive_cada_horas ?? 6)) return;
  if (vigente()) { try { await respaldarAhora(cfg, { silencioso: true }); return; } catch (er) { if (!er.interaccion) return; } }
  if (horas >= 24) alNecesitarToque?.();
}
