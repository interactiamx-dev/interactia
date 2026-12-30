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
  proc = spawn('npx', ['wrangler', 'dev', '--local', '--port', PUERTO, '--inspector-port', '9298', '--ip', '127.0.0.1', '--test-scheduled', '--persist-to', dir, '--var', 'LOCAL:1', '--show-interactive-dev-session=false'], { stdio: 'pipe', detached: true, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost' } });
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
test('el vendedor pide el envío y le llega al administrador y al dueño, cifrado', async () => {
  const r = await pedir('POST', '/recibos', T.vend, recibo('v1')); assert.deepEqual([r.s, r.b.avisados], [200, 2]); id = r.b.id;
  assert.deepEqual(recibidos.map((x) => x.a).sort(), ['admin', 'dueno']); assert.ok(recibidos.every((x) => !x.cuerpo.includes('Ale')));
  const d = abrir(A.admin, recibidos.find((x) => x.a === 'admin')); assert.equal(d.cliente, 'Ale Prueba'); assert.equal(d.telefono, '2290000000'); assert.equal(d.total, 185000); enlace = d.enlace;
  const g = abrir(A.dueno, recibidos.find((x) => x.a === 'dueno')); assert.deepEqual([g.informativo, g.cliente, g.telefono, g.enlace], [true, 'Ale Prueba', undefined, undefined]); // al dueño solo se le informa
  assert.equal((await pedir('POST', '/recibos', T.vend, recibo('v1'))).b.repetido, true); assert.equal(recibidos.length, 2);
  for (const mal of [{ telefono: '123' }, { imagen: btoa('<script>') }, { total: 'x' }]) assert.equal((await pedir('POST', '/recibos', T.vend, { ...recibo('v9'), ...mal })).s, 400);
});
test('el enlace muestra el ticket; un enlace inventado no', async () => {
  const p = await fetch(enlace), h = await p.text(); assert.equal(p.status, 200); assert.match(h, /Recibo #12/); assert.doesNotMatch(h, /2290000000|Ale/); assert.match(p.headers.get('x-robots-tag'), /noindex/);
  assert.equal((await fetch(enlace + '.png')).headers.get('content-type'), 'image/png'); assert.equal((await fetch(U + '/t/' + 'a'.repeat(32))).status, 404);
});
test('al marcarlo enviado se borran nombre y teléfono y sale de la lista', async () => {
  assert.equal((await pedir('GET', '/recibos', T.admin)).b[0].telefono, '2290000000');
  const espera = async (n) => { for (let i = 0; i < 30 && recibidos.length < n; i++) await new Promise((r) => setTimeout(r, 50)); };
  recibidos.length = 0; assert.equal((await pedir('POST', `/recibos/${id}/enviado`, T.admin)).s, 200); assert.deepEqual((await pedir('GET', '/recibos', T.dueno)).b, []); assert.equal((await fetch(enlace)).status, 200);
  await espera(1); assert.deepEqual(recibidos.map((x) => x.a), ['dueno']); assert.deepEqual(abrir(A.dueno, recibidos[0]), { tipo: 'recibo-enviado', informativo: true, id, cliente: 'Ale Prueba', folio: '12', total: 185000, sucursal: 'Plaza Bravo', empleado: 'Ana' });
  // Desde la notificación se marca con el enlace; repetirlo o inventarlo no hace nada
  recibidos.length = 0; await pedir('POST', '/recibos', T.vend, recibo('v1b')); const e2 = abrir(A.admin, recibidos.find((x) => x.a === 'admin')).enlace;
  assert.equal((await fetch(U + '/t/' + 'a'.repeat(32) + '/enviado', { method: 'POST' })).status, 204); assert.equal((await pedir('GET', '/recibos', T.admin)).b.length, 1);
  recibidos.length = 0; for (let i = 0; i < 2; i++) assert.equal((await fetch(e2 + '/enviado', { method: 'POST' })).status, 204);
  await espera(2); await new Promise((r) => setTimeout(r, 150)); assert.equal(recibidos.length, 2); assert.deepEqual((await pedir('GET', '/recibos', T.admin)).b, []);
});
test('10 am: solo despierta a quien tiene un pago para hoy, sin datos del cliente', async () => {
  recibidos.length = 0; await pedir('PUT', '/fechas', T.dueno, { fechas: ['2020-01-01'] }); await pedir('PUT', '/fechas', T.vend, { fechas: ['2099-01-01'] });
  await fetch(U + '/__scheduled?cron=0+16+*+*+*'); for (let i = 0; i < 20 && !recibidos.length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(recibidos.map((x) => x.a), ['dueno']); assert.deepEqual(abrir(A.dueno, recibidos[0]), { tipo: 'pagos' });
});
test('aparato que ya no recibe: se limpia y el aviso le sigue llegando al otro', async () => {
  recibidos.length = 0; responde = 410; assert.equal((await pedir('POST', '/recibos', T.vend, recibo('v2'))).b.avisados, 0); responde = 201; await pedir('PUT', '/avisos', T.dueno, A.dueno.sus);
  assert.equal((await pedir('POST', '/recibos', T.vend, recibo('v3'))).b.avisados, 1); assert.deepEqual(recibidos.slice(2).map((x) => x.a), ['dueno']);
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
  assert.deepEqual((await sinc(T.admin, 0, [prod('intruso', 1)])).b, { listo: false, v: 0, cambios: [], rechazados: [], letra: 'B' });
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
test('ventas: cada sucursal lo suyo, costos solo para jefes y ningún pago se pierde', async () => {
  const sinc = async (tk, desde, cambios = []) => { const r = await pedir('POST', '/sinc', tk, { desde, cambios }); assert.equal(r.s, 200, JSON.stringify(r.b)); return r.b; };
  const venta = (id, sucursal, x = {}) => ({ t: 'ventas', id, d: { id, folio: 'X-1', fecha: '2026-12-24T10:00:00Z', estado: 'pendiente', sucursal, total: 1000, recargo: 0, saldo: 700, lineas: [{ productoId: 'p1', precio: 1000, cantidad: 1, costo: 0 }], pagos: [{ pid: 'an', metodo: 'efectivo', monto: 300 }], programados: [{ fecha: '2027-01-01' }], ...x } });
  await sinc(T.dueno, 0, [{ t: 'ajustes', id: 'sucursales', d: { id: 'sucursales', valor: [{ id: 's1', nombre: 'Bravo' }, { id: 's2', nombre: 'Centro' }] } }]);
  let v = (await sinc(T.vend, 0, [venta('va', 'Bravo')])).v; await sinc(T.admin, 0, [venta('vb', 'Centro'), venta('vc', 'Bravo')]);
  const de = async (tk) => { const m = new Map(); let d = 0; for (;;) { const r = await sinc(tk, d); r.cambios.forEach((c) => c.t === 'ventas' && m.set(c.id, c.d)); d = r.v; if (!r.mas) return { m, r, d }; } };
  assert.deepEqual([...(await de(T.vend)).m.keys()], ['va']); // sin sucursal elegida solo ve lo que hizo ese aparato
  const ap = (await pedir('GET', '/aparatos', T.dueno)).b; assert.deepEqual(ap.map((a) => a.letra), ['A', 'B', 'C']);
  const idV = ap.find((a) => a.rol === 'vendedor').id; assert.equal((await pedir('PUT', `/aparatos/${idV}/sucursal`, T.admin, { sucursal: 's1' })).s, 403); assert.equal((await pedir('PUT', `/aparatos/${idV}/sucursal`, T.dueno, { sucursal: 's1' })).s, 200);
  const x = await de(T.vend); assert.deepEqual([...x.m.keys()].sort(), ['va', 'vc']); assert.equal(x.r.alcance, 'Bravo'); assert.equal('costo' in x.m.get('va').lineas[0], false);
  assert.equal((await de(T.dueno)).m.get('va').lineas[0].costo, 777); // el servidor puso el costo que el vendedor no conoce
  assert.equal((await sinc(T.vend, x.d, [{ t: 'ventas', id: 'va', d: null }])).rechazados.length, 1); assert.equal((await sinc(T.admin, x.d, [{ t: 'ventas', id: 'va', d: null }])).rechazados.length, 1);
  // Los dos cobran el mismo saldo sin internet
  const cobro = (pid) => venta('va', 'Bravo', { estado: 'completada', saldo: 0, programados: [], pagos: [{ pid: 'an', metodo: 'efectivo', monto: 300 }, { pid, metodo: 'efectivo', monto: 700 }] });
  await sinc(T.vend, x.d, [cobro('uno')]); const c = (await sinc(T.admin, x.d, [cobro('dos')])).cambios.filter((y) => y.id === 'va').at(-1).d;
  assert.deepEqual([c.pagos.map((p) => p.pid).sort(), c.estado, c.saldo, c.sobrepago], [['an', 'dos', 'uno'], 'completada', 0, 700]);
  // Una versión vieja que solo movió las fechas no deshace el cobro; una cancelación no se deshace
  await sinc(T.vend, 0, [venta('va', 'Bravo', { programados: [{ fecha: '2027-02-02' }] })]); assert.equal((await de(T.dueno)).m.get('va').estado, 'completada');
  await sinc(T.admin, 0, [venta('vc', 'Bravo', { estado: 'cancelada' })]); await sinc(T.vend, 0, [{ ...cobro('tres'), id: 'vc', d: { ...cobro('tres').d, id: 'vc' } }]); const vc = (await de(T.dueno)).m.get('vc'); assert.equal(vc.estado, 'cancelada'); assert.equal(vc.pagos.length, 2);
  // Un vendedor no puede reembolsar ni cancelar: el recibo sigue vigente, con sus pagos, y la pieza no regresa
  await sinc(T.dueno, 0, [venta('vd', 'Bravo')]);
  const no = await sinc(T.vend, 0, [venta('vd', 'Bravo', { estado: 'reembolsada', fechaAnulacion: '2026-12-25T10:00:00Z' }), { t: 'movimientos', id: 'vd-x-p1', d: { id: 'vd-x-p1', productoId: 'p1', cantidad: 1, sucursal: 'Bravo', tipo: 'reembolso', fecha: '2026-12-25T10:00:00Z' } }]);
  assert.deepEqual(no.rechazados.map((r) => [r.id, r.d]), [['vd-x-p1', null]]); assert.equal(no.cambios.filter((y) => y.id === 'vd').at(-1).d.estado, 'pendiente');
  const vd = (await de(T.dueno)).m.get('vd'); assert.deepEqual([vd.estado, vd.saldo, 'fechaAnulacion' in vd], ['pendiente', 700, false]);
  await sinc(T.admin, 0, [venta('vd', 'Bravo', { estado: 'cancelada' })]); assert.equal((await de(T.vend)).m.get('vd').estado, 'cancelada');
  // Inventario: movimientos por sucursal, sin repetir ni cambiar uno ya anotado
  const mov = (id, sucursal, cantidad, tipo = 'venta') => ({ t: 'movimientos', id, d: { id, productoId: 'p1', cantidad, sucursal, tipo, fecha: '2026-12-24T10:00:00Z' } }), inv = async (tk) => { const m = {}; let d = 0; for (;;) { const r = await sinc(tk, d); r.cambios.forEach((c) => c.t === 'movimientos' && c.d && (m[c.id] = c.d.cantidad)); d = r.v; if (!r.mas) return m; } };
  await sinc(T.dueno, 0, [mov('base-p1', '', 10, 'base'), mov('i1', 'Centro', 4)]); assert.deepEqual(await inv(T.vend), { 'base-p1': 10 });
  assert.equal((await sinc(T.admin, 0, [mov('base-p1', '', 99, 'base')])).cambios.filter((c) => c.id === 'base-p1').at(-1).d.cantidad, 10); assert.equal((await sinc(T.admin, 0, [mov('base-p9', '', 5, 'base')])).rechazados[0].d, null);
  await sinc(T.vend, 0, [mov('i2', 'Bravo', -1)]); await sinc(T.admin, 0, [mov('i2', 'Bravo', -7)]); assert.equal((await sinc(T.vend, 0, [{ t: 'movimientos', id: 'i2', d: null }])).rechazados[0].d.cantidad, -1); assert.deepEqual(await inv(T.dueno), { 'base-p1': 10, i1: 4, i2: -1 });
  // Turnos: por sucursal y un corte hecho no se cambia; las comisiones no llegan al vendedor y solo las pone el dueño
  const tur = (id, sucursal, x = {}) => ({ t: 'turnos', id, d: { id, tipo: 'turno', sucursal, fondo: 100, fecha: '2026-12-24T10:00:00Z', ...x } }), todo = async (tk) => { const m = {}; let d = 0; for (;;) { const r = await sinc(tk, d); r.cambios.forEach((c) => (m[c.t + '/' + c.id] = c.d)); d = r.v; if (!r.mas) return m; } };
  await sinc(T.vend, 0, [tur('t1', 'Bravo')]); await sinc(T.dueno, 0, [tur('t2', 'Centro'), { t: 'ajustes', id: 'comisiones', d: { id: 'comisiones', valor: { x: [] } } }]);
  await sinc(T.vend, 0, [tur('t1', 'Bravo', { cerrado: '2026-12-24T12:00:00Z', contado: 5 })]); await sinc(T.admin, 0, [tur('t1', 'Bravo', { cerrado: '2026-12-24T12:00:00Z', contado: 99 })]);
  const tv = await todo(T.vend), td = await todo(T.dueno); assert.equal(td['turnos/t1'].contado, 5); assert.ok(td['turnos/t2'] && td['ajustes/comisiones']); assert.ok(!tv['ajustes/comisiones'] && !tv['turnos/t2'] && tv['turnos/t1']);
  const sal = (id, x) => ({ t: 'turnos', id, d: { id, tipo: 'mov', clase: 'salida', sucursal: 'Bravo', monto: 500, motivo: 'Tallado', cliente: 'Ana', clienteId: 'x', empleado: 'Eli', fecha: '2026-12-24T11:00:00Z', ...x } });
  await sinc(T.admin, 0, [sal('s1', { jefe: 'Administrador' })]); await sinc(T.vend, 0, [sal('s2', {})]); const sv = await todo(T.vend); assert.deepEqual([sv['turnos/s1'].motivo, sv['turnos/s1'].monto, sv['turnos/s1'].cliente, sv['turnos/s1'].empleado, sv['turnos/s2'].cliente], ['Administrador', 500, undefined, undefined, 'Ana']);
  await sinc(T.vend, 0, [{ t: 'turnos', id: 's1', d: sv['turnos/s1'] }]); assert.equal((await todo(T.dueno))['turnos/s1'].motivo, 'Tallado'); // el vendedor no borra el detalle
  const mot = { t: 'ajustes', id: 'motivos_caja', d: { id: 'motivos_caja', valor: { salida: ['Cambio'] } } }; for (const tk of [T.vend, T.admin]) assert.equal((await sinc(tk, 0, [mot])).rechazados.length, 1);
  await sinc(T.dueno, 0, [mot]); assert.ok((await todo(T.vend))['ajustes/motivos_caja']); // el vendedor las recibe, solo el dueño las cambia
  for (const tk of [T.vend, T.admin]) assert.equal((await sinc(tk, 0, [{ t: 'ajustes', id: 'comisiones', d: { id: 'comisiones', valor: {} } }])).rechazados.length, 1);
  // Clientes: cada sucursal los suyos; el que no tiene se queda con la de su compra; al moverlo, deja de verse
  const cli = (id, x) => ({ t: 'clientes', id, d: { id, nombre: id, creado: '2026-12-24', ...x } }), suyos = async (tk) => { const m = new Map(); let d = 0; for (;;) { const r = await sinc(tk, d); r.cambios.forEach((c) => c.t === 'clientes' && (c.d ? m.set(c.id, c.d.sucursal) : m.delete(c.id))); d = r.v; if (!r.mas) return Object.fromEntries(m); } };
  const rc = await sinc(T.vend, 0, [cli('kv')]); assert.equal(rc.cambios.find((c) => c.id === 'kv').d.sucursal, 'Bravo');
  await sinc(T.admin, 0, [cli('kc', { sucursal: 'Centro' }), cli('kn')]); assert.deepEqual(await suyos(T.vend), { kv: 'Bravo' });
  await sinc(T.admin, 0, [venta('vn', 'Bravo', { clienteId: 'kn', fecha: '2026-01-01T00:00:00Z' })]); assert.deepEqual(await suyos(T.vend), { kv: 'Bravo', kn: 'Bravo' }); assert.deepEqual(await suyos(T.dueno), { kv: 'Bravo', kn: 'Bravo', kc: 'Centro' });
  const corte = (await de(T.vend)).d; await sinc(T.admin, corte, [cli('kv', { sucursal: 'Centro' })]); assert.deepEqual((await sinc(T.vend, corte)).cambios.map((c) => [c.id, c.d]), [['kv', null]]);
  // Notificación de cada venta: al dueño y al administrador, nunca al que vendió
  await pedir('PUT', '/avisos', T.dueno, A.dueno.sus); await pedir('PUT', '/avisos', T.admin, A.admin.sus); await pedir('PUT', '/avisos', T.vend, A.vend.sus); responde = 201; const ahora = new Date().toISOString();
  const espera = async (n) => { for (let i = 0; i < 40 && recibidos.length < n; i++) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => setTimeout(r, 150)); const l = recibidos.splice(0); return Object.fromEntries(l.map((r) => [r.a, abrir(A[r.a], r)])); };
  recibidos.length = 0; const nueva = (id, x) => venta(id, 'Bravo', { fecha: ahora, empleado: 'Genesis', clienteNombre: 'Secreto', folio: 'C-9', ...x });
  await sinc(T.vend, 0, [nueva('n1')]); let l = await espera(2); assert.deepEqual(Object.keys(l).sort(), ['admin', 'dueno']); assert.deepEqual([l.dueno.de, l.dueno.monto, l.dueno.saldo, l.dueno.sucursal, l.dueno.empleado, l.dueno.folio], ['anticipo', 300, 700, 'Bravo', 'Genesis', 'C-9']); assert.ok(!JSON.stringify(l).includes('Secreto'));
  const pagado = { estado: 'completada', saldo: 0, pagos: [{ pid: 'an', metodo: 'efectivo', monto: 300 }, { pid: 'z', metodo: 'efectivo', monto: 700, fecha: ahora }] };
  await sinc(T.admin, 0, [nueva('n1', pagado)]); l = await espera(1); assert.deepEqual(Object.keys(l), ['dueno']); assert.deepEqual([l.dueno.de, l.dueno.monto], ['saldo', 700]);
  await sinc(T.vend, 0, [nueva('n1', pagado), nueva('vieja0', { fecha: '2026-01-01T00:00:00Z' })]); assert.deepEqual(await espera(0), {}); // repetida o atrasada: no avisa
  await sinc(T.vend, 0, [1, 2, 3, 4].map((n) => nueva('m' + n, pagado))); assert.equal(recibidos.length <= 2, true); l = await espera(2); assert.deepEqual([l.admin.tipo, l.admin.n, l.admin.sucursal], ['ventas', 4, 'Bravo']);
  assert.equal((await sinc(T.vend, 0, [{ t: 'clientes', id: 'c1', d: { id: 'c1', nombre: 'Cli', creado: '2026-12-24' } }])).rechazados.length, 0); assert.equal((await sinc(T.vend, 0, [{ t: 'clientes', id: 'c1', d: null }])).rechazados[0].d.nombre, 'Cli');
  assert.equal((await pedir('POST', '/sinc', T.vend, { desde: 0, cambios: [{ t: 'cuentas', id: 'k', d: { id: 'k', tipo: 'ticket' } }] })).s, 400);
  // Empezar en tiempo real: lo de prueba que venga atrasado de otro aparato ya no entra
  await sinc(T.dueno, 0, [{ t: 'ajustes', id: 'arranque', d: { id: 'arranque', valor: '2026-12-25T00:00:00Z' } }, ...['va', 'vb', 'vc'].map((id) => ({ t: 'ventas', id, d: null }))]);
  const r = await sinc(T.vend, 0, [venta('va', 'Bravo'), venta('vieja', 'Bravo'), venta('real', 'Bravo', { fecha: '2026-12-26T00:00:00Z' })]); assert.deepEqual(r.rechazados.map((y) => [y.id, y.d]), [['va', null], ['vieja', null]]);
});
test('quitar un aparato le cierra el paso; no se puede quedar sin dueño', async () => {
  const l = (await pedir('GET', '/aparatos', T.dueno)).b; assert.equal(l.length, 3); assert.ok(!JSON.stringify(l).includes('huella'));
  assert.equal((await pedir('DELETE', '/aparatos/' + l.find((x) => x.rol === 'vendedor').id, T.dueno)).s, 200); assert.equal((await pedir('GET', '/yo', T.vend)).s, 401);
  assert.equal((await pedir('DELETE', '/yo', T.dueno)).s, 409);
});
test('adivinar códigos se bloquea', async () => {
  let s; for (let i = 0; i < 22; i++) s = (await pedir('POST', '/unirse', null, { codigo: 'ZZZZZZZ' + (i % 10) })).s; assert.equal(s, 429);
});
