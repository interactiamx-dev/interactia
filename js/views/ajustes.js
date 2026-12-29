import * as db from '../db.js';
import { estadoSinc, sincronizar } from '../sinc.js';
import { exportarRespaldo, restaurarRespaldo, validarRespaldo, exportarCSV, contarPruebas, limpiarPruebas, cargarEjemplos, cargarCatalogoInicial, diasDesdeRespaldo, VERSION_APP } from '../respaldo.js';
import { h, abrirModal, confirmar, formulario, toast, fmtFecha, norm, pedirValor, navConfig, money, varios } from '../util.js';
import { cargarPersonal, guardarPersonal, crearEmpleado, etiquetaSucursal, nuevoCodigoRecuperacion, guardarPregunta, leerPregunta, hashPin, nuevaSal } from '../acceso.js';
import { modoTema } from '../config.js';
import { reducirLogo } from '../perfil.js';
import * as srv from '../servidor.js';
import { estadoAvisos, activarAvisos, desactivarAvisos, avisoDePrueba } from '../recordatorios.js';
import { clienteIdFijo, leerClienteId, estadoDrive, respaldarAhora, desconectar } from '../drive.js';
import { icono, aCentavos, dePesos, uid as nuevoId, hacerReordenable } from '../util.js';
import { esTransferencia, camposTransferencia } from '../transferencia.js';
import { admiteMeses, comisionForma, tasaForma } from '../calc.js';
import { conRegla, reglaActual } from '../comisiones.js';
import { esMotivoNuevo, motivosCaja, reglaMotivo } from '../turnos.js';

export default {
  id: 'ajustes',
  async render(root, ctx) {
    const { cfg } = ctx;
    const ultimo = await db.ajuste('ultimo_respaldo', null);
    const f = formulario([
      { id: 'nombre', etiqueta: 'Nombre del negocio', tipo: 'texto', requerido: true },
      { id: 'telefono', etiqueta: 'Teléfono del negocio (lo usan las sucursales que no tengan uno propio)', tipo: 'texto' },
      { id: 'rfc', etiqueta: 'RFC (opcional)', tipo: 'texto' },
      { id: 'pie_ticket', etiqueta: 'Mensaje al final del ticket', tipo: 'texto' },
    ], cfg.app.negocio);
    const archivo = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: restaurar });

    async function restaurar() {
      const fArch = archivo.files[0]; archivo.value = '';
      if (!fArch) return;
      try {
        const r = validarRespaldo(JSON.parse(await fArch.text()));
        const ok = await confirmar(`Este respaldo es del ${fmtFecha(r.fecha)} y tiene ${r.datos.ventas.length} ventas y ${r.datos.productos.length} productos.\n\nAl restaurar se BORRAN los datos que hay ahora en este equipo y se reemplazan por los del respaldo. ¿Continuar?`, { si: 'Sí, restaurar', no: 'No', peligro: true });
        if (!ok) return;
        await restaurarRespaldo(r);
        toast('Respaldo restaurado', 'ok'); setTimeout(() => location.reload(), 800);
      } catch (e) { toast(e.message || 'No se pudo leer el archivo', 'error'); }
    }

    const seccion = (titulo, ayuda, ...cont) => h('section', { class: 'caja' }, h('h3', {}, titulo), ayuda ? h('p', { class: 'sub' }, ayuda) : null, ...cont);
    const dias = await diasDesdeRespaldo();
    let personal = await cargarPersonal();
    const listaRoles = () => Object.entries(cfg.ui.roles || {}).filter(([k]) => !k.startsWith('_'));
    const guardarRoles = () => db.guardarAjuste('roles', Object.fromEntries(listaRoles().filter(([k]) => k !== 'dueno')));
    const largo = cfg.flujos.acceso?.largo_pin || 4;
    const cajaPersonal = h('div', {});

    function pintarPersonal() {
      cajaPersonal.replaceChildren(
        personal.length ? h('div', { class: 'lista' }, personal.map((e) => h('div', { class: 'fila-lista estatica' },
          h('div', { class: 'crece' }, h('strong', {}, e.nombre), h('div', { class: 'sub' }, [cfg.ui.roles?.[e.rol]?.nombre || e.rol, etiquetaSucursal(cfg, e), e.celular && '📱 ' + e.celular].filter(Boolean).join(' · ')), pone && reglaActual(comisiones[e.id]) ? h('div', { class: 'sub' }, textoRegla(reglaActual(comisiones[e.id]))) : null),
          h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': `Editar a ${e.nombre}`, onclick: () => editarPersona(e) }, icono('editar')),
          h('button', { class: 'btn chico', type: 'button', onclick: () => cambiarPin(e) }, 'Cambiar PIN'),
          h('button', { class: 'btn chico peligro', type: 'button', onclick: () => quitar(e) }, 'Quitar'))))
          : h('p', { class: 'vacio' }, 'Sin personal: cualquiera que abra la app puede vender y ver todo.'),
        h('button', { class: 'btn primario', type: 'button', onclick: agregar }, personal.length ? '+ Agregar persona' : '+ Crear mi PIN de dueño'),
        personal.length ? h('div', { class: 'fila-lista estatica', style: { marginTop: '.8rem' } },
          h('div', { class: 'crece' }, h('strong', {}, '🔑 Pregunta secreta'), h('div', { class: 'sub' }, tienePregunta ? 'Lista: te sirve si olvidas el PIN y el código.' : 'Aún no la configuras. Es otra forma de recuperar tu PIN.')),
          h('button', { class: 'btn chico', type: 'button', onclick: preguntaSecreta }, tienePregunta ? 'Cambiar' : 'Configurar')) : null);
    }
    // Comisiones: solo el dueño las ve aquí y las cambia. Van aparte del personal para que no lleguen al celular del vendedor.
    let comisiones = await db.ajuste('comisiones', {});
    const pone = !ctx.usuario || ctx.usuario.rol === 'dueno';
    const textoRegla = (r) => (!r ? '' : '💰 ' + (r.tipo === 'porcentaje' ? r.valor + ' %' : r.tramos.map((t) => `desde ${money(t.desde)}: ${money(t.paga)}`).join(', ')) + (r.por === 'dia' ? ' (por día)' : ' (por venta)'));
    function campoComision(regla) {
      const tipo = h('select', { 'aria-label': 'Comisión', onchange: () => pintar() }, [['', 'Sin comisión'], ['porcentaje', 'Porcentaje (%)'], ['montos', 'Cantidad en pesos según la venta']].map(([k, t]) => h('option', { value: k, selected: k === (regla?.tipo || '') }, t)));
      const pct = h('input', { type: 'number', inputmode: 'decimal', step: 'any', min: '0', max: '100', 'aria-label': 'Porcentaje de comisión', value: regla?.valor ?? '' });
      const por = h('select', { 'aria-label': 'Cómo se calcula' }, [['venta', 'Por cada venta'], ['dia', 'Por todo lo vendido en el día']].map(([k, t]) => h('option', { value: k, selected: k === (regla?.por || 'venta') }, t)));
      const dinero = (v, et) => formulario([{ id: 'v', etiqueta: et, tipo: 'dinero' }], { v });
      let tramos = (regla?.tramos || [{ desde: 0, paga: 0 }]).map((t) => ({ desde: dinero(t.desde, 'Vende desde'), paga: dinero(t.paga, 'Se le paga') }));
      const cuerpo = h('div', { class: 'formulario' });
      const pintar = () => cuerpo.replaceChildren(...(!tipo.value ? [] : [
        ...(tipo.value === 'porcentaje' ? [h('label', { class: 'campo' }, h('span', {}, 'Porcentaje de lo que vende'), pct)] : [
          ...tramos.map((t, i) => h('div', { class: 'com-tramo' }, t.desde.el, t.paga.el, h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': `Quitar nivel ${i + 1}`, onclick: () => { tramos = tramos.filter((x) => x !== t); pintar(); } }, icono('borrar')))),
          h('button', { class: 'btn chico', type: 'button', onclick: () => { tramos.push({ desde: dinero(0, 'Vende desde'), paga: dinero(0, 'Se le paga') }); pintar(); } }, '+ Agregar nivel'),
          h('p', { class: 'sub' }, 'Se paga solo el nivel más alto que alcance.')]),
        h('label', { class: 'campo' }, h('span', {}, 'Se calcula'), por), h('p', { class: 'sub' }, 'Cuenta cuando el recibo queda pagado completo. Si cambias la comisión, aplica desde hoy.')]));
      pintar();
      return { el: h('div', {}, h('label', { class: 'campo' }, h('span', {}, 'Comisión por ventas'), tipo), cuerpo), leer() {
        if (!tipo.value) return null;
        if (tipo.value === 'porcentaje') { const valor = Number(pct.value); if (!(valor > 0 && valor <= 100)) throw new Error('El porcentaje debe ser mayor a 0 y hasta 100'); return { tipo: 'porcentaje', valor, por: por.value }; }
        const l = tramos.map((t) => ({ desde: t.desde.leer().v, paga: t.paga.leer().v })).sort((a, b) => a.desde - b.desde);
        if (!l.length || l.some((t) => t.paga <= 0)) throw new Error('Escribe cuánto se le paga en cada nivel');
        if (new Set(l.map((t) => t.desde)).size < l.length) throw new Error('Hay dos niveles que empiezan en la misma cantidad');
        return { tipo: 'montos', tramos: l, por: por.value };
      } };
    }
    async function guardarComision(id, regla) {
      const actual = await db.ajuste('comisiones', {}), h2 = conRegla(actual[id], regla);
      comisiones = actual; if (h2 === actual[id] || (!regla && !actual[id])) return;
      comisiones = { ...actual, [id]: h2 }; await db.guardarAjuste('comisiones', comisiones);
    }
    let tienePregunta = !!(await leerPregunta());
    function preguntaSecreta() {
      const preg = h('input', { type: 'text', placeholder: 'Ej. ¿Cómo se llamaba mi primera escuela?', autocomplete: 'off' });
      const r1 = h('input', { type: 'text', placeholder: 'Tu respuesta', autocomplete: 'off' });
      const r2 = h('input', { type: 'text', placeholder: 'Repite la respuesta', autocomplete: 'off' });
      abrirModal({ titulo: 'Pregunta secreta',
        cuerpo: h('div', { class: 'formulario' },
          h('p', { class: 'sub' }, 'Si olvidas tu PIN, podrás cambiarlo contestando esta pregunta. Elige algo que solo tú sepas y que no cambie. No importan mayúsculas ni acentos.'),
          h('label', { class: 'campo' }, h('span', {}, 'Pregunta'), preg),
          h('label', { class: 'campo' }, h('span', {}, 'Respuesta'), r1),
          h('label', { class: 'campo' }, h('span', {}, 'Repite la respuesta'), r2)),
        acciones: [{ texto: 'Ahora no' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          if (preg.value.trim().length < 6) { toast('Escribe la pregunta completa', 'error'); return false; }
          if (r1.value.trim().length < 3) { toast('La respuesta es muy corta', 'error'); return false; }
          if (r1.value.trim().toLowerCase() !== r2.value.trim().toLowerCase()) { toast('Las respuestas no son iguales', 'error'); return false; }
          await guardarPregunta(preg.value, r1.value); tienePregunta = true; pintarPersonal(); toast('Pregunta secreta guardada', 'ok');
        } }] });
    }
    async function agregar() {
      const primera = !personal.length;
      const nombre = h('input', { type: 'text', placeholder: 'Nombre' });
      const rol = h('select', {});
      const llenarRoles = (sel) => { rol.replaceChildren(...listaRoles().map(([k, r]) => h('option', { value: k, selected: k === sel }, r.nombre))); };
      llenarRoles(primera ? 'dueno' : null);
      if (primera) rol.disabled = true;
      const lapizRol = primera ? null : h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Editar los puestos', title: 'Editar los puestos', onclick: () => puestos(llenarRoles, rol) }, icono('editar'));
      const pin = h('input', { type: 'password', inputmode: 'numeric', maxlength: largo, placeholder: `${largo} números`, autocomplete: 'off', class: 'grande' });
      const cel = campoCelular('');
      const suc = selectSucursal(primera ? 'todas' : null), com = primera || !pone ? null : campoComision(null);
      abrirModal({
        titulo: primera ? 'Tu PIN de dueño' : 'Agregar persona',
        cuerpo: h('div', { class: 'formulario' },
          h('label', { class: 'campo' }, h('span', {}, 'Nombre'), nombre),
          h('div', { class: 'campo' }, h('span', {}, 'Puesto'), h('div', { class: 'fila-puesto' }, rol, lapizRol)),
          suc ? h('label', { class: 'campo' }, h('span', {}, 'Sucursal donde trabaja'), suc) : null,
          h('label', { class: 'campo' }, h('span', {}, 'Celular (10 dígitos, para avisos de WhatsApp)'), cel),
          h('label', { class: 'campo' }, h('span', {}, `PIN (${largo} números)`), pin), com?.el),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          let regla; try { regla = com?.leer() || null; } catch (e) { toast(e.message, 'error'); return false; }
          if (!nombre.value.trim()) { toast('Escribe el nombre', 'error'); return false; }
          if (!new RegExp(`^\\d{${largo}}$`).test(pin.value)) { toast(`El PIN debe tener ${largo} números`, 'error'); return false; }
          if (cel.value && cel.value.length !== 10) { toast('El celular debe tener 10 dígitos', 'error'); return false; }
          try { personal = [...personal, { ...(await crearEmpleado(personal, { nombre: nombre.value, rol: rol.value, pin: pin.value })), sucursal: suc ? suc.value : 'todas', celular: cel.value }]; }
          catch (e) { toast(e.message, 'error'); return false; }
          if (regla) await guardarComision(personal.at(-1).id, regla);
          await guardarPersonal(personal); pintarPersonal();
          if (primera) {
            const codigo = await nuevoCodigoRecuperacion();
            setTimeout(() => abrirModal({ titulo: 'Anota tu código de recuperación',
              cuerpo: h('div', {}, h('p', {}, 'Si olvidas tu PIN, este código es la única forma de recuperarlo. Se muestra una sola vez.'), h('p', { class: 'cobro-total' }, h('strong', {}, codigo))),
              acciones: [{ texto: 'Ya lo anoté', clase: 'primario', onClick: () => setTimeout(preguntaSecreta, 50) }] }));
          }
          toast('Guardado. Desde ahora la app pedirá PIN.', 'ok');
        } }],
      });
    }
    const campoCelular = (v) => h('input', { type: 'tel', inputmode: 'numeric', maxlength: 10, placeholder: '10 dígitos', value: v, oninput: (ev) => { ev.target.value = ev.target.value.replace(/\D/g, '').slice(0, 10); } });
    // Lista de sucursales para elegir dónde trabaja una persona (no aparece si no hay sucursales)
    function selectSucursal(valor) {
      const lista = cfg.app.sucursales || [];
      if (!lista.length) return null;
      const opts = [...lista.map((s) => [s.id, s.nombre]), ...(lista.length > 1 ? [['todas', 'Ambas sucursales']] : [])];
      const sel = valor && opts.some(([k]) => k === valor) ? valor : opts[0][0];
      return h('select', {}, opts.map(([k, t]) => h('option', { value: k, selected: k === sel }, t)));
    }
    function editarPersona(e) {
      const nombre = h('input', { type: 'text', value: e.nombre });
      const rol = h('select', {}, listaRoles().map(([k, r]) => h('option', { value: k, selected: k === e.rol }, r.nombre)));
      if (e.rol === 'dueno') rol.disabled = true;
      const suc = selectSucursal(e.sucursal || 'todas');
      const cel = campoCelular(e.celular || ''), com = e.rol === 'dueno' || !pone ? null : campoComision(reglaActual(comisiones[e.id]));
      abrirModal({ titulo: `Editar a ${e.nombre}`,
        cuerpo: h('div', { class: 'formulario' },
          h('label', { class: 'campo' }, h('span', {}, 'Nombre'), nombre),
          h('label', { class: 'campo' }, h('span', {}, 'Puesto'), rol),
          suc ? h('label', { class: 'campo' }, h('span', {}, 'Sucursal donde trabaja'), suc) : null,
          h('label', { class: 'campo' }, h('span', {}, 'Celular (10 dígitos, para avisos de WhatsApp)'), cel), com?.el),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          if (!nombre.value.trim()) { toast('Escribe el nombre', 'error'); return false; }
          if (cel.value && cel.value.length !== 10) { toast('El celular debe tener 10 dígitos', 'error'); return false; }
          if (com) try { await guardarComision(e.id, com.leer()); } catch (x) { toast(x.message, 'error'); return false; }
          e.celular = cel.value;
          e.nombre = nombre.value.trim(); if (e.rol !== 'dueno') e.rol = rol.value; if (suc) e.sucursal = suc.value;
          await guardarPersonal(personal); pintarPersonal(); toast('Guardado', 'ok');
        } }] });
    }

    // Administrar los puestos (Vendedor, Optometrista, Administrador…) y qué secciones ve cada uno
    function puestos(alCambiar, selectPuesto) {
      const secciones = cfg.ui.menu.filter((m) => m.activo !== false && !['caja', 'ingresos'].includes(m.id)).map((m) => [m.id, m.texto]);
      const caja = h('div', { class: 'lista' });
      const m = abrirModal({ titulo: 'Puestos', cuerpo: caja, acciones: [{ texto: 'Listo', clase: 'primario' }] });
      const pintarPuestos = () => caja.replaceChildren(
        ...listaRoles().map(([k, r]) => h('div', { class: 'fila-lista estatica' },
          h('div', { class: 'crece' }, h('strong', {}, r.nombre), h('div', { class: 'sub' }, r.menu === 'todos' ? 'Ve todo' : secciones.filter(([id]) => r.menu.includes(id)).map(([, t]) => t).join(', ') || 'Sin secciones')),
          k === 'dueno' ? null : h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': `Editar ${r.nombre}`, onclick: () => formPuesto(k) }, icono('editar')),
          k === 'dueno' ? null : h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': `Quitar ${r.nombre}`, onclick: () => quitarPuesto(k) }, icono('borrar')))),
        h('button', { class: 'btn', type: 'button', onclick: () => formPuesto(null) }, '+ Nuevo puesto'));
      async function quitarPuesto(k) {
        if (personal.some((e) => e.rol === k)) return toast('Hay personas con ese puesto. Cámbiales el puesto primero.', 'error');
        if (!(await confirmar(`¿Quitar el puesto “${cfg.ui.roles[k].nombre}”?`, { si: 'Quitar', peligro: true }))) return;
        delete cfg.ui.roles[k]; await guardarRoles(); pintarPuestos(); alCambiar(selectPuesto.value === k ? null : selectPuesto.value);
      }
      function formPuesto(k) {
        const r = k ? cfg.ui.roles[k] : { nombre: '', menu: ['venta'] };
        const nombre = h('input', { type: 'text', value: r.nombre, placeholder: 'Ej. Optometrista' });
        const marcas = secciones.map(([id, t]) => [id, h('input', { type: 'checkbox', checked: r.menu === 'todos' || r.menu.includes(id) })]);
        abrirModal({ titulo: k ? 'Editar puesto' : 'Nuevo puesto',
          cuerpo: h('div', { class: 'formulario' },
            h('label', { class: 'campo' }, h('span', {}, 'Nombre del puesto'), nombre),
            h('p', { class: 'sub' }, 'Qué puede ver esta persona:'),
            ...marcas.map(([id, c]) => h('label', { class: 'campo campo-check' }, c, h('span', {}, secciones.find(([x]) => x === id)[1])))),
          acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
            const n = nombre.value.trim();
            if (!n) { toast('Escribe el nombre del puesto', 'error'); return false; }
            if (listaRoles().some(([x, y]) => x !== k && y.nombre.toLowerCase() === n.toLowerCase())) { toast('Ya existe un puesto con ese nombre', 'error'); return false; }
            const menu = marcas.filter(([, c]) => c.checked).map(([id]) => id);
            if (!menu.length) { toast('Marca al menos una sección', 'error'); return false; }
            const id = k || (norm(n).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'puesto') + '_' + nuevoId().slice(-4);
            cfg.ui.roles[id] = { nombre: n, menu };
            await guardarRoles(); pintarPuestos(); alCambiar(k ? selectPuesto.value : id); pintarPersonal(); toast('Puesto guardado', 'ok');
          } }] });
      }
      pintarPuestos();
    }
    function cambiarPin(e) {
      const pin = h('input', { type: 'password', inputmode: 'numeric', maxlength: largo, placeholder: `${largo} números`, autocomplete: 'off', class: 'grande' });
      abrirModal({ titulo: `Nuevo PIN de ${e.nombre}`, cuerpo: h('label', { class: 'campo' }, h('span', {}, 'Nuevo PIN'), pin),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          if (!new RegExp(`^\\d{${largo}}$`).test(pin.value)) { toast(`El PIN debe tener ${largo} números`, 'error'); return false; }
          const ocupado = (await Promise.all(personal.filter((x) => x.id !== e.id).map(async (x) => (await hashPin(pin.value, x.sal)) === x.pin))).some(Boolean);
          if (ocupado) { toast('Ese PIN ya lo usa otra persona', 'error'); return false; }
          e.sal = nuevaSal(); e.pin = await hashPin(pin.value, e.sal);
          await guardarPersonal(personal); toast('PIN cambiado', 'ok');
        } }] });
    }
    async function quitar(e) {
      if (e.rol === 'dueno' && personal.filter((x) => x.rol === 'dueno').length === 1) return toast('Debe quedar al menos un dueño', 'error');
      if (!(await confirmar(`¿Quitar a ${e.nombre}? Sus ventas anteriores se conservan.`, { si: 'Quitar', peligro: true }))) return;
      personal = personal.filter((x) => x.id !== e.id); await guardarPersonal(personal);
      if (!personal.length) toast('Sin personal: la app ya no pedirá PIN', 'aviso');
      pintarPersonal();
    }
    pintarPersonal();


    // Copia automática en Google Drive
    const idGoogle = await leerClienteId(cfg), idFijo = await clienteIdFijo(cfg);
    const drive = await estadoDrive();
    const campoId = h('input', { type: 'text', value: idGoogle, placeholder: 'xxxx.apps.googleusercontent.com', autocomplete: 'off' });
    const secDrive = seccion('☁️ Copia en Google Drive', 'Una vez al día la app te muestra el botón “Guardar copia”: un toque y tus datos quedan en TU Drive (carpeta “Interactia respaldos”). Conserva las últimas 30. Necesita internet.',
        h('p', {}, drive.conectado ? `✅ Conectado. Última copia en Drive: ${drive.ultima ? fmtFecha(drive.ultima) : 'todavía ninguna'}` : '⚪ Sin conectar'),
        idFijo ? (drive.conectado ? null : h('p', { class: 'sub' }, 'Elige la cuenta de Google del negocio. Si Google dice que la app no está verificada, toca Continuar: es tu propia app.')) : h('label', { class: 'campo' }, h('span', {}, 'ID de cliente de Google (se pide una sola vez)'), campoId),
        h('div', { class: 'botones-grid' },
          h('button', { class: 'btn primario', type: 'button', onclick: async () => {
            if (!idFijo) await db.guardarAjuste('drive_client_id', campoId.value.trim());
            try { await respaldarAhora(cfg); toast('Conectado: la primera copia ya está en tu Drive', 'ok'); ctx.recargar(); } catch (e) { toast(e.message || 'No se pudo conectar', 'error'); }
          } }, drive.conectado ? 'Respaldar ahora' : 'Conectar con Google Drive'),
          drive.conectado ? h('button', { class: 'btn', type: 'button', onclick: async () => { await desconectar(); toast('Desconectado de Drive', 'ok'); ctx.recargar(); } }, 'Desconectar') : null),
        idFijo ? null : h('details', {}, h('summary', {}, '¿De dónde saco el ID de cliente?'),
          h('ol', {},
            h('li', {}, 'Entra a console.cloud.google.com con tu cuenta de Google y crea un proyecto (ej. “Interactia”).'),
            h('li', {}, 'Menú → APIs y servicios → Biblioteca → busca “Google Drive API” → Habilitar.'),
            h('li', {}, 'APIs y servicios → Pantalla de consentimiento → tipo Externo, nombre “Interactia”, tu correo. Al final toca “Publicar la app”.'),
            h('li', {}, `Credenciales → Crear credenciales → ID de cliente de OAuth → Aplicación web. En “Orígenes autorizados de JavaScript” escribe ${location.origin}`),
            h('li', {}, 'Copia el ID que termina en .apps.googleusercontent.com, pégalo arriba y toca Conectar.'))));
    const secRespaldo = seccion('💾 Respaldo de tu información', 'Tus datos viven en este equipo. El respaldo es un archivo que guardas aparte (por ejemplo en tu Google Drive, carpeta 03_Respaldos_de_datos). Hazlo al cerrar el día.',
        h('p', {}, ultimo ? `Último respaldo: ${fmtFecha(ultimo)} (hace ${dias} día${dias === 1 ? '' : 's'})` : 'Todavía no has hecho ningún respaldo.'),
        h('div', { class: 'botones-grid' },
          h('button', { class: 'btn primario', type: 'button', onclick: async () => { const n = await exportarRespaldo(); toast('Respaldo descargado: ' + n, 'ok'); setTimeout(() => location.reload(), 1200); } }, '⬇️ Exportar respaldo'),
          h('button', { class: 'btn', type: 'button', onclick: () => archivo.click() }, '⬆️ Restaurar respaldo'), archivo));
    const secCSV = seccion('📄 Exportar a Excel (CSV)', 'Archivos que se abren en Excel o Google Sheets.',
        h('div', { class: 'botones-grid' }, ['ventas', 'productos', 'clientes'].map((k) => h('button', { class: 'btn', type: 'button', onclick: () => exportarCSV(k) }, k[0].toUpperCase() + k.slice(1)))));
    const secNegocio = seccion('🏪 Datos del negocio', 'Aparecen en el ticket.', f.el,
        h('button', { class: 'btn primario', type: 'button', onclick: async () => {
          const err = f.validar(); if (err) return toast(err, 'error');
          await db.guardarAjuste('negocio', { ...(await db.ajuste('negocio', {})), ...f.leer() }); toast('Datos guardados', 'ok'); setTimeout(() => location.reload(), 600);
        } }, 'Guardar datos'));
    const secPersonal = seccion('🔐 Personal y PIN', 'Cada persona entra con su PIN y ve solo lo que su puesto permite. El PIN es un candado de este equipo, no una cuenta en internet.', cajaPersonal,
        personal.length ? h('button', { class: 'btn', type: 'button', onclick: () => ctx.bloquear?.() }, '🔒 Bloquear ahora') : null);
    const vistaLogo = h('img', { class: 'bienv-logo', alt: 'Logotipo', src: cfg.app.negocio.logo || '', hidden: !cfg.app.negocio.logo });
    const guardarLogo = async (logo) => { await db.guardarAjuste('negocio', { ...(await db.ajuste('negocio', {})), logo }); toast('Logotipo guardado', 'ok'); setTimeout(() => location.reload(), 600); };
    const secLogo = seccion('🖼️ Logotipo', 'Aparece arriba de la pantalla. Usa una imagen cuadrada o ancha, con fondo claro.', vistaLogo,
        h('input', { type: 'file', accept: 'image/*', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { await guardarLogo(await reducirLogo(f)); } catch (er) { toast(er.message, 'error'); } } }),
        cfg.app.negocio.logo ? h('button', { class: 'btn chico', type: 'button', onclick: () => guardarLogo('') }, 'Quitar logotipo') : null);
    const vistaLogoTk = h('img', { class: 'bienv-logo', alt: 'Logotipo del ticket', src: cfg.app.negocio.logo_ticket || '', hidden: !cfg.app.negocio.logo_ticket });
    const guardarLogoTk = async (logo_ticket) => { await db.guardarAjuste('negocio', { ...(await db.ajuste('negocio', {})), logo_ticket }); toast('Logotipo del ticket guardado', 'ok'); setTimeout(() => location.reload(), 600); };
    const secLogoTicket = seccion('🧾 Logotipo del ticket', 'Va en la cabecera del ticket impreso y del recibo. Si no subes uno, se usa el logotipo general. Se imprime en blanco y negro.', vistaLogoTk,
        h('input', { type: 'file', accept: 'image/*', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { await guardarLogoTk(await reducirLogo(f)); } catch (er) { toast(er.message, 'error'); } } }),
        cfg.app.negocio.logo_ticket ? h('button', { class: 'btn chico', type: 'button', onclick: () => guardarLogoTk('') }, 'Quitar logotipo del ticket') : null);
    // Sucursales: se crean y se les cambia el nombre aquí; cada persona elige dónde trabaja.
    const cajaSuc = h('div', {});
    const guardarSucursales = (l) => { cfg.app.sucursales = l; return db.guardarAjuste('sucursales', l); };
    function pintarSucursales() {
      const l = cfg.app.sucursales || [];
      cajaSuc.replaceChildren(
        l.length ? h('div', { class: 'lista' }, l.map((s) => h('div', { class: 'fila-lista estatica' },
          h('div', { class: 'crece' }, h('strong', {}, s.nombre), s.direccion ? h('div', { class: 'sub' }, s.direccion) : null),
          h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': `Editar ${s.nombre}`, onclick: () => formSucursal(s) }, icono('editar')),
          h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': `Quitar ${s.nombre}`, onclick: () => quitarSucursal(s) }, icono('borrar')))))
          : h('p', { class: 'vacio' }, 'Aún no hay sucursales. Agrega la primera.'),
        h('button', { class: 'btn', type: 'button', onclick: () => formSucursal(null) }, '+ Agregar sucursal'));
    }
    function formSucursal(s) {
      const val = (k) => s?.[k] || '';
      const nombre = h('input', { type: 'text', value: val('nombre'), placeholder: 'Ej. Plaza Bravo' });
      const dir = h('input', { type: 'text', value: s ? val('direccion') : (cfg.app.negocio.direccion || ''), placeholder: 'Calle, número, colonia, ciudad' });
      const maps = h('input', { type: 'url', value: val('maps'), placeholder: 'https://maps.app.goo.gl/…', autocomplete: 'off' });
      const mismo = h('input', { type: 'checkbox', checked: !val('telefono') });
      const tel = h('input', { type: 'tel', inputmode: 'tel', value: val('telefono'), placeholder: 'Teléfono de esta sucursal' });
      const horarios = h('textarea', { rows: 4, placeholder: 'Lunes a viernes 10:00 a 19:00\nSábado 10:00 a 15:00\nDomingo cerrado' }, val('horarios'));
      const cajaTel = h('label', { class: 'campo' }, h('span', {}, 'Teléfono de esta sucursal'), tel);
      const mostrarTel = () => { cajaTel.hidden = mismo.checked; };
      mismo.addEventListener('change', mostrarTel); mostrarTel();
      abrirModal({ titulo: s ? 'Editar sucursal' : 'Nueva sucursal',
        cuerpo: h('div', { class: 'formulario' },
          h('label', { class: 'campo' }, h('span', {}, 'Nombre *'), nombre),
          h('label', { class: 'campo' }, h('span', {}, 'Dirección'), dir),
          h('label', { class: 'campo' }, h('span', {}, 'Link de Google Maps'), maps),
          h('label', { class: 'campo campo-check' }, mismo, h('span', {}, `Usar el mismo teléfono del negocio${cfg.app.negocio.telefono ? ' (' + cfg.app.negocio.telefono + ')' : ''}`)),
          cajaTel,
          h('label', { class: 'campo' }, h('span', {}, 'Horarios'), horarios)),
        acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          const n = nombre.value.trim();
          if (!n) { toast('Escribe el nombre de la sucursal', 'error'); return false; }
          const l = cfg.app.sucursales || [];
          if (l.some((x) => x !== s && x.nombre.toLowerCase() === n.toLowerCase())) { toast('Ya existe una sucursal con ese nombre', 'error'); return false; }
          const link = maps.value.trim();
          if (link && !/^https?:\/\//i.test(link)) { toast('El link de Maps debe empezar con https://', 'error'); return false; }
          if (!mismo.checked && !tel.value.trim()) { toast('Escribe el teléfono o marca “usar el mismo del negocio”', 'error'); return false; }
          const dato = { nombre: n, direccion: dir.value.trim(), maps: link, telefono: mismo.checked ? '' : tel.value.trim(), horarios: horarios.value.trim() };
          await guardarSucursales(s ? l.map((x) => (x === s ? { ...x, ...dato } : x)) : [...l, { id: nuevoId(), ...dato }]);
          pintarSucursales(); pintarPersonal(); toast('Sucursal guardada', 'ok');
        } }] });
    }
    async function quitarSucursal(s) {
      if (personal.some((p) => p.sucursal === s.id)) return toast('Hay personas en esa sucursal. Cámbialas de sucursal primero.', 'error');
      if (!(await confirmar(`¿Quitar la sucursal “${s.nombre}”? Los recibos anteriores se conservan.`, { si: 'Quitar', peligro: true }))) return;
      await guardarSucursales((cfg.app.sucursales || []).filter((x) => x !== s));
      pintarSucursales(); pintarPersonal();
    }
    pintarSucursales();
    const secSucursales = seccion('📍 Sucursales', 'Agrega aquí cada tienda con su dirección, link de Maps, teléfono y horarios. Al dar de alta a una persona eliges en cuál trabaja; la sucursal sale arriba de la pantalla y en sus recibos. Esta información la podrá usar después el chatbot.', cajaSuc);
    const secApariencia = seccion('🎨 Apariencia', 'Claro, oscuro o el que use tu equipo. También puedes cambiarlo con el botón de arriba.',
        h('label', { class: 'campo' }, h('span', {}, 'Vista del Mostrador (pantalla de Venta)'),
          h('select', { 'aria-label': 'Vista del Mostrador', onchange: (e) => { localStorage.setItem('interactia_vista', e.target.value); toast('Listo. Ve a Venta para verla.', 'ok'); } },
            [['filas', 'En filas'], ['cuadros', 'En cuadros'], ['todo', 'Todo junto (categorías arriba y productos)']].map(([v, t]) => h('option', { value: v, selected: (localStorage.getItem('interactia_vista') || cfg.ui.venta?.vista_mostrador || 'filas') === v }, t)))),
        h('select', { 'aria-label': 'Modo de pantalla', onchange: (e) => { localStorage.setItem('interactia_tema', e.target.value); location.reload(); } },
          [['claro', 'Claro'], ['oscuro', 'Oscuro'], ['auto', 'Automático']].map(([v, t]) => h('option', { value: v, selected: modoTema(cfg.ui) === v }, t))));
    const secCatalogoInicial = seccion('📦 Catálogo inicial', 'Carga los artículos de ejemplo de tu tipo de negocio. No duplica lo que ya exista, así que puedes volver a pulsarlo cuando se agreguen artículos nuevos al archivo.',
        h('button', { class: 'btn primario', type: 'button', onclick: async () => {
          try { const r = await cargarCatalogoInicial(); toast(`Listo: ${varios(r.categorias, 'categoría')} y ${varios(r.productos, 'producto')} sin repetir`, 'ok'); }
          catch (e) { toast(e.message, 'error'); }
        } }, 'Cargar catálogo inicial'));
    const secEjemplos = seccion('🧪 Datos de ejemplo', 'Carga productos y clientes de prueba para practicar. Puedes borrarlos después desde Catálogo.',
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          if (!(await confirmar('Se agregarán productos, categorías y un cliente de ejemplo. ¿Continuar?', { si: 'Cargar ejemplos' }))) return;
          await cargarEjemplos(); toast('Datos de ejemplo cargados', 'ok');
        } }, 'Cargar datos de ejemplo'));
    const cx = srv.conexion(), enProduccion = await db.ajuste(cx ? 'arranque' : 'en_produccion', null);
    const secTiempoReal = enProduccion
      ? seccion('🚀 Trabajando en tiempo real', `Desde el ${fmtFecha(enProduccion)} la app está limpia y lista. Las ventas y los clientes ya son reales y no se pueden borrar en bloque.`)
      : cx && cx.rol !== 'dueno' ? seccion('🚀 Empezar a trabajar en tiempo real', 'Se hace una sola vez desde el celular del dueño y limpia las pruebas de todos los aparatos.')
      : seccion('🚀 Empezar a trabajar en tiempo real', (cx ? '⚠️ Se limpian las pruebas de todos los aparatos conectados. ' : '') + 'Cuando termines de probar, borra las ventas, cuentas guardadas y clientes de prueba. Se quedan: catálogo, sucursales, personal y puestos, formas de pago y todos tus ajustes. Las existencias regresan a como estaban antes de las ventas de prueba. Solo se puede hacer una vez.',
        h('button', { class: 'btn peligro', type: 'button', onclick: async () => {
          const n = await contarPruebas();
          if (!(await confirmar(`Se borrarán ${n.ventas} venta(s), ${n.cuentas} cuenta(s) guardada(s) y ${n.clientes} cliente(s) de prueba. No se borra el catálogo, ni las sucursales, ni el personal. Antes se descargará un respaldo por seguridad. Después de esto la app queda en tiempo real y ya no se podrá repetir. ¿Continuar?`, { si: 'Borrar y empezar', peligro: true }))) return;
          try { await exportarRespaldo(); await limpiarPruebas(); toast('Listo: la app quedó limpia para trabajar', 'ok'); setTimeout(() => location.reload(), 900); }
          catch (e) { toast(e.message || 'No se pudo limpiar', 'error'); }
        } }, 'Borrar pruebas y empezar'));
    const secApp = seccion('🔄 Aplicación', `Versión ${VERSION_APP}. Si cambiaste archivos de configuración y no ves el cambio, actualiza.`,
        h('div', { class: 'botones-grid' },
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            for (const k of await caches.keys()) await caches.delete(k);
            for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
            location.reload();
          } }, 'Actualizar la aplicación'),
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            const ok = await navigator.storage?.persist?.();
            toast(ok ? 'Listo: el navegador protegerá tus datos' : 'El navegador no lo permitió. Instala la app (menú → Instalar) y haz respaldos seguido.', ok ? 'ok' : 'aviso');
          } }, 'Proteger mis datos')));

    // ---------- Listas editables: formas de pago, descuentos, proveedores ----------
    const fila = (titulo, sub, ...acc) => h('div', { class: 'fila-lista estatica' }, h('div', { class: 'crece' }, h('strong', {}, titulo), sub ? h('div', { class: 'sub' }, sub) : null), ...acc);
    const btnC = (t, fn, cls = '') => h('button', { class: 'btn chico ' + cls, type: 'button', onclick: fn }, t);
    const refrescar = () => ctx.recargar();

    async function paginaFormasPago() {
      let todas = cfg.app.formas_pago_todas;
      const guardar = async () => { await db.guardarAjuste('formas_pago', todas); cfg.app.formas_pago_todas = todas; cfg.app.metodos_pago = todas.filter((m) => m.activo !== false); refrescar(); };
      const editar = (m) => {
        const f = formulario([{ id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true }, { id: 'da_cambio', etiqueta: 'Se puede pagar con más y dar cambio (efectivo)', tipo: 'si_no' }, { id: 'meses', etiqueta: 'Permite pago a meses (Mercado Pago)', tipo: 'si_no' }, { id: 'comision', etiqueta: 'Comisión que te cobra la terminal en un solo pago (%, sin IVA)', tipo: 'numero', ayuda: '0' }], m ? { ...m, meses: admiteMeses(m, todas), comision: comisionForma(m) || null } : {});
        // Al escribir la palabra "transferencia" aparecen los datos de la cuenta
        const cuenta = camposTransferencia(m || {}), verCuenta = () => { cuenta.el.hidden = !esTransferencia({ nombre: f.campo('nombre').value }); };
        f.campo('nombre').addEventListener('input', verCuenta); verCuenta();
        abrirModal({ titulo: m ? 'Editar forma de pago' : 'Nueva forma de pago', cuerpo: h('div', {}, f.el, cuenta.el), acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          const err = f.validar(); if (err) { toast(err, 'error'); return false; }
          const v = f.leer(); v.comision ||= 0;
          if (v.comision < 0 || v.comision > 50) { toast('Revisa el porcentaje de comisión', 'error'); return false; }
          if (esTransferencia(v)) { const c = cuenta.leer(); if (c.error) { toast(c.error, 'error'); return false; } Object.assign(v, c.datos); }
          if (m) Object.assign(m, v); else todas = [...todas, { id: 'p' + nuevoId(), ...v, activo: true }];
          await guardar();
        } }] });
      };
      const lista = h('div', { class: 'lista reordenable' }, todas.map((m) => { const r = fila(m.nombre, [m.da_cambio ? 'Da cambio' : null, admiteMeses(m, todas) ? 'Permite meses' : null, comisionForma(m) ? `Te cobra ${comisionForma(m)} % + IVA (${tasaForma(m).toFixed(2)} %)` : null, esTransferencia(m) ? (m.clabe || m.cuenta ? 'Con datos de cuenta' : 'Faltan datos de la cuenta') : null, m.activo === false ? 'Desactivada' : null].filter(Boolean).join(' · '),
          btnC('Editar', () => editar(m)),
          btnC(m.activo === false ? 'Activar' : 'Desactivar', async () => {
            if (m.activo !== false && todas.filter((x) => x.activo !== false).length === 1) return toast('Debe quedar al menos una forma de pago activa', 'error');
            m.activo = m.activo === false; await guardar();
          }));
        r.dataset.id = m.id; r.prepend(h('span', { class: 'asa', title: 'Arrastra para cambiar el orden' }, icono('asa'))); return r; }));
      hacerReordenable(lista, async (ids) => { todas = ids.map((id) => todas.find((x) => x.id === id)); await guardar(); toast('Orden guardado', 'ok'); });
      return [
        h('div', { class: 'vista-cab' }, h('h2', {}, 'Formas de pago'), btnC('+ Agregar', () => editar(null))),
        h('p', { class: 'sub' }, 'Deja pulsada una forma de pago y muévela arriba o abajo. Ese mismo orden sale en Cobro.'),
        lista,
      ];
    }

    async function paginaCaja() {
      const todos = await motivosCaja();
      const parte = (clase, titulo, texto) => {
        const lista = todos[clase], guardar = async (l, n, regla) => { const m = await motivosCaja(); await db.guardarAjuste('motivos_caja', { ...m, [clase]: l, ...(n ? { reglas: { ...m.reglas, [clase]: { ...m.reglas?.[clase], [n]: regla } } } : {}) }); refrescar(); };
        const editar = (o) => {
          const f = formulario([{ id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true }, { id: 'cliente', etiqueta: 'Preguntar de qué cliente es', tipo: 'si_no' }, { id: 'jefe', etiqueta: 'Solo la usan dueño y administrador', tipo: 'si_no' }], { nombre: o || '', ...(o ? reglaMotivo(todos, clase, o) : {}) });
          abrirModal({ titulo: o ? 'Editar opción' : `Nueva opción de ${clase}`, cuerpo: f.el, acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
            const { nombre, cliente, jefe } = f.leer(), n = nombre.trim(), err = f.validar() || (n ? esMotivoNuevo(lista, n, o) ? null : 'Esa opción ya está en la lista' : 'Escribe el nombre');
            if (err) { toast(err, 'error'); return false; }
            await guardar(o ? lista.map((x) => (x === o ? n : x)) : [...lista, n], n, { cliente, jefe });
          } }] });
        };
        const el = h('div', { class: 'lista reordenable', 'data-motivos': clase }, lista.map((o) => { const g = reglaMotivo(todos, clase, o), r = fila(o, [g.cliente && 'Pide cliente', g.jefe && 'Solo dueño y administrador'].filter(Boolean).join(' · '), btnC('Editar', () => editar(o)), btnC('Quitar', async () => { if (await confirmar(`¿Quitar “${o}”? Lo ya anotado no cambia.`, { si: 'Quitar', peligro: true })) await guardar(lista.filter((x) => x !== o)); }, 'peligro')); r.dataset.id = o; r.prepend(h('span', { class: 'asa', title: 'Arrastra para cambiar el orden' }, icono('asa'))); return r; }));
        hacerReordenable(el, async (ids) => { await guardar(ids); toast('Orden guardado', 'ok'); });
        return [h('div', { class: 'vista-cab' }, h('h2', {}, titulo), btnC('+ Agregar', () => editar(null))), h('p', { class: 'sub' }, texto), lista.length ? el : h('p', { class: 'vacio' }, 'Sin opciones.')];
      };
      return [h('p', { class: 'sub' }, 'Son las únicas opciones que se pueden elegir en Turno y caja. Solo el dueño las cambia.'),
        ...parte('salida', 'Salidas', 'Para qué se saca dinero de la caja.'), ...parte('entrada', 'Entradas', 'Dinero que se mete a la caja y no viene de una venta. Lo que pagan los clientes se suma solo.')];
    }

    async function paginaDescuentos() {
      let lista = cfg.app.descuentos;
      const guardar = async () => { await db.guardarAjuste('descuentos', lista); cfg.app.descuentos = lista; refrescar(); };
      const texto = (d) => (d.tipo === 'porcentaje' ? `${d.valor} %` : `$${d.valor}`);
      const editar = (d) => {
        const f = formulario([{ id: 'nombre', etiqueta: 'Nombre (ej. Adulto mayor)', tipo: 'texto', requerido: true }, { id: 'tipo', etiqueta: 'Tipo', tipo: 'lista', opciones: [['porcentaje', 'Porcentaje (%)'], ['monto', 'Monto en pesos ($)']], requerido: true }, { id: 'valor', etiqueta: 'Valor', tipo: 'numero', requerido: true }], d || { tipo: 'porcentaje' });
        abrirModal({ titulo: d ? 'Editar descuento' : 'Nuevo descuento', cuerpo: f.el, acciones: [{ texto: 'Cancelar' }, { texto: 'Guardar', clase: 'primario', onClick: async () => {
          const err = f.validar(); if (err) { toast(err, 'error'); return false; }
          const v = f.leer();
          if (!(v.valor > 0) || (v.tipo === 'porcentaje' && v.valor > 100)) { toast('Escribe un valor válido', 'error'); return false; }
          lista = d ? lista.map((x) => (x === d ? { ...x, ...v } : x)) : [...lista, { id: 'd' + nuevoId(), ...v }];
          await guardar();
        } }] });
      };
      return [
        h('div', { class: 'vista-cab' }, h('h2', {}, 'Descuentos'), btnC('+ Agregar', () => editar(null))),
        h('p', { class: 'sub' }, 'Son los descuentos rápidos que aparecen al tocar “Descuento” en una venta.'),
        h('div', { class: 'lista' }, lista.length ? lista.map((d) => fila(d.nombre, texto(d), btnC('Editar', () => editar(d)), btnC('Quitar', async () => {
          if (!(await confirmar(`¿Quitar el descuento “${d.nombre}”?`, { si: 'Quitar', peligro: true }))) return;
          lista = lista.filter((x) => x !== d); await guardar();
        }, 'peligro'))) : [h('p', { class: 'vacio' }, 'No hay descuentos rápidos.')]),
      ];
    }

    async function paginaProveedores() {
      const tipos = cfg.app.proveedores?.tipos?.length ? cfg.app.proveedores.tipos : ['Proveedores'];
      let tipo = tipos[0];
      const cont = h('div', { class: 'pila' });
      async function pintar() {
        const todos = await db.todos('proveedores');
        const vis = todos.filter((x) => (x.tipo || tipos[0]) === tipo).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
        cont.replaceChildren(
          tipos.length > 1 ? h('div', { class: 'chips' }, tipos.map((t) => h('button', { type: 'button', class: 'chip' + (t === tipo ? ' activo' : ''), onclick: () => { tipo = t; pintar(); } }, t))) : null,
          h('div', { class: 'vista-cab' }, h('h2', {}, tipo), btnC('+ Agregar', () => editar(null))),
          h('div', { class: 'lista' }, vis.length ? vis.map((x) => fila(x.nombre, [x.telefono, x.notas].filter(Boolean).join(' · '), btnC('Editar', () => editar(x)))) : [h('p', { class: 'vacio' }, 'Todavía no hay registros. Toca “Agregar”.')]));
      }
      function editar(x) {
        const f = formulario([{ id: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true }, { id: 'telefono', etiqueta: 'Teléfono o WhatsApp', tipo: 'texto' }, { id: 'notas', etiqueta: 'Notas', tipo: 'area' }], x || {});
        abrirModal({ titulo: x ? 'Editar' : 'Agregar a ' + tipo, cuerpo: f.el, acciones: [
          x ? { texto: 'Eliminar', clase: 'peligro', onClick: async () => { if (!(await confirmar(`¿Eliminar a ${x.nombre}?`, { si: 'Eliminar', peligro: true }))) return false; await db.borrar('proveedores', x.id); toast('Eliminado'); pintar(); } } : { texto: 'Cancelar' },
          { texto: 'Guardar', clase: 'primario', onClick: async () => { const err = f.validar(); if (err) { toast(err, 'error'); return false; } await db.guardar('proveedores', { ...(x || { id: nuevoId(), tipo }), ...f.leer() }); toast('Guardado', 'ok'); pintar(); } }] });
      }
      await pintar();
      return [cont];
    }

    async function paginaAvisos() {
      const est = await estadoAvisos();
      const hacer = (fn, ok) => async () => { try { await fn(); toast(ok, 'ok'); ctx.recargar(); } catch (e) { toast(e.message || 'No se pudo', 'error'); } };
      const TXT = { si: '✅ Activadas en este aparato', no: '⚪ Desactivadas en este aparato', bloqueadas: '⛔ Bloqueadas por el celular', sin_soporte: '⛔ Este navegador no las permite' };
      return [seccion('🔔 Pagos de anticipo', 'El día del pago llega una notificación con el nombre del cliente, lo que paga hoy y su saldo. El dueño y el administrador reciben los de todas las sucursales, con botón de WhatsApp; el vendedor, solo los de su sucursal y sin WhatsApp. Se activa en cada aparato.',
        h('p', {}, TXT[est]),
        est === 'bloqueadas' ? h('p', { class: 'sub' }, 'Para permitirlas: deja pulsado el icono de la app → Información de la aplicación → Notificaciones → Permitir.') : null,
        h('p', { class: 'sub' }, 'Con la app abierta o minimizada llega desde las 10 am. Con la app cerrada, el celular decide a qué hora revisar y puede no llegar.'),
        h('div', { class: 'botones-grid' },
          est === 'no' ? h('button', { class: 'btn primario', type: 'button', onclick: hacer(() => activarAvisos(cfg, ctx.usuario), 'Notificaciones activadas') }, 'Activar notificaciones') : null,
          est === 'si' ? h('button', { class: 'btn primario', type: 'button', onclick: hacer(() => avisoDePrueba(cfg), 'Notificación enviada') }, 'Enviar una de prueba') : null,
          est === 'si' ? h('button', { class: 'btn', type: 'button', onclick: hacer(() => desactivarAvisos(cfg, ctx.usuario), 'Notificaciones desactivadas') }, 'Desactivar') : null))];
    }

    async function paginaServidor() {
      const c = srv.conexion(), puesto = (r) => ({ dueno: 'Dueño', administrador: 'Administrador', vendedor: 'Vendedor' })[r] || r;
      const con = (fn) => async () => { try { return await fn(); } catch (e) { toast(e.message, 'error'); return false; } };
      let ocupado = false; // dos toques seguidos no deben conectar dos veces
      const unaVez = (fn) => async () => { if (ocupado) return false; ocupado = true; try { return await fn(); } finally { ocupado = false; } };
      const listo = async (t) => { toast(t, 'ok'); await srv.ponerAlDia(cfg, ctx.usuario); await sincronizar(); ctx.recargar(); };
      if (!c) {
        const url = h('input', { type: 'url', value: cfg.app.servidor?.url || (await srv.servidorPropio())?.url || '', placeholder: 'https://…workers.dev', autocomplete: 'off', autocapitalize: 'none' });
        const seguir = con(async () => {
          const u = srv.limpiarUrl(url.value), e = await srv.revisarServidor(u);
          const f = formulario([e.reclamado ? { id: 'codigo', etiqueta: 'Código que te dio el dueño', tipo: 'texto', requerido: true } : { id: 'nombre', etiqueta: 'Nombre de este aparato', tipo: 'texto', requerido: true, ayuda: 'Ej. Celular de Gus' }]);
          abrirModal({ titulo: e.reclamado ? 'Unir este aparato' : 'Conectar como dueño', cuerpo: h('div', {}, e.reclamado ? null : h('p', { class: 'sub' }, 'Es la primera conexión: este aparato queda como el del dueño y podrá autorizar a los demás.'), f.el),
            acciones: [{ texto: 'Cancelar' }, { texto: 'Conectar', clase: 'primario', onClick: unaVez(con(async () => {
              const err = f.validar(); if (err) { toast(err, 'error'); return false; } const v = f.leer();
              if (e.reclamado) await srv.unirse(u, v.codigo); else await srv.reclamar(u, cfg.app.negocio.nombre, v.nombre);
              await listo('Aparato conectado');
            })) }] });
        });
        return [seccion('🔗 Conectar este aparato', 'Sirve para pedirle al administrador que mande los recibos por WhatsApp y para que los avisos lleguen con la app cerrada.',
          h('label', { class: 'campo' }, h('span', {}, 'Dirección del servidor'), url), h('div', { class: 'botones-grid' }, h('button', { class: 'btn primario', type: 'button', onclick: seguir }, 'Continuar')))];
      }
      const agregar = () => {
        const f = formulario([{ id: 'nombre', etiqueta: 'Nombre del aparato', tipo: 'texto', requerido: true, ayuda: 'Ej. Celular de Ana' }, { id: 'rol', etiqueta: 'Puesto', tipo: 'lista', requerido: true, opciones: [['vendedor', 'Vendedor'], ['administrador', 'Administrador'], ['dueno', 'Dueño']] }]);
        abrirModal({ titulo: 'Agregar aparato', cuerpo: f.el, acciones: [{ texto: 'Cancelar' }, { texto: 'Crear código', clase: 'primario', onClick: con(async () => {
          const err = f.validar(); if (err) { toast(err, 'error'); return false; } const v = f.leer(), r = await srv.invitar(v.rol, v.nombre);
          abrirModal({ titulo: 'Código para ' + v.nombre, cuerpo: h('div', {}, h('p', { class: 'codigo-aparato' }, r.codigo.replace(/(.{4})/, '$1 ')), h('p', {}, 'En el otro aparato abre mxoptica.interactia.app y escribe este código. Sirve una sola vez y vence en 15 minutos.')), acciones: [{ texto: 'Listo', clase: 'primario', onClick: () => ctx.recargar() }] });
        }) }] });
      };
      let lista = null, falla = ''; const ds = await estadoSinc();
      if (c.rol === 'dueno') try { lista = await srv.aparatos(); } catch (e) { falla = e.message; }
      return [seccion('🔗 Este aparato', null, h('p', {}, `✅ Conectado como ${puesto(c.rol)} · ${c.nombre}`),
        (await estadoAvisos()) === 'si' ? null : h('p', { class: 'sub' }, '⚠️ Faltan las notificaciones: actívalas en Configuración → Notificaciones.'),
        h('div', { class: 'botones-grid' }, h('button', { class: 'btn', type: 'button', onclick: con(async () => { if (await confirmar('¿Desconectar este aparato? Para volver a unirlo hará falta un código nuevo.', { si: 'Desconectar', peligro: true })) { await srv.salir(); ctx.recargar(); } }) }, 'Desconectar'))),
      seccion('🔄 Datos compartidos', null,
        h('p', {}, ds.listo ? `✅ Al día · ${fmtFecha(ds.ultima)}` : c.rol === 'dueno' ? '⏳ Compartiendo tus datos por primera vez…' : '⏳ Esperando los datos del celular del dueño…'),
        h('p', { class: 'sub' }, 'Ventas, anticipos, cotizaciones, clientes, artículos, precios, empleados, inventario y configuración se comparten solos.'),
        h('div', { class: 'botones-grid' }, h('button', { class: 'btn', type: 'button', onclick: unaVez(async () => { await sincronizar(); ctx.recargar(); }) }, 'Revisar ahora'))),
      c.rol === 'dueno' ? seccion('📱 Aparatos autorizados', 'Si se pierde un celular o alguien deja de trabajar contigo, quita su aparato aquí.', falla ? h('p', {}, falla) : h('div', { class: 'lista' }, lista.map((a) => h('div', { class: 'fila-lista estatica' },
        h('div', { class: 'crece' }, h('strong', {}, a.nombre), h('div', { class: 'sub' }, [puesto(a.rol), a.letra && `recibos ${a.letra}-1, ${a.letra}-2…`, a.avisos ? 'recibe avisos' : 'sin avisos', a.este ? 'este aparato' : 'visto ' + fmtFecha(a.visto)].filter(Boolean).join(' · ')),
          a.rol === 'vendedor' && cfg.app.sucursales.length > 1 ? h('select', { 'aria-label': 'Sucursal de ' + a.nombre, onchange: (e) => con(async () => { await srv.sucursalAparato(a.id, e.target.value); toast('Sucursal guardada', 'ok'); ctx.recargar(); })() },
            a.sucursal ? null : h('option', { value: '', selected: true, disabled: true }, '⚠️ Elige su sucursal'), [...cfg.app.sucursales.map((x) => [x.id, x.nombre]), ['todas', 'Ambas sucursales']].map(([id, n]) => h('option', { value: id, selected: a.sucursal === id }, n))) : null),
        a.avisos ? h('button', { class: 'btn chico', type: 'button', onclick: con(async () => {
          const r = await srv.probarAparato(a.id);
          toast(r.enviado ? `Aviso enviado a ${a.nombre}. Debe llegarle en unos segundos.` : 'El servicio de avisos no lo aceptó. Mándame captura.', r.enviado ? 'ok' : 'error');
        }) }, 'Probar') : null,
        a.este ? null : h('button', { class: 'btn-icono acc', type: 'button', 'aria-label': 'Quitar ' + a.nombre, onclick: con(async () => { if (await confirmar(`¿Quitar “${a.nombre}”?`, { si: 'Quitar', peligro: true })) { await srv.quitarAparato(a.id); ctx.recargar(); } }) }, icono('borrar'))))),
        h('div', { class: 'botones-grid' }, h('button', { class: 'btn primario', type: 'button', onclick: agregar }, '+ Agregar aparato'))) : null].filter(Boolean);
    }

    // ---------- Índice y páginas ----------
    const PAGINAS = {
      proveedores: { titulo: 'Proveedores', icono: '🚚', hacer: paginaProveedores },
      pagos: { titulo: 'Formas de pago', icono: '💳', hacer: paginaFormasPago },
      ...(!ctx.usuario || ctx.usuario.rol === 'dueno' ? { caja: { titulo: 'Entradas y salidas', icono: '💵', hacer: paginaCaja } } : {}),
      empleados: { titulo: 'Empleados', icono: '🔐', hacer: async () => [secPersonal] },
      general: { titulo: 'General', icono: '🏪', hacer: async () => [secNegocio, secLogo, secLogoTicket, secSucursales, secApariencia, ...(await paginaDescuentos())] },
      avisos: { titulo: 'Notificaciones', icono: '🔔', hacer: paginaAvisos },
      servidor: { titulo: 'Equipos conectados', icono: '🔗', hacer: paginaServidor },
      respaldo: { titulo: 'Respaldo', icono: '💾', hacer: async () => [secRespaldo, secDrive, secCSV] },
      datos: { titulo: 'Opciones de la demo', icono: '🧪', hacer: async () => [secCatalogoInicial, ...(enProduccion ? [] : [secEjemplos]), secTiempoReal, secApp] },
    };
    const sub = ctx.sub;
    if (sub && PAGINAS[sub]) {
      const pg = PAGINAS[sub];
      const contenido = await pg.hacer();
      root.replaceChildren(h('div', { class: 'vista' },
        h('div', { class: 'vista-cab con-nav' }, h('h1', {}, pg.titulo), navConfig()),
        ...contenido));
      return;
    }
    const fila2 = (titulo, ir) => h('button', { class: 'fila-lista', type: 'button', onclick: ir }, h('div', { class: 'crece' }, h('strong', {}, titulo)));
    root.replaceChildren(h('div', { class: 'vista' },
      h('div', { class: 'vista-cab' }, h('h1', { class: 'crece' }, 'Configuración'),
        h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Cambiar entre modo claro y oscuro', onclick: () => { ctx.alternarTema(); ctx.recargar(); } }, icono(ctx.esOscuro() ? 'sol' : 'luna')),
        h('button', { class: 'btn-icono', type: 'button', 'aria-label': 'Ir al Mostrador', onclick: () => { location.hash = 'venta'; } }, icono('casa'))),
      h('div', { class: 'lista' },
        fila2('Catálogo', () => { location.hash = 'catalogo'; }),
        ...Object.entries(PAGINAS).map(([k, pg]) => fila2(pg.titulo, () => { location.hash = 'ajustes/' + k; })),
        fila2('Inventario', () => { location.hash = 'inventario'; }),
        fila2('Clientes', () => { location.hash = 'clientes'; }))));
  },
};
