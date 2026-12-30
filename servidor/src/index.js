// Servidor de Interactia: pasa los recibos por enviar al administrador y despierta los avisos de anticipo.
// Guarda aparatos autorizados, recibos pendientes (se borran nombre y teléfono al enviarse), fechas de aviso
// y los datos compartidos entre aparatos (datos.js).
import { DurableObject } from 'cloudflare:workers';
import { crearClaves, enviar, suscripcionValida, b64u } from './push.js';
import { Datos } from './datos.js';

const MIN = 60e3, DIA = 24 * 3600e3;
const DIAS_TICKET = 7, DIAS_PENDIENTE = 7, MAX_IMAGEN = 1_000_000, ROLES = ['dueno', 'administrador', 'vendedor'];
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
class Falla extends Error { constructor(estado, m) { super(m); this.estado = estado; } }
const exige = (ok, m, estado = 400) => { if (!ok) throw new Falla(estado, m); };
const texto = (v, max, que) => { exige(typeof v === 'string' && v.trim() && v.length <= max, `Falta o no es válido: ${que}`); return v.trim(); };
const azar = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));
const huella = async (t) => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
const codigoNuevo = () => { let c = ''; while (c.length < 8) { const [n] = crypto.getRandomValues(new Uint8Array(1)); if (n < 248) c += LETRAS[n % 31]; } return c; };
const hoyMexico = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const pesos = (c) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(c / 100);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export default {
  async fetch(req, env) {
    const origen = req.headers.get('Origin'), permitido = !!origen && env.ORIGENES.split(',').includes(origen);
    const cors = permitido ? { 'Access-Control-Allow-Origin': origen, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Max-Age': '86400' } : { Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: permitido ? 204 : 403, headers: cors });
    const r = await env.NEGOCIO.get(env.NEGOCIO.idFromName('principal')).fetch(req);
    const out = new Response(r.body, r); for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    out.headers.set('X-Content-Type-Options', 'nosniff');
    return out;
  },
  async scheduled(_e, env) { await env.NEGOCIO.get(env.NEGOCIO.idFromName('principal')).diario(); },
};

export class Negocio extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS conf (id TEXT PRIMARY KEY, valor TEXT);
      CREATE TABLE IF NOT EXISTS aparatos (id TEXT PRIMARY KEY, huella TEXT UNIQUE, rol TEXT, nombre TEXT, creado INTEGER, visto INTEGER, sus TEXT, fechas TEXT);
      CREATE TABLE IF NOT EXISTS codigos (huella TEXT PRIMARY KEY, rol TEXT, nombre TEXT, vence INTEGER);
      CREATE TABLE IF NOT EXISTS intentos (cuando INTEGER);
      CREATE TABLE IF NOT EXISTS recibos (id TEXT PRIMARY KEY, clave TEXT UNIQUE, ticket TEXT UNIQUE, folio TEXT, total INTEGER, cliente TEXT, telefono TEXT, sucursal TEXT, empleado TEXT, creado INTEGER, enviado INTEGER, imagen BLOB)`);
    for (const c of ['sucursal TEXT', 'letra TEXT']) try { this.sql.exec('ALTER TABLE aparatos ADD COLUMN ' + c); } catch { /* ya está */ }
    for (const a of this.sql.exec('SELECT id FROM aparatos WHERE letra IS NULL ORDER BY creado').toArray()) this.sql.exec('UPDATE aparatos SET letra=? WHERE id=?', this.letraNueva(), a.id);
    this.datos = new Datos(this.sql, (id, valor) => this.conf(id, valor));
  }
  uno(q, ...a) { return this.sql.exec(q, ...a).toArray()[0]; }
  conf(id, valor) {
    if (valor !== undefined) { this.sql.exec('INSERT OR REPLACE INTO conf VALUES (?,?)', id, JSON.stringify(valor)); return valor; }
    const f = this.uno('SELECT valor FROM conf WHERE id=?', id); return f ? JSON.parse(f.valor) : null;
  }
  async claves() { return this.conf('vapid') || this.ctx.blockConcurrencyWhile(async () => this.conf('vapid') || this.conf('vapid', await crearClaves())); }

  async fetch(req) {
    try {
      const u = new URL(req.url), t = u.pathname.match(/^\/t\/([\w-]{32})(\.png)?$/);
      if (t && ['GET', 'HEAD'].includes(req.method)) return this.ticket(t[1], !!t[2], u);
      // Desde la notificación no hay clave a la mano: el enlace (imposible de adivinar) basta para marcarlo como enviado
      const te = req.method === 'POST' && u.pathname.match(/^\/t\/([\w-]{32})\/enviado$/);
      if (te) { this.marcarEnviado('ticket', te[1]); return new Response(null, { status: 204 }); }
      exige(Number(req.headers.get('Content-Length') || 0) < 1.6e6, 'Demasiado grande', 413);
      const r = await this.ruta(req, `${req.method} ${u.pathname}`, u);
      return Response.json(r ?? { ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
      if (!(e instanceof Falla)) console.error(e.message);
      return Response.json({ error: e instanceof Falla ? e.message : 'Error del servidor' }, { status: e.estado || 500, headers: { 'Cache-Control': 'no-store' } });
    }
  }
  async quien(req, ...roles) {
    const tk = /^Bearer ([\w-]{43})$/.exec(req.headers.get('Authorization') || '')?.[1];
    const a = tk && this.uno('SELECT id, rol, nombre, sus, visto, sucursal, letra FROM aparatos WHERE huella=?', await huella(tk));
    exige(a, 'Este aparato no está autorizado', 401);
    exige(!roles.length || roles.includes(a.rol), 'Tu puesto no puede hacer esto', 403);
    if (Date.now() - a.visto > 10 * MIN) this.sql.exec('UPDATE aparatos SET visto=? WHERE id=?', Date.now(), a.id);
    return a;
  }
  async alta(rol, nombre) {
    const token = azar(32), id = azar(9), h = await huella(token);
    return { fila: [id, h, rol, nombre, Date.now(), Date.now()], sale: { id, token, rol, nombre } };
  }
  /** Letra de los recibos de cada aparato (A-15, B-7). Nunca se repite, aunque el aparato se quite. */
  letraNueva() { let n = this.conf('letras') || 0, l = ''; this.conf('letras', n + 1); for (n++; n > 0; n = Math.floor((n - 1) / 26)) l = String.fromCharCode(65 + ((n - 1) % 26)) + l; return l; }
  insertar(fila) { this.sql.exec('INSERT INTO aparatos (id,huella,rol,nombre,creado,visto,letra) VALUES (?,?,?,?,?,?,?)', ...fila, this.letraNueva()); }

  async ruta(req, r, u) {
    const leer = async () => { try { const b = await req.json(); exige(b && typeof b === 'object', 'Datos no válidos'); return b; } catch (e) { throw e instanceof Falla ? e : new Falla(400, 'Datos no válidos'); } };
    switch (r) {
      case 'GET /estado': return { servidor: 'interactia', version: 4, reclamado: !!this.conf('negocio'), perfil: this.env.PERFIL || '' };
      // El primer aparato que se conecta es el del dueño; después ya nadie puede hacerlo así
      case 'POST /reclamar': {
        const b = await leer(), negocio = texto(b.negocio, 80, 'negocio'), a = await this.alta('dueno', texto(b.nombre, 60, 'nombre'));
        exige(!this.conf('negocio'), 'Este servidor ya tiene dueño. Pide un código para unirte.', 409);
        this.conf('negocio', negocio); this.insertar(a.fila); return a.sale;
      }
      case 'POST /invitar': {
        await this.quien(req, 'dueno'); const b = await leer(), nombre = texto(b.nombre, 60, 'nombre'); exige(ROLES.includes(b.rol), 'Puesto no válido');
        const codigo = codigoNuevo(), h = await huella(codigo), vence = Date.now() + 15 * MIN;
        this.sql.exec('DELETE FROM codigos WHERE vence<?', Date.now()); this.sql.exec('INSERT INTO codigos VALUES (?,?,?,?)', h, b.rol, nombre, vence);
        return { codigo, vence };
      }
      case 'POST /unirse': {
        const b = await leer(), h = await huella(texto(b.codigo, 20, 'código').toUpperCase().replace(/[^A-Z0-9]/g, ''));
        this.sql.exec('DELETE FROM intentos WHERE cuando<?', Date.now() - 60 * MIN);
        exige(this.uno('SELECT COUNT(*) n FROM intentos').n < 20, 'Demasiados intentos. Espera una hora.', 429);
        const c = this.uno('SELECT rol, nombre FROM codigos WHERE huella=? AND vence>?', h, Date.now());
        if (!c) { this.sql.exec('INSERT INTO intentos VALUES (?)', Date.now()); throw new Falla(400, 'Código incorrecto o vencido'); }
        this.sql.exec('DELETE FROM codigos WHERE huella=?', h); // un solo uso
        const a = await this.alta(c.rol, c.nombre); this.insertar(a.fila); return a.sale;
      }
      case 'GET /yo': { const a = await this.quien(req); return { id: a.id, rol: a.rol, nombre: a.nombre, avisos: !!a.sus, vapid: (await this.claves()).publica }; }
      case 'DELETE /yo': {
        const a = await this.quien(req);
        exige(a.rol !== 'dueno' || this.uno("SELECT COUNT(*) n FROM aparatos WHERE rol='dueno'").n > 1, 'Es el único aparato de dueño: conecta otro antes de quitar este', 409);
        this.sql.exec('DELETE FROM aparatos WHERE id=?', a.id); if (this.conf('semilla') === a.id) this.conf('semilla', null); return;
      }
      case 'GET /aparatos': { const yo = await this.quien(req, 'dueno'); return this.sql.exec('SELECT id, rol, nombre, visto, sucursal, letra, sus IS NOT NULL AS avisos FROM aparatos ORDER BY creado').toArray().map((a) => ({ ...a, avisos: !!a.avisos, este: a.id === yo.id })); }
      case 'PUT /avisos': {
        const a = await this.quien(req), b = await leer(); exige(suscripcionValida(b, this.env.LOCAL === '1'), 'Suscripción no válida');
        const s = JSON.stringify({ endpoint: b.endpoint, keys: { p256dh: b.keys.p256dh, auth: b.keys.auth } });
        this.sql.exec('UPDATE aparatos SET sus=NULL WHERE sus=? AND id<>?', s, a.id); this.sql.exec('UPDATE aparatos SET sus=? WHERE id=?', s, a.id); return;
      }
      case 'DELETE /avisos': { const a = await this.quien(req); this.sql.exec('UPDATE aparatos SET sus=NULL WHERE id=?', a.id); return; }
      case 'PUT /fechas': { // solo fechas, sin nombres ni saldos
        const a = await this.quien(req), b = await leer(); exige(Array.isArray(b.fechas) && b.fechas.length <= 400 && b.fechas.every((f) => /^\d{4}-\d\d-\d\d$/.test(f)), 'Fechas no válidas');
        this.sql.exec('UPDATE aparatos SET fechas=? WHERE id=?', JSON.stringify([...new Set(b.fechas)]), a.id); return;
      }
      case 'POST /sinc': { const a = await this.quien(req), b = await leer(); const { avisos, ...r } = this.ctx.storage.transactionSync(() => this.datos.sincronizar(a, b, Falla));
        if (avisos?.length) this.ctx.waitUntil(this.avisarVentas(a, avisos)); return r; }
      case 'POST /recibos': return this.recibir(await this.quien(req), await leer(), u);
      case 'GET /recibos': {
        await this.quien(req, 'dueno', 'administrador');
        return this.sql.exec('SELECT id, ticket, folio, total, cliente, telefono, sucursal, empleado, creado FROM recibos WHERE enviado IS NULL ORDER BY creado').toArray().map(({ ticket, ...x }) => ({ ...x, enlace: `${u.origin}/t/${ticket}`, hayAdmin: this.hayAdmin() }));
      }
    }
    const env = r.match(/^POST \/recibos\/([\w-]{12})\/enviado$/);
    if (env) { const a = await this.quien(req, 'dueno', 'administrador'); this.marcarEnviado('id', env[1], a.id); return; }
    const prueba = r.match(/^POST \/aparatos\/([\w-]{12})\/probar$/);
    if (prueba) {
      await this.quien(req, 'dueno'); const a = this.uno('SELECT id, sus FROM aparatos WHERE id=?', prueba[1]);
      exige(a?.sus, 'Ese aparato no tiene los avisos activados', 409);
      return { enviado: (await this.avisar([a], { tipo: 'prueba' })) === 1 };
    }
    const suc = r.match(/^PUT \/aparatos\/([\w-]{12})\/sucursal$/);
    if (suc) { await this.quien(req, 'dueno'); const b = await leer(); this.sql.exec('UPDATE aparatos SET sucursal=? WHERE id=?', texto(b.sucursal, 80, 'sucursal'), suc[1]); return; }
    const del = r.match(/^DELETE \/aparatos\/([\w-]{12})$/);
    if (del) { const yo = await this.quien(req, 'dueno'); exige(del[1] !== yo.id, 'No puedes quitar el aparato que estás usando'); this.sql.exec('DELETE FROM aparatos WHERE id=?', del[1]); if (this.conf('semilla') === del[1]) this.conf('semilla', null); return; }
    throw new Falla(404, 'No existe');
  }

  async recibir(a, b, u) {
    const clave = `${a.id}:${texto(b.clave, 60, 'clave')}`, tel = String(b.telefono || '').replace(/\D/g, '').slice(-10);
    const cliente = texto(b.cliente, 120, 'cliente'), folio = texto(String(b.folio ?? ''), 20, 'folio');
    exige(tel.length === 10, 'El cliente no tiene un teléfono de 10 dígitos'); exige(Number.isSafeInteger(b.total) && b.total >= 0, 'Total no válido');
    exige(typeof b.imagen === 'string' && b.imagen.length < MAX_IMAGEN * 1.37, 'La imagen del ticket es muy grande', 413);
    let img; try { img = Uint8Array.from(atob(b.imagen), (c) => c.charCodeAt(0)); } catch { throw new Falla(400, 'Imagen no válida'); }
    exige([137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => img[i] === n), 'Imagen no válida');
    const previo = this.uno('SELECT id FROM recibos WHERE clave=?', clave); if (previo) return { id: previo.id, repetido: true }; // reintento: no se duplica
    exige(this.uno('SELECT COUNT(*) n FROM recibos').n < 2000, 'Hay demasiados recibos guardados', 429);
    const f = { id: azar(9), ticket: azar(24), folio, total: b.total, cliente, telefono: tel, sucursal: String(b.sucursal || '').slice(0, 60), empleado: String(b.empleado || a.nombre).slice(0, 60) };
    this.sql.exec('INSERT INTO recibos VALUES (?,?,?,?,?,?,?,?,?,?,NULL,?)', f.id, clave, f.ticket, folio, b.total, cliente, tel, f.sucursal, f.empleado, Date.now(), img.buffer);
    // Lo manda el administrador; al dueño solo se le informa (si el negocio no tiene administrador, lo manda el dueño)
    const avisados = await this.avisar(this.jefes(a.id), { tipo: 'recibo', id: f.id, cliente, telefono: tel, folio, total: b.total, sucursal: f.sucursal, empleado: f.empleado, negocio: this.conf('negocio'), enlace: `${u.origin}/t/${f.ticket}` }, this.hayAdmin() && { tipo: 'recibo', informativo: true, id: f.id, cliente, folio, total: b.total, sucursal: f.sucursal, empleado: f.empleado });
    return { id: f.id, avisados };
  }
  /** Aparatos del dueño y del administrador que reciben avisos, menos el que lo hizo. */
  jefes(menos = '') { return this.sql.exec("SELECT id, rol, sus FROM aparatos WHERE rol IN ('dueno','administrador') AND sus IS NOT NULL AND id<>?", menos).toArray(); }
  hayAdmin() { return !!this.uno("SELECT 1 FROM aparatos WHERE rol='administrador'"); }
  /** Uno lo mandó: se borran los datos del cliente y a los demás se les quita de la lista y de la notificación. */
  marcarEnviado(campo, valor, de = '') {
    const f = this.uno(`SELECT id, cliente, folio, total, sucursal, empleado FROM recibos WHERE ${campo === 'id' ? 'id' : 'ticket'}=? AND enviado IS NULL`, valor); if (!f) return;
    this.sql.exec("UPDATE recibos SET enviado=?, cliente='', telefono='' WHERE id=?", Date.now(), f.id);
    this.ctx.waitUntil(this.avisar(this.jefes(de), { tipo: 'recibo-enviado', id: f.id }, this.hayAdmin() && { tipo: 'recibo-enviado', informativo: true, ...f }));
  }
  /** Cada venta le llega al dueño y al administrador, menos al aparato que la hizo. Muchas juntas (volvió el internet) van en un solo aviso. */
  async avisarVentas(a, avisos) {
    const para = this.jefes(a.id);
    if (!para.length) return;
    if (avisos.length > 3) return this.avisar(para, { tipo: 'ventas', n: avisos.length, monto: avisos.reduce((s, x) => s + x.monto, 0), sucursal: [...new Set(avisos.map((x) => x.sucursal).filter(Boolean))].join(' y '), id: avisos[0].id });
    for (const x of avisos) await this.avisar(para, x);
  }
  /** `alDueno`: lo que se le manda a los aparatos del dueño en lugar de `datos`. */
  async avisar(aparatos, datos, alDueno = null) {
    const claves = await this.claves(); let n = 0;
    await Promise.all(aparatos.map(async (a) => {
      try {
        const e = await enviar(JSON.parse(a.sus), a.rol === 'dueno' && alDueno || datos, claves, this.env.ORIGENES.split(',')[0]);
        if (e === 404 || e === 410) this.sql.exec('UPDATE aparatos SET sus=NULL WHERE id=? AND sus=?', a.id, a.sus); else if (e < 300) n++; else console.warn('aviso', e);
      } catch (e) { console.warn('aviso', e.message); }
    }));
    return n;
  }

  /** 10 am: despierta a los aparatos que tienen un pago para hoy (el detalle lo pone el propio aparato) y limpia lo viejo. */
  async diario() {
    this.limpiar(); const hoy = hoyMexico();
    const para = this.sql.exec('SELECT id, sus, fechas FROM aparatos WHERE sus IS NOT NULL AND fechas IS NOT NULL').toArray().filter((a) => JSON.parse(a.fechas).some((f) => f <= hoy));
    return this.avisar(para, { tipo: 'pagos' });
  }
  limpiar() {
    const a = Date.now();
    this.sql.exec('DELETE FROM recibos WHERE creado<? OR enviado<?', a - DIA * (DIAS_PENDIENTE + DIAS_TICKET), a - DIA * DIAS_TICKET);
    this.sql.exec("UPDATE recibos SET cliente='', telefono='', enviado=? WHERE enviado IS NULL AND creado<?", a, a - DIA * DIAS_PENDIENTE);
    this.sql.exec('DELETE FROM codigos WHERE vence<?', a);
  }
  ticket(id, png, u) {
    const f = this.uno('SELECT folio, total, creado, enviado, imagen FROM recibos WHERE ticket=?', id);
    const vivo = f && Date.now() - (f.enviado || f.creado) < DIA * DIAS_TICKET, base = { 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'private, no-store' };
    if (png) return vivo ? new Response(f.imagen, { headers: { ...base, 'Content-Type': 'image/png' } }) : new Response('No disponible', { status: 404, headers: base });
    const n = esc(this.conf('negocio') || ''), cuerpo = vivo ? `<img src="/t/${id}.png" alt="Recibo ${esc(f.folio)}"><p><a href="/t/${id}.png" download="recibo-${esc(f.folio)}.png">Guardar imagen</a></p><p class="n">Este enlace deja de funcionar a los ${DIAS_TICKET} días. Guarda la imagen si la necesitas.</p>` : '<p>Este recibo ya no está disponible. Pídelo de nuevo al negocio.</p>';
    return new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Recibo · ${n}</title>${vivo ? `<meta property="og:title" content="Recibo #${esc(f.folio)} · ${n}"><meta property="og:description" content="Total: ${esc(pesos(f.total))}"><meta property="og:image" content="${u.origin}/t/${id}.png">` : ''}<style>body{font-family:system-ui,sans-serif;margin:0;padding:20px;background:#eef6f7;color:#194753;text-align:center}img{max-width:min(100%,420px);background:#fff;border-radius:12px;box-shadow:0 4px 18px #0002}a{display:inline-block;padding:12px 20px;border-radius:10px;background:#007d90;color:#fff;text-decoration:none;font-weight:600}.n{font-size:.85rem;color:#526e6b}</style></head><body>${cuerpo}</body></html>`,
      { status: vivo ? 200 : 404, headers: { ...base, 'Content-Type': 'text/html;charset=utf-8', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" } });
  }
}
