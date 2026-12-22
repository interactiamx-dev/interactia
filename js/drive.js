// Copia automática de tus datos en TU Google Drive. El permiso "drive.file" solo deja ver lo que la app crea.
// El navegador no guarda contraseñas ni claves de Google: el permiso dura una hora y se renueva solo cuando se puede;
// si Google pide que toques algo, la app avisa con un botón.
import * as db from './db.js';
import { armarRespaldo } from './respaldo.js';
import { sello } from './util.js';
import { respaldarArchivo } from './drive_api.js';

const PERMISO = 'https://www.googleapis.com/auth/drive.file';
let token = null, vence = 0;

export const leerClienteId = async (cfg) => cfg.app.respaldo?.drive_client_id || (await db.ajuste('drive_client_id', ''));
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

async function pedirToken(clienteId, silencioso) {
  await cargarGoogle();
  return new Promise((res, rej) => {
    const reloj = setTimeout(() => rej(Object.assign(new Error('Google no respondió'), { interaccion: true })), silencioso ? 20000 : 240000);
    const falla = (m, interaccion) => { clearTimeout(reloj); rej(Object.assign(new Error(m), { interaccion })); };
    const cliente = window.google.accounts.oauth2.initTokenClient({
      client_id: clienteId, scope: PERMISO, prompt: silencioso ? 'none' : '',
      callback: (r) => {
        if (r.error) return falla(r.error, /interaction|consent|login|access_denied/.test(r.error));
        clearTimeout(reloj); token = r.access_token; vence = Date.now() + (Number(r.expires_in) - 60) * 1000; res(token);
      },
      error_callback: (e) => falla(e?.type || 'popup', true),
    });
    cliente.requestAccessToken();
  });
}

async function conToken(cfg, silencioso) {
  const id = await leerClienteId(cfg);
  if (!id) throw new Error('Falta el ID de cliente de Google (ver pasos en esta misma pantalla)');
  return token && Date.now() < vence ? token : pedirToken(id, silencioso);
}

/** Guarda una copia ahora. `silencioso`: sin ventanas; si Google necesita que toques algo, falla con `interaccion`. */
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

/** Se llama al abrir la app, al volver el internet y cada rato: si toca copia, la hace sola. */
export async function copiaAutomatica(cfg, { alNecesitarToque } = {}) {
  const e = await estadoDrive();
  if (!e.conectado || !navigator.onLine) return;
  const horas = cfg.app.respaldo?.drive_cada_horas ?? 6;
  if (e.ultima && Date.now() - Date.parse(e.ultima) < horas * 3600e3) return;
  // Sin permiso vigente, Google necesita abrir una ventanita y Chrome la bloquea si nadie tocó la pantalla (y muestra el aviso
  // "Se bloqueó una ventana emergente"). Entonces se espera al siguiente toque normal en lugar de intentarlo ahora.
  if (!(token && Date.now() < vence)) { alNecesitarToque?.(); return; }
  try { await respaldarAhora(cfg, { silencioso: true }); }
  catch (er) { if (er.interaccion) alNecesitarToque?.(); }
}
