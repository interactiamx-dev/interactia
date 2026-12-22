// Envío de notificaciones (Web Push): firma VAPID (RFC 8292) y cifrado aes128gcm (RFC 8291).
// El contenido va cifrado para el aparato: ni Google ni nadie en el camino lo puede leer.
const te = new TextEncoder();
export const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const deB64u = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const unir = (...p) => { const out = new Uint8Array(p.reduce((a, x) => a + x.length, 0)); let i = 0; for (const x of p) { out.set(x, i); i += x.length; } return out; };
const EC = { name: 'ECDSA', namedCurve: 'P-256' }, DH = { name: 'ECDH', namedCurve: 'P-256' };

export async function crearClaves() {
  const k = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
  return { publica: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), privada: await crypto.subtle.exportKey('jwk', k.privateKey) };
}

// Solo se envía a los servicios de notificaciones conocidos (nunca a una dirección cualquiera)
const SERVICIOS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export function suscripcionValida(s, local) {
  try {
    const u = new URL(s.endpoint);
    if (!(local && u.hostname === '127.0.0.1') && !(u.protocol === 'https:' && SERVICIOS.some((r) => r.test(u.hostname)))) return false;
    return s.endpoint.length < 1000 && deB64u(s.keys.p256dh).length === 65 && deB64u(s.keys.auth).length === 16;
  } catch { return false; }
}

async function hkdf(sal, clave, info, largo) {
  const k = await crypto.subtle.importKey('raw', clave, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sal, info }, k, largo * 8));
}
async function cifrar(texto, sus) {
  const cliente = deB64u(sus.keys.p256dh), auth = deB64u(sus.keys.auth), sal = crypto.getRandomValues(new Uint8Array(16));
  const par = await crypto.subtle.generateKey(DH, true, ['deriveBits']);
  const mia = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
  const publica = await crypto.subtle.importKey('raw', cliente, DH, false, []);
  const secreto = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: publica }, par.privateKey, 256));
  const ikm = await hkdf(auth, secreto, unir(te.encode('WebPush: info\0'), cliente, mia), 32);
  const clave = await hkdf(sal, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), iv = await hkdf(sal, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const k = await crypto.subtle.importKey('raw', clave, 'AES-GCM', false, ['encrypt']);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, unir(te.encode(texto), new Uint8Array([2]))));
  return unir(sal, new Uint8Array([0, 0, 16, 0, 65]), mia, c);
}

/** Envía y devuelve el código de respuesta (404/410 = el aparato ya no recibe avisos). */
export async function enviar(sus, datos, claves, contacto) {
  const cab = b64u(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const cuerpo = b64u(te.encode(JSON.stringify({ aud: new URL(sus.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contacto })));
  const k = await crypto.subtle.importKey('jwk', claves.privada, EC, false, ['sign']);
  const firma = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, te.encode(`${cab}.${cuerpo}`)));
  const r = await fetch(sus.endpoint, { method: 'POST', redirect: 'manual', body: await cifrar(JSON.stringify(datos), sus), headers: {
    Authorization: `vapid t=${cab}.${cuerpo}.${firma}, k=${claves.publica}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' } });
  return r.status;
}
