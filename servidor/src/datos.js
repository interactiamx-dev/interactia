// Datos compartidos entre los aparatos (etapa 2, parte 1): catálogo, proveedores y configuración del negocio.
// Cada cosa lleva un número de cambio; un aparato pide "lo que cambió desde el número tal".
const TABLAS = ['productos', 'categorias', 'proveedores', 'ajustes'];
const AJUSTES = ['negocio', 'formas_pago', 'descuentos', 'roles', 'sucursales', 'personal'];
const SOLO_DUENO = ['negocio', 'roles'];
const MAX_DOC = 900_000, MAX_DOCS = 20_000, MAX_CAMBIOS = 500, PAGINA = 700_000;

const duenos = (doc) => JSON.stringify((doc?.valor || []).filter((e) => e.rol === 'dueno'));

export class Datos {
  constructor(sql, conf) {
    this.sql = sql; this.conf = conf;
    sql.exec(`CREATE TABLE IF NOT EXISTS docs (tabla TEXT, id TEXT, datos TEXT, v INTEGER, PRIMARY KEY (tabla, id));
      CREATE INDEX IF NOT EXISTS docs_v ON docs (v)`);
  }
  leer(t, id) { const f = this.sql.exec('SELECT datos FROM docs WHERE tabla=? AND id=?', t, id).toArray()[0]; return f?.datos ? JSON.parse(f.datos) : null; }

  /** Lo que este puesto puede recibir. undefined = no le toca; null = eliminado. */
  visible(rol, t, d) {
    if (rol !== 'vendedor') return d;
    if (t === 'proveedores') return undefined;
    if (t === 'productos' && d) { const { costo, ...sin } = d; return sin; }
    return d;
  }
  /** Motivo por el que no se acepta un cambio, o null si está bien. */
  rechazo(rol, t, id, d) {
    if (rol === 'vendedor') return 'Eso se cambia en el celular del dueño o del administrador';
    if (rol !== 'dueno' && t === 'ajustes') {
      if (!d || SOLO_DUENO.includes(id)) return 'Eso solo se cambia en el celular del dueño';
      // El administrador da de alta personal, pero no puede tocar al dueño ni nombrar otro
      if (id === 'personal' && duenos(d) !== duenos(this.leer(t, id))) return 'Los datos del dueño solo se cambian en su celular';
    }
    return null;
  }
  valido(c) {
    if (!c || !TABLAS.includes(c.t) || typeof c.id !== 'string' || !c.id || c.id.length > 80) return false;
    if (c.t === 'ajustes' && !AJUSTES.includes(c.id)) return false;
    if (c.t === 'ajustes' && c.id === 'personal' && c.d && !Array.isArray(c.d.valor)) return false;
    return c.d === null || (typeof c.d === 'object' && !Array.isArray(c.d) && c.d.id === c.id);
  }

  /** Recibe los cambios de un aparato y le devuelve los de los demás. */
  sincronizar(a, b, Falla) {
    const cambios = b.cambios ?? [], desde = b.desde ?? 0;
    if (!Array.isArray(cambios) || cambios.length > MAX_CAMBIOS || !Number.isSafeInteger(desde) || desde < 0 || !cambios.every((c) => this.valido(c))) throw new Falla(400, 'Datos no válidos');
    let listo = !!this.conf('compartido');
    if (!listo) { // el celular del dueño es el punto de partida; los demás esperan a que termine
      const semilla = this.conf('semilla');
      if (a.rol !== 'dueno' || (semilla && semilla !== a.id)) return { listo: false, v: 0, cambios: [], rechazados: [] };
      this.conf('semilla', a.id);
    }
    const antes = this.conf('v') || 0, rechazados = []; let v = antes;
    for (const c of cambios) {
      const datos = c.d && JSON.stringify(c.d), actual = this.leer(c.t, c.id);
      const motivo = this.rechazo(a.rol, c.t, c.id, c.d);
      // Demasiado grande: no se comparte, pero el aparato lo conserva
      if (!motivo && datos?.length > MAX_DOC) { rechazados.push({ t: c.t, id: c.id, conservar: true, motivo: 'Una imagen es demasiado grande para compartirla' }); continue; }
      if (motivo) { rechazados.push({ t: c.t, id: c.id, d: this.visible(a.rol, c.t, actual) ?? null, motivo }); continue; }
      if (datos === (actual && JSON.stringify(actual))) continue;
      if (!actual && this.sql.exec('SELECT COUNT(*) n FROM docs').one().n >= MAX_DOCS) throw new Falla(429, 'Hay demasiados datos guardados');
      this.sql.exec('INSERT OR REPLACE INTO docs VALUES (?,?,?,?)', c.t, c.id, datos, ++v);
    }
    if (v !== antes) this.conf('v', v);
    if (!listo && b.fin === true) { this.conf('compartido', true); listo = true; }

    const salida = []; let peso = 0, hasta = v, mas = false;
    for (const f of this.sql.exec('SELECT tabla, id, datos, v FROM docs WHERE v>? AND v<=? ORDER BY v', desde, antes)) {
      if (salida.length && peso + (f.datos?.length || 0) > PAGINA) { mas = true; break; }
      hasta = f.v;
      const d = this.visible(a.rol, f.tabla, f.datos ? JSON.parse(f.datos) : null);
      if (d === undefined) continue;
      salida.push({ t: f.tabla, id: f.id, d }); peso += f.datos?.length || 0;
    }
    return { listo, v: mas ? hasta : v, mas, cambios: salida, rechazados };
  }
}
