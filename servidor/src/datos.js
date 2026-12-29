// Datos compartidos entre los aparatos: catálogo, configuración, clientes, ventas, anticipos y cotizaciones.
// Cada cosa lleva un número de cambio; un aparato pide "lo que cambió desde el número tal".
const TABLAS = ['productos', 'categorias', 'proveedores', 'ajustes', 'clientes', 'ventas', 'cuentas', 'movimientos', 'turnos'], CON_SUCURSAL = ['clientes', 'ventas', 'cuentas', 'movimientos', 'turnos'];
const AJUSTES = ['negocio', 'formas_pago', 'descuentos', 'roles', 'sucursales', 'personal', 'arranque', 'comisiones', 'motivos_caja'];
const SOLO_DUENO = ['negocio', 'roles', 'arranque', 'comisiones', 'motivos_caja'];
const MAX_DOC = 900_000, MAX_DOCS = 300_000, MAX_CAMBIOS = 500, PAGINA = 700_000;

const anulada = (v) => ['reembolsada', 'cancelada'].includes(v.estado);
const suma = (l, k) => l.reduce((a, x) => a + (x[k] || 0), 0);
/** Pagos de `a` que no están en `b` (los viejos no traen pid: se comparan por contenido y cuántas veces salen). */
function pagosDeMas(a, b) {
  const llave = (p) => p.pid || JSON.stringify([p.metodo, p.monto, p.recibido, p.fecha || '', p.plazo?.meses || 0]), hay = new Map();
  for (const p of b) hay.set(llave(p), (hay.get(llave(p)) || 0) + 1);
  return a.filter((p) => { const n = hay.get(llave(p)) || 0; if (n) hay.set(llave(p), n - 1); return !n; });
}
/** Dos aparatos movieron la misma venta: ningún pago se pierde y una anulación no se deshace. */
export function fusionarVenta(actual, nueva) {
  const deActual = actual.pagos || [], deNueva = nueva.pagos || [], faltan = pagosDeMas(deActual, deNueva), extras = pagosDeMas(deNueva, deActual);
  if (anulada(actual)) return { ...actual, pagos: [...deActual, ...extras] };
  if (!faltan.length) return nueva;
  if (anulada(nueva)) return { ...nueva, pagos: [...deNueva, ...faltan] };
  if (!extras.length) return actual; // la que llega es más vieja
  const neto = (v) => (v.total || 0) - (v.recargo || 0), base = neto(actual) > neto(nueva) ? actual : nueva, otros = base === actual ? extras : faltan;
  const pagos = [...base.pagos, ...otros], recargo = (base.recargo || 0) + suma(otros, 'recargo'), total = neto(base) + recargo, saldo = total - suma(pagos, 'monto');
  return saldo > 0 ? { ...base, pagos, recargo, total, saldo, estado: 'pendiente' }
    : { ...base, pagos, recargo, total, saldo: 0, estado: 'completada', programado: null, programados: [], ...(saldo < 0 ? { sobrepago: -saldo } : {}) };
}
const sinCosto = (d) => (d.lineas ? { ...d, lineas: d.lineas.map(({ costo, ...l }) => l) } : d);

const duenos = (doc) => JSON.stringify((doc?.valor || []).filter((e) => e.rol === 'dueno'));

export class Datos {
  constructor(sql, conf) {
    this.sql = sql; this.conf = conf;
    sql.exec(`CREATE TABLE IF NOT EXISTS docs (tabla TEXT, id TEXT, datos TEXT, v INTEGER, PRIMARY KEY (tabla, id));
      CREATE INDEX IF NOT EXISTS docs_v ON docs (v)`);
    for (const c of ['aparato TEXT', 'suc TEXT', 'antes TEXT']) try { sql.exec('ALTER TABLE docs ADD COLUMN ' + c); } catch { /* ya está */ }
  }
  leer(t, id) { const f = this.sql.exec('SELECT datos FROM docs WHERE tabla=? AND id=?', t, id).toArray()[0]; return f?.datos ? JSON.parse(f.datos) : null; }

  /** Sucursal que le toca a un aparato de vendedor: su nombre, '*' (todas) o '' (sin elegir: solo ve lo suyo). */
  alcance(a) {
    if (a.rol !== 'vendedor') return '*';
    const lista = this.leer('ajustes', 'sucursales')?.valor || [];
    return lista.length < 2 || a.sucursal === 'todas' ? '*' : lista.find((s) => s.id === a.sucursal)?.nombre || '';
  }
  toca(a, alcance, f) {
    if (alcance === '*' || !CON_SUCURSAL.includes(f.tabla) || !f.datos) return true;
    if (alcance && f.suc === alcance) return true;
    if (f.tabla === 'movimientos' && !f.suc) return true; // existencia sin asignar: cuenta para todas las sucursales
    return f.aparato === a.id && (f.tabla !== 'clientes' || !f.suc || !alcance); // un cliente que pasó a otra sucursal deja de verse
  }
  guardar(t, id, d, v, aparato) {
    const f = this.sql.exec('SELECT aparato, suc, antes FROM docs WHERE tabla=? AND id=?', t, id).toArray()[0], suc = d ? d.sucursal || '' : f?.suc || '';
    this.sql.exec('INSERT OR REPLACE INTO docs (tabla,id,datos,v,aparato,suc,antes) VALUES (?,?,?,?,?,?,?)', t, id, d && JSON.stringify(d), v, f?.aparato || aparato, suc, f && f.suc !== suc ? f.suc : f?.antes || '');
  }
  /** Lo que este puesto puede recibir. undefined = no le toca; null = eliminado. */
  visible(rol, t, d) {
    if (rol !== 'vendedor') return d;
    // Lo que sacó o metió un jefe a la caja: el vendedor solo ve que fue el administrador (o el dueño) y cuánto
    if (t === 'turnos' && d?.tipo === 'mov' && d.jefe) { const { cliente, clienteId, empleado, ...m } = d; return { ...m, motivo: d.jefe }; }
    if (CON_SUCURSAL.includes(t) && d) return sinCosto(d);
    if (t === 'proveedores' || (t === 'ajustes' && d?.id === 'comisiones')) return undefined;
    if (t === 'productos' && d) { const { costo, existencia, stock, ...sin } = d; return sin; }
    return d;
  }
  /** El celular del vendedor no conoce los costos: se ponen aquí para que tu utilidad salga bien. */
  conCostos(d, actual) {
    if (!d.lineas) return d;
    return { ...d, lineas: d.lineas.map((l) => ({ ...l, costo: actual?.lineas?.find((x) => x.productoId === l.productoId && x.costo)?.costo ?? (l.productoId ? this.leer('productos', l.productoId)?.costo || 0 : 0) })) };
  }
  /** Motivo por el que no se acepta un cambio, o null si está bien. */
  rechazo(rol, t, id, d) {
    if (t === 'ventas' && !d) return rol === 'dueno' ? null : 'Las ventas no se borran: cancélalas';
    if (t === 'movimientos' && rol !== 'dueno' && (!d || d.tipo === 'base')) return ' ';
    if (t === 'movimientos' && rol === 'vendedor' && ['reembolso', 'cancelacion'].includes(d.tipo)) return ' ';
    if (t === 'turnos' && !d && rol !== 'dueno') return 'Los turnos no se borran';
    if (t === 'clientes' && !d && rol === 'vendedor') return 'Solo el dueño o el administrador puede eliminar clientes';
    if (CON_SUCURSAL.includes(t)) return null;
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
    if (c.t === 'movimientos' && c.d && !(Number.isFinite(c.d.cantidad) && typeof c.d.productoId === 'string')) return false;
    if (c.t === 'turnos' && c.d && !(typeof c.d.fecha === 'string' && Number.isSafeInteger(c.d.tipo === 'mov' ? c.d.monto : c.d.fondo))) return false;
    if (c.t === 'cuentas' && c.d && c.d.tipo !== 'cotizacion') return false;
    if (c.t === 'ventas' && c.d && !(Array.isArray(c.d.lineas) && Array.isArray(c.d.pagos) && Number.isSafeInteger(c.d.total))) return false;
    return c.d === null || (typeof c.d === 'object' && !Array.isArray(c.d) && c.d.id === c.id);
  }

  /** Recibe los cambios de un aparato y le devuelve los de los demás. */
  sincronizar(a, b, Falla) {
    const cambios = b.cambios ?? [], desde = b.desde ?? 0;
    if (!Array.isArray(cambios) || cambios.length > MAX_CAMBIOS || !Number.isSafeInteger(desde) || desde < 0 || !cambios.every((c) => this.valido(c))) throw new Falla(400, 'Datos no válidos');
    let listo = !!this.conf('compartido');
    if (!listo) { // el celular del dueño es el punto de partida; los demás esperan a que termine
      const semilla = this.conf('semilla');
      if (a.rol !== 'dueno' || (semilla && semilla !== a.id)) return { listo: false, v: 0, cambios: [], rechazados: [], letra: a.letra };
      this.conf('semilla', a.id);
    }
    const antes = this.conf('v') || 0, rechazados = []; let v = antes; const corregidos = [], avisos = [], sucursales = (this.leer('ajustes', 'sucursales')?.valor || []).map((s) => s.nombre), alcance = this.alcance(a), arranque = this.leer('ajustes', 'arranque')?.valor || '';
    for (const c of cambios) {
      const fila = this.sql.exec('SELECT tabla, datos, aparato, suc FROM docs WHERE tabla=? AND id=?', c.t, c.id).toArray()[0], actual = fila?.datos ? JSON.parse(fila.datos) : null;
      // Un recibo que ya no le toca se acepta igual: si trae su clave (imposible de adivinar) es que lo tuvo, y rechazarlo perdería un cobro
      // Pruebas de antes de "empezar en tiempo real" que venían atrasadas en otro aparato
      if (!actual && c.d && a.rol !== 'dueno' && CON_SUCURSAL.includes(c.t) && ((c.d.fecha || c.d.creado || '9') < arranque || (fila && ['ventas', 'movimientos', 'turnos'].includes(c.t)))) { rechazados.push({ t: c.t, id: c.id, d: null, motivo: '' }); continue; }
      let d = c.d;
      if (d && actual && c.t === 'movimientos') { corregidos.push({ t: c.t, id: c.id, d: actual }); continue; } // un movimiento ya anotado no se cambia ni se cuenta dos veces
      if (d && actual && c.t === 'turnos' && (actual.cerrado || actual.tipo === 'mov')) { corregidos.push({ t: c.t, id: c.id, d: this.visible(a.rol, c.t, actual) }); continue; } // un corte hecho ya no se cambia
      if (d && CON_SUCURSAL.includes(c.t) && a.rol === 'vendedor') d = this.conCostos(d, actual);
      if (d && c.t === 'clientes') {
        // El vendedor no cambia de sucursal a un cliente; el que da de alta es de la suya
        const suya = a.rol === 'vendedor' ? actual?.sucursal || d.sucursal || (alcance === '*' ? '' : alcance) : d.sucursal ?? actual?.sucursal;
        if (suya && suya !== d.sucursal) { d = { ...d, sucursal: suya }; corregidos.push({ t: c.t, id: c.id, d }); }
      }
      // Reembolsar o cancelar es del dueño y del administrador: si lo manda un vendedor, el recibo sigue vigente
      const indebida = d && c.t === 'ventas' && a.rol === 'vendedor' && anulada(d) && !(actual && anulada(actual));
      if (indebida) { const { fechaAnulacion, ...r } = d; d = { ...r, estado: d.saldo > 0 ? 'pendiente' : 'completada' }; if (!actual) corregidos.push({ t: c.t, id: c.id, d: this.visible(a.rol, c.t, d) }); }
      if (d && c.t === 'ventas' && actual) { const f = fusionarVenta(actual, d); if (f !== d || indebida) { d = f; corregidos.push({ t: c.t, id: c.id, d: this.visible(a.rol, c.t, f) }); } }
      const datos = d && JSON.stringify(d), motivo = this.rechazo(a.rol, c.t, c.id, c.d);
      // Demasiado grande: no se comparte, pero el aparato lo conserva
      if (!motivo && datos?.length > MAX_DOC) { rechazados.push({ t: c.t, id: c.id, conservar: true, motivo: 'Una imagen es demasiado grande para compartirla' }); continue; }
      if (motivo) { rechazados.push({ t: c.t, id: c.id, d: this.visible(a.rol, c.t, actual) ?? null, motivo: motivo.trim() }); continue; }
      if (datos === (actual && JSON.stringify(actual))) continue;
      if (!fila) { const n = (this.conf('docs') ?? this.sql.exec('SELECT COUNT(*) n FROM docs').one().n) + 1; if (n > MAX_DOCS) throw new Falla(429, 'Hay demasiados datos guardados'); this.conf('docs', n); }
      this.guardar(c.t, c.id, d, ++v, a.id);
      if (c.t !== 'ventas' || !d) continue;
      // Cliente sin sucursal: se queda con la de su compra
      const cli = d.clienteId && sucursales.includes(d.sucursal) ? this.leer('clientes', d.clienteId) : null;
      if (cli && !cli.sucursal) { const con = { ...cli, sucursal: d.sucursal }; this.guardar('clientes', cli.id, con, ++v, a.id); corregidos.push({ t: 'clientes', id: cli.id, d: con }); }
      // Para la notificación del dueño y el administrador (lo atrasado de días no se avisa)
      const de = !actual && !fila ? (d.estado === 'pendiente' ? 'anticipo' : d.estado === 'completada' ? 'venta' : null) : actual?.estado === 'pendiente' && d.estado === 'completada' ? 'saldo' : null;
      const cuando = de === 'saldo' ? d.pagos.map((p) => p.fecha || '').sort().at(-1) : d.fecha;
      if (listo && de && Date.now() - Date.parse(cuando) < 24 * 3600e3) avisos.push({ tipo: 'venta', de, id: c.id, folio: String(d.folio ?? '').slice(0, 20), total: d.total, saldo: d.saldo || 0, monto: suma(de === 'saldo' ? pagosDeMas(d.pagos, actual.pagos || []) : d.pagos, 'monto'), sucursal: String(d.sucursal || '').slice(0, 60), empleado: String((de !== 'saldo' && d.empleado) || a.nombre).slice(0, 60) });
    }
    if (v !== antes) this.conf('v', v);
    if (!listo && b.fin === true) { this.conf('compartido', true); listo = true; }

    const salida = []; let peso = 0, hasta = v, mas = false;
    for (const f of this.sql.exec('SELECT tabla, id, datos, v, aparato, suc, antes FROM docs WHERE v>? AND v<=? ORDER BY v', desde, antes)) {
      if (salida.length && peso + (f.datos?.length || 0) > PAGINA) { mas = true; break; }
      hasta = f.v;
      if (!this.toca(a, alcance, f)) { if (alcance && f.antes === alcance) salida.push({ t: f.tabla, id: f.id, d: null }); continue; }
      const d = this.visible(a.rol, f.tabla, f.datos ? JSON.parse(f.datos) : null);
      if (d === undefined) continue;
      salida.push({ t: f.tabla, id: f.id, d }); peso += f.datos?.length || 0;
    }
    return { listo, v: mas ? hasta : v, mas, cambios: [...salida, ...corregidos], rechazados, alcance: this.alcance(a), letra: a.letra, avisos };
  }
}
