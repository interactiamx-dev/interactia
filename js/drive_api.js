// Conversación con la API de Google Drive (sin pantalla). Se prueba con un "fetch" falso en tests/drive.test.mjs.
// Con el permiso "drive.file" la app solo ve los archivos que ella misma creó: nunca el resto de tu Drive.
const API = 'https://www.googleapis.com';

async function json(resp) {
  const r = await resp;
  if (!r.ok) {
    const e = new Error(`Google Drive respondió ${r.status}`);
    e.codigo = r.status;
    throw e;
  }
  return r.status === 204 ? {} : r.json();
}
const cab = (token, extra = {}) => ({ Authorization: `Bearer ${token}`, ...extra });
const comilla = (t) => String(t).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Devuelve el id de la carpeta (la crea si no existe). */
export async function asegurarCarpeta(token, nombre, f = fetch) {
  const q = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and name='${comilla(nombre)}' and trashed=false`);
  const r = await json(f(`${API}/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`, { headers: cab(token) }));
  if (r.files?.length) return r.files[0].id;
  const c = await json(f(`${API}/drive/v3/files?fields=id`, {
    method: 'POST', headers: cab(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ name: nombre, mimeType: 'application/vnd.google-apps.folder' }),
  }));
  return c.id;
}

/** Sube un archivo de texto (JSON) a la carpeta. */
export async function subirArchivo(token, carpetaId, nombre, contenido, f = fetch) {
  const limite = 'interactia' + Math.random().toString(36).slice(2);
  const cuerpo = `--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: nombre, parents: [carpetaId] })}\r\n--${limite}\r\nContent-Type: application/json\r\n\r\n${contenido}\r\n--${limite}--`;
  return json(f(`${API}/upload/drive/v3/files?uploadType=multipart&fields=id,name`, {
    method: 'POST', headers: cab(token, { 'Content-Type': `multipart/related; boundary=${limite}` }), body: cuerpo,
  }));
}

/** Deja solo las últimas `conservar` copias de la carpeta y borra las más viejas. */
export async function podarViejos(token, carpetaId, conservar = 30, f = fetch) {
  const q = encodeURIComponent(`'${comilla(carpetaId)}' in parents and trashed=false`);
  const r = await json(f(`${API}/drive/v3/files?q=${q}&orderBy=createdTime desc&pageSize=200&fields=files(id,name)`, { headers: cab(token) }));
  const sobran = (r.files || []).slice(conservar);
  for (const a of sobran) await json(f(`${API}/drive/v3/files/${a.id}`, { method: 'DELETE', headers: cab(token) }));
  return sobran.length;
}

export async function respaldarArchivo({ token, carpeta, nombre, contenido, conservar = 30, f = fetch }) {
  const id = await asegurarCarpeta(token, carpeta, f);
  const archivo = await subirArchivo(token, id, nombre, contenido, f);
  let borrados = 0;
  try { borrados = await podarViejos(token, id, conservar, f); } catch { /* la copia ya quedó; limpiar las viejas puede esperar */ }
  return { archivo, carpetaId: id, borrados };
}
