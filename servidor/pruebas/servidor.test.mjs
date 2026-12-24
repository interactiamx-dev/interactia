// Prueba el servidor de verdad (en local) con un servicio de notificaciones falso. Correr: npm test (dentro de servidor/)
import test, { before, after } from 'node:test'; import assert from 'node:assert/strict';
import { spawn } from 'node:child_process'; import http from 'node:http'; import crypto from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';

const PUERTO = 8790, U = `http://127.0.0.1:${PUERTO}`, OR = 'https://interactiamx-dev.github.io', dir = mkdtempSync(join(tmpdir(), 'interactia-'));
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let proc, falso; const recibidos = []; let responde = 201;
const pedir = async (m, r, token, cuerpo, origen = OR) => { const x = await fetch(U + r, { method: m, headers: { Origin: origen, ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) }); return { s: x.status, h: x.headers, b: await x.json().catch(() => null) }; };
const aparato = (n) => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16); return { e, auth, sus: { endpoint: `http://127.0.0.1:8791/${n}`, keys: { p256dh: e.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } } }; };
const hk = (sal, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, sal, info, n));
function abrir(a, { cuerpo: c, aut }) { // descifra como lo haría el celular y revisa la firma
  const sal = c.subarray(0, 16), suya = c.subarray(21, 86), info = Buffer.concat([Buffer.from('WebPush: info\0'), a.e.getPublicKey(), suya]);
  const ikm = hk(a.auth, a.e.computeSecret(suya), info, 32), d = crypto.createDecipheriv('aes-128-gcm', hk(sal, ikm, 'Content-Encoding: aes128gcm\0', 16), hk(sal, ikm, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(c.subarray(-16)); const t = Buffer.concat([d.update(c.subarray(86, -16)), d.final()]);
  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(aut), [h, p, f] = jwt.split('.'), pub = Buffer.from(k, 'base64url');
  const clave = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: clave, dsaEncoding: 'ieee-p1363' }, Buffer.from(f, 'base64url')));
  return JSON.parse(t.subarray(0, -1));
}
before(async () => {
  falso = http.createServer((q, r) => { const p = []; q.on('data', (x) => p.push(x)); q.on('end', () => { recibidos.push({ a: q.url.slice(1), cuerpo: Buffer.concat(p), aut: q.headers.authorization }); r.writeHead(responde).end(); }); }).listen(8791, '127.0.0.1');
  proc = spawn('npx', ['wrangler', 'dev', '--local', '--port', PUERTO, '--ip', '127.0.0.1', '--test-scheduled', '--persist-to', dir, '--var', 'LOCAL:1', '--show-interactive-dev-session=false'], { stdio: 'pipe', detached: true, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost' } });
  let log = ''; proc.stdout.on('data', (d) => { log += d; }); proc.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(U + '/estado')).ok) return; } catch { /* arrancando */ } await new Promise((r) => setTimeout(r, 300)); }
  throw new Error('No arrancó:\n' + log);
});
after(() => { try { process.kill(-proc.pid); } catch { /* ya cerró */ } falso.close(); rmSync(dir, { recursive: true, force: true }); });

const T = {}; const A = { admin: aparato('admin'), dueno: aparato('dueno'), vend: aparato('vend') };
const unir = async (rol, nombre) => { const c = (await pedir('POST', '/invitar', T.dueno, { rol, nombre })).b.codigo; return { c, r: await pedir('POST', '/unirse', null, { codigo: c.toLowerCase() }) }; };
test('el primero es el dueño y nadie más puede reclamar', async () => {
  const r = await pedir('POST', '/reclamar', null, { negocio: 'MX Óptica', nombre: 'Gus' }); assert.equal(r.s, 200); T.dueno = r.b.token;
  assert.equal((await pedir('POST', '/reclamar', null, { negocio: 'X', nombre: 'Y' })).s, 409);
  assert.equal((await pedir('GET', '/estado')).b.reclamado, true);
});
test('códigos: un solo uso y con su puesto', async () => {
  const a = await unir('administrador', 'Adi'), v = await unir('vendedor', 'Ana'); assert.equal(a.r.b.rol, 'administrador'); T.admin = a.r.b.token; T.vend = v.r.b.token;
  assert.equal((await pedir('POST', '/unirse', null, { codigo: v.c })).s, 400);
  assert.equal((await pedir('POST', '/invitar', T.admin, { rol: 'dueno', nombre: 'x' })).s, 403);
});
test('sin clave o con puesto de vendedor no se ve nada ajeno', async () => {
  assert.equal((await pedir('GET', '/recibos')).s, 401); assert.equal((await pedir('GET', '/recibos', 'x'.repeat(43))).s, 401);
  for (const [m, r] of [['GET', '/recibos'], ['GET', '/aparatos'], ['POST', '/recibos/aaaaaaaaaaaa/enviado'], ['DELETE', '/aparatos/aaaaaaaaaaaa']]) assert.equal((await pedir(m, r, T.vend)).s, 403, r);
  assert.equal((await pedir('GET', '/estado', null, null, 'https://malo.example')).h.get('access-control-allow-origin'), null);
  assert.equal((await fetch(U + '/recibos', { method: 'OPTIONS', headers: { Origin: 'https://malo.example' } })).status, 403);
});
const recibo = (clave) => ({ clave, cliente: 'Ale Prueba', telefono: '229 000 0000', folio: 12, total: 185000, sucursal: 'Plaza Bravo', empleado: 'Ana', imagen: PNG });
test('suscripción: solo servicios conocidos', async () => {
  assert.equal((await pedir('PUT', '/avisos', T.admin, { ...A.admin.sus, endpoint: 'https://malo.example/x' })).s, 400);
  assert.equal((await pedir('PUT', '/avisos', T.admin, { ...A.admin.sus, endpoint: 'https://fcm.googleapis.com.malo.example/x' })).s, 400);
  for (const k of ['admin', 'dueno', 'vend']) assert.equal((await pedir('PUT', '/avisos', T[k], A[k].sus)).s, 200);
});
let enlace, id;
test('el vendedor pide el envío y solo le llega al administrador, cifrado', async () => {
  const r = await pedir('POST', '/recibos', T.vend, recibo('v1')); assert.deepEqual([r.s, r.b.avisados], [200, 1]); id = r.b.id;
  assert.deepEqual(recibidos.map((x) => x.a), ['admin']); assert.ok(!recibidos[0].cuerpo.includes('Ale'));
  const d = abrir(A.admin, recibidos[0]); assert.equal(d.cliente, 'Ale Prueba'); assert.equal(d.telefono, '2290000000'); assert.equal(d.total, 185000); enlace = d.enlace;
  assert.equal((await pedir('POST', '/recibos', T.vend, recibo('v1'))).b.repetido, true); assert.equal(recibidos.length, 1);
  for (const mal of [{ telefono: '123' }, { imagen: btoa('<script>') }, { total: 'x' }]) assert.equal((await pedir('POST', '/recibos', T.vend, { ...recibo('v9'), ...mal })).s, 400);
});
test('el enlace muestra el ticket; un enlace inventado no', async () => {
  const p = await fetch(enlace), h = await p.text(); assert.equal(p.status, 200); assert.match(h, /Recibo #12/); assert.doesNotMatch(h, /2290000000|Ale/); assert.match(p.headers.get('x-robots-tag'), /noindex/);
  assert.equal((await fetch(enlace + '.png')).headers.get('content-type'), 'image/png'); assert.equal((await fetch(U + '/t/' + 'a'.repeat(32))).status, 404);
});
test('al marcarlo enviado se borran nombre y teléfono y sale de la lista', async () => {
  assert.equal((await pedir('GET', '/recibos', T.admin)).b[0].telefono, '2290000000');
  assert.equal((await pedir('POST', `/recibos/${id}/enviado`, T.admin)).s, 200); assert.deepEqual((await pedir('GET', '/recibos', T.dueno)).b, []); assert.equal((await fetch(enlace)).status, 200);
});
test('10 am: solo despierta a quien tiene un pago para hoy, sin datos del cliente', async () => {
  recibidos.length = 0; await pedir('PUT', '/fechas', T.dueno, { fechas: ['2020-01-01'] }); await pedir('PUT', '/fechas', T.vend, { fechas: ['2099-01-01'] });
  await fetch(U + '/__scheduled?cron=0+16+*+*+*'); for (let i = 0; i < 20 && !recibidos.length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(recibidos.map((x) => x.a), ['dueno']); assert.deepEqual(abrir(A.dueno, recibidos[0]), { tipo: 'pagos' });
});
test('aparato que ya no recibe: se limpia y el aviso pasa al dueño', async () => {
  recibidos.length = 0; responde = 410; assert.equal((await pedir('POST', '/recibos', T.vend, recibo('v2'))).b.avisados, 0); responde = 201;
  assert.equal((await pedir('POST', '/recibos', T.vend, recibo('v3'))).b.avisados, 1); assert.deepEqual(recibidos.map((x) => x.a), ['admin', 'dueno']);
});
test('aviso de prueba: solo el dueño, y llega al aparato elegido', async () => {
  const id = (await pedir('GET', '/aparatos', T.dueno)).b.find((x) => x.rol === 'administrador').id;
  await pedir('PUT', '/avisos', T.admin, A.admin.sus); recibidos.length = 0;
  assert.equal((await pedir('POST', `/aparatos/${id}/probar`, T.vend)).s, 403);
  assert.equal((await pedir('POST', `/aparatos/${id}/probar`, T.dueno)).b.enviado, true);
  assert.deepEqual(abrir(A.admin, recibidos[0]), { tipo: 'prueba' });
});
test('datos compartidos: el dueño es el punto de partida y cada puesto recibe y cambia lo suyo', async () => {
  const sinc = (tk, desde, cambios = [], fin = false) => pedir('POST', '/sinc', tk, { desde, cambios, fin });
  const prod = (id, precio) => ({ t: 'productos', id, d: { id, nombre: 'Art ' + id, precio, costo: 777 } }), per = (l) => ({ t: 'ajustes', id: 'personal', d: { id: 'personal', valor: l } });
  const gus = { id: 'g', rol: 'dueno', pin: 'x' }, ana = { id: 'a', rol: 'vendedor', pin: 'y' };
  assert.equal((await sinc(null, 0)).s, 401);
  assert.deepEqual((await sinc(T.admin, 0, [prod('intruso', 1)])).b, { listo: false, v: 0, cambios: [], rechazados: [] });
  assert.equal((await sinc(T.dueno, 0, [prod('p1', 100), { t: 'proveedores', id: 'pv', d: { id: 'pv', nombre: 'Prov' } }])).b.listo, false);
  assert.equal((await sinc(T.vend, 0)).b.listo, false); // a medias todavía no se reparte
  const s = (await sinc(T.dueno, 0, [prod('p2', 200), per([gus, ana])], true)).b; assert.equal(s.listo, true); assert.equal(s.v, 4);
  const v = await sinc(T.vend, 0); assert.deepEqual(v.b.cambios.map((c) => c.id), ['p1', 'p2', 'personal']); assert.ok(!JSON.stringify(v.b).includes('777') && !JSON.stringify(v.b).includes('Prov'));
  // vendedor: no cambia nada y recibe la versión buena, sin costo
  const rv = (await sinc(T.vend, 4, [prod('p1', 1), { t: 'productos', id: 'p2', d: null }])).b; assert.deepEqual(rv.rechazados.map((c) => [c.id, c.d.precio, c.d.costo]), [['p1', 100, undefined], ['p2', 200, undefined]]); assert.equal(rv.v, 4);
  // administrador: precios y personal sí; tocar al dueño, nombrar otro, puestos o negocio no
  const ra = (await sinc(T.admin, 4, [prod('p1', 150), { t: 'productos', id: 'p2', d: null }, per([gus, ana, { id: 'n', rol: 'vendedor' }])])).b; assert.deepEqual(ra.rechazados, []); assert.equal(ra.v, 7);
  for (const c of [per([{ ...gus, pin: 'robado' }]), per([gus, { ...ana, rol: 'dueno' }]), { t: 'ajustes', id: 'personal', d: null }, { t: 'ajustes', id: 'roles', d: { id: 'roles', valor: {} } }, { t: 'ajustes', id: 'negocio', d: { id: 'negocio', valor: {} } }]) assert.equal((await sinc(T.admin, 7, [c])).b.rechazados.length, 1);
  const d = (await sinc(T.dueno, 4)).b; assert.deepEqual(d.cambios.map((c) => [c.id, c.d?.precio ?? null]), [['p1', 150], ['p2', null], ['personal', null]]);
  for (const c of [{ t: 'recibos', id: 'x', d: null }, { t: 'ajustes', id: 'recuperacion', d: { id: 'recuperacion' } }, { t: 'productos', id: 'a', d: { id: 'b' } }]) assert.equal((await sinc(T.dueno, 0, [c])).s, 400);
  // muchos datos: llegan por partes, sin perder ninguno
  await sinc(T.dueno, 7, Array.from({ length: 5 }, (_, i) => ({ t: 'productos', id: 'g' + i, d: { id: 'g' + i, imagen: 'x'.repeat(280000) } })));
  const ids = new Set(); let v0 = 0, vueltas = 0; for (;;) { const r = (await sinc(T.admin, v0)).b; r.cambios.forEach((c) => ids.add(c.id)); v0 = r.v; vueltas++; if (!r.mas) break; } assert.ok(vueltas > 1); assert.equal(ids.size, 9);
});
test('quitar un aparato le cierra el paso; no se puede quedar sin dueño', async () => {
  const l = (await pedir('GET', '/aparatos', T.dueno)).b; assert.equal(l.length, 3); assert.ok(!JSON.stringify(l).includes('huella'));
  assert.equal((await pedir('DELETE', '/aparatos/' + l.find((x) => x.rol === 'vendedor').id, T.dueno)).s, 200); assert.equal((await pedir('GET', '/yo', T.vend)).s, 401);
  assert.equal((await pedir('DELETE', '/yo', T.dueno)).s, 409);
});
test('adivinar códigos se bloquea', async () => {
  let s; for (let i = 0; i < 22; i++) s = (await pedir('POST', '/unirse', null, { codigo: 'ZZZZZZZ' + (i % 10) })).s; assert.equal(s, 429);
});
