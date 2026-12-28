// Gesto de regresar (deslizar desde la orilla) y botón "atrás" del teléfono: cada uno regresa UN paso dentro de la app.
// El navegador solo sabe retroceder en su historial, así que con cada toque se dejan unos pasos de reserva
// y al retroceder se gasta uno. Sin reserva, el teléfono cerraría la app.
const RESERVA = 8;

/** app: { ruta(), volverA() -> ruta anterior o null si ya es el inicio, ir(ruta), cerrarMenu() -> true si estaba abierto, avisarSalida() } */
export function iniciarAtras(app) {
  const url = () => '#' + (app.ruta() || '');
  let pos = history.state?.g ?? 0, saliendo = false;
  const marcar = () => history.replaceState({ g: pos }, '', url());
  history.replaceState({ g: pos }, '');

  // El teléfono solo respeta los pasos que nacen de un toque de verdad
  addEventListener('click', (e) => { if (e.isTrusted) while (pos < RESERVA) history.pushState({ g: ++pos }, ''); }, true);

  addEventListener('popstate', () => {
    const g = history.state?.g;
    if (g == null) { history.replaceState({ g: ++pos }, ''); return; } // se abrió otra sección, no es un regreso
    const regreso = g < pos; pos = g;
    if (saliendo) { saliendo = false; pos = 0; return marcar(); }
    if (regreso && !unPaso()) {
      app.avisarSalida(); marcar();
      const n = Math.min(pos, history.length - 1);
      if (n > 0) { saliendo = true; history.go(-n); }
      return;
    }
    marcar();
  });

  /** Cierra lo que esté encima o regresa a la pantalla anterior. false = ya no hay a dónde regresar. */
  function unPaso() {
    const visible = (s) => [...document.querySelectorAll(s)].filter((x) => x.offsetParent !== null).pop();
    const ventana = [...document.querySelectorAll('.modal-fondo')].pop();
    if (ventana) { ventana.querySelector('.modal-titulo [aria-label="Cerrar"]')?.click(); return true; }
    if (document.querySelector('.pin')) return false;
    if (app.cerrarMenu()) return true;
    const boton = visible('.venta.ver-ticket .tk-cab .volver') || visible('.mostrador-cab .volver');
    if (boton) { boton.click(); return true; }
    const a = app.volverA();
    if (a == null) return false;
    app.ir(a); return true;
  }
}
