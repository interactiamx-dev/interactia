// Datos para que el cliente pague por transferencia: se capturan en Configuración → Formas de pago
// y se muestran en Cobro al elegir una forma de pago que lleve la palabra "transferencia".
import { h, money, abrirModal, toast } from './util.js';
import { qrcode } from './qr.js';
import { reducirLogo } from './perfil.js';

export const esTransferencia = (m) => /transfer/i.test(m?.nombre || '');
const soloDigitos = (t) => String(t || '').replace(/\D/g, '');
const deTres = (t) => soloDigitos(t).replace(/(\d{3})(?=\d)/g, '$1 ');

/** La CLABE son 18 dígitos y el último comprueba a los demás: detecta un número mal escrito. */
export function clabeValida(texto) {
  const d = soloDigitos(texto);
  if (d.length !== 18) return false;
  const suma = [...d.slice(0, 17)].reduce((a, n, i) => a + ((Number(n) * [3, 7, 1][i % 3]) % 10), 0);
  return (10 - (suma % 10)) % 10 === Number(d[17]);
}

export function imagenQR(texto) {
  qrcode.stringToBytes = (s) => [...new TextEncoder().encode(s)];
  const q = qrcode(0, 'M'); q.addData(texto); q.make();
  return q.createDataURL(8, 32);
}

async function copiar(texto, aviso) {
  try { await navigator.clipboard.writeText(texto); toast(aviso, 'ok'); } catch { toast('No se pudo copiar', 'error'); }
}

/** Ventana con la cantidad, los datos de la cuenta en grande (para dictarlos) y el QR. */
export function abrirTransferencia({ metodo: m, monto }) {
  if (!m.clabe && !m.cuenta && !m.codi) {
    return abrirModal({ titulo: m.nombre, cuerpo: h('p', {}, 'Faltan los datos de la cuenta. El dueño los captura en Configuración → Formas de pago → Editar “' + m.nombre + '”.'), acciones: [{ texto: 'Entendido', clase: 'primario' }] });
  }
  const datos = [m.titular ? `A nombre de: ${m.titular}` : '', m.banco ? `Banco: ${m.banco}` : '', m.clabe ? `CLABE: ${m.clabe}` : '', m.cuenta ? `Cuenta: ${m.cuenta}` : '', monto ? `Monto: ${money(monto)}` : ''].filter(Boolean).join('\n');
  const dato = (et, v, copia) => v ? h('div', { class: 'tr-dato' }, h('div', { class: 'crece' }, h('div', { class: 'sub' }, et), h('strong', { class: copia ? 'tr-num' : '' }, v)),
    copia ? h('button', { class: 'btn chico', type: 'button', 'aria-label': 'Copiar ' + et, onclick: () => copiar(copia, et + ' copiada') }, 'Copiar') : null) : null;
  // El QR lleva SOLO el número, sin palabras ni espacios: así el cliente lo copia y lo pega sin errores
  const numero = soloDigitos(m.clabe || m.cuenta);
  return abrirModal({
    titulo: m.nombre, ancho: '480px',
    cuerpo: h('div', { class: 'transferencia' },
      h('div', { class: 'tr-monto' }, h('span', {}, 'Cantidad a pagar'), h('strong', {}, money(monto))),
      dato('CLABE', m.clabe ? deTres(m.clabe) : '', m.clabe), dato('Banco', m.banco), dato('A nombre de', m.titular), dato('Cuenta', m.cuenta, m.cuenta),
      h('div', { class: 'tr-qr' }, h('img', { src: m.codi || imagenQR(numero), alt: m.codi ? 'Código QR CoDi' : `Código QR con el número ${m.clabe ? 'de CLABE' : 'de cuenta'}` }),
        h('div', { class: 'sub' }, m.codi ? `CoDi: se escanea con la app del banco. El cliente escribe ${money(monto)}.` : `Al escanearlo con la cámara sale solo el número ${m.clabe ? 'de CLABE' : 'de cuenta'}, para copiarlo y pegarlo.`),
        m.codi && monto > 800000 ? h('div', { class: 'sub' }, 'CoDi acepta hasta $8,000 por pago. Para esta cantidad usa la CLABE.') : null)),
    acciones: [{ texto: 'Copiar datos', onClick: () => { copiar(datos, 'Datos copiados'); return false; } }, { texto: 'Listo', clase: 'primario' }],
  });
}

/** Campos de la cuenta para el formulario de formas de pago. `leer()` regresa { error } o { datos }. */
export function camposTransferencia(m = {}) {
  let codi = m.codi || '';
  const inp = (v, extra = {}) => h('input', { type: 'text', autocomplete: 'off', value: v || '', ...extra });
  const banco = inp(m.banco, { placeholder: 'Ej. BBVA' }), titular = inp(m.titular), cuenta = inp(m.cuenta, { inputmode: 'numeric' });
  const clabe = inp(deTres(m.clabe), { inputmode: 'numeric', placeholder: '18 dígitos', oninput: () => { clabe.value = deTres(soloDigitos(clabe.value).slice(0, 18)); } });
  const vista = h('img', { class: 'tr-vista', alt: 'QR CoDi', src: codi || null, hidden: !codi });
  const quitar = h('button', { class: 'btn chico', type: 'button', hidden: !codi, onclick: () => { codi = ''; vista.hidden = quitar.hidden = true; archivo.value = ''; } }, 'Quitar QR');
  const archivo = h('input', { type: 'file', accept: 'image/*', 'aria-label': 'Imagen del QR CoDi', onchange: async () => {
    const f = archivo.files[0]; if (!f) return;
    try { codi = await reducirLogo(f, 900); vista.src = codi; vista.hidden = quitar.hidden = false; } catch (e) { toast(e.message, 'error'); }
  } });
  const campo = (t, e) => h('label', { class: 'campo' }, h('span', {}, t), e);
  return {
    el: h('div', { class: 'formulario tr-form' }, h('strong', {}, 'Datos de la cuenta'), campo('Banco', banco), campo('A nombre de', titular), campo('CLABE', clabe), campo('Número de cuenta o tarjeta (opcional)', cuenta),
      h('div', { class: 'campo' }, h('span', {}, 'QR CoDi de tu banco (opcional)'), h('p', { class: 'sub' }, 'En la app de tu banco genera tu QR de CoDi sin monto, guarda la imagen y súbela aquí.'), archivo, vista, quitar)),
    leer() {
      const c = soloDigitos(clabe.value);
      if (c && !clabeValida(c)) { clabe.focus(); return { error: c.length === 18 ? 'Esa CLABE no es correcta: revisa los números' : `La CLABE lleva 18 dígitos (escribiste ${c.length})` }; }
      return { datos: { banco: banco.value.trim(), titular: titular.value.trim(), clabe: c, cuenta: cuenta.value.trim(), codi } };
    },
  };
}
