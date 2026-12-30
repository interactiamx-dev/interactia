// Notificación de pagos de anticipo (la que sale arriba en el celular). Este archivo lo usan la app y el
// "trabajador" sw.js, que puede correr con la app cerrada; por eso es un script sencillo, sin import/export.
self.AvisoPagos = (() => {
  const dinero = (c) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format((Number(c) || 0) / 100);
  const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const deFecha = (f) => (f ? f.split('-').reverse().join('/') : '');
  const aPagar = (v, pago) => Math.min(pago?.monto || v.saldo, v.saldo);
  const programados = (v) => (v.programados?.length ? v.programados : v.programado ? [v.programado] : []).filter((x) => x.fecha);

  /** Anticipos con un pago para hoy o atrasado. `sucursal` vacío = todas. */
  function vencidos(ventas, sucursal) {
    const out = [];
    for (const v of ventas.filter((x) => x.estado === 'pendiente')) {
      if (sucursal && v.sucursal !== sucursal) continue;
      const p = programados(v).filter((x) => x.fecha <= hoy()).sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
      if (p) out.push({ venta: v, pago: p });
    }
    return out.sort((a, b) => a.pago.fecha.localeCompare(b.pago.fecha));
  }
  function enlace(negocio, v, pago, telefono) {
    const tel = String(telefono || '').replace(/\D/g, '');
    const texto = `Hola ${v.clienteNombre || ''}, te saludamos de ${negocio}. Te recordamos tu pago programado${pago?.monto ? ' de ' + dinero(pago.monto) : ''}${pago?.fecha ? ' para el ' + deFecha(pago.fecha) : ''} (recibo #${v.folio}). Saldo pendiente: ${dinero(v.saldo)}. ¡Gracias!`;
    return `https://wa.me/${tel.length === 10 ? '52' + tel : tel}?text=${encodeURIComponent(texto)}`;
  }
  /** Chat del cliente con el mensaje y el enlace de su ticket. */
  function enlaceRecibo(r) {
    const texto = `Hola ${r.cliente}, gracias por tu compra en ${r.negocio}. Aquí está tu recibo #${r.folio} por ${dinero(r.total)}: ${r.enlace}`;
    return `https://wa.me/52${r.telefono}?text=${encodeURIComponent(texto)}`;
  }
  const cuerpoRecibo = (r) => `Recibo #${r.folio}: ${dinero(r.total)}\n${[r.sucursal, r.empleado].filter(Boolean).join(' · ')}`;
  /** Un vendedor (o el dueño) pide que se mande un recibo desde el WhatsApp del negocio. */
  function mostrarRecibo(reg, r) {
    // Al dueño solo se le informa: quien lo manda es el administrador
    if (r.informativo) return reg.showNotification(`No enviado · ${r.cliente}`, { body: cuerpoRecibo(r), icon: 'icons/whatsapp.png', badge: 'icons/campana.png', tag: 'recibo-' + r.id, lang: 'es', vibrate: [120, 60, 120], data: { jefe: true, recibos: true } });
    return reg.showNotification(`Enviar recibo · ${r.cliente}`, {
      body: cuerpoRecibo(r),
      icon: 'icons/whatsapp.png', badge: 'icons/campana.png', tag: 'recibo-' + r.id, lang: 'es', vibrate: [200, 80, 200], requireInteraction: true,
      data: { jefe: true, recibos: true, wa: enlaceRecibo(r), enlace: r.enlace }, actions: [{ action: 'wa', title: 'Enviar WhatsApp', icon: 'icons/whatsapp.png' }],
    });
  }
  /** Otro ya lo mandó: la notificación se queda sin botón, y sin sonar. Si ya no estaba, no se muestra nada. */
  async function reciboEnviado(reg, r) {
    if (r.informativo) {
      // Al dueño le dice «Enviado» unos segundos y se elimina solo
      const tag = 'recibo-' + r.id;
      await reg.showNotification(`✓ Enviado · ${r.cliente}`, { body: cuerpoRecibo(r), icon: 'icons/whatsapp.png', badge: 'icons/campana.png', tag, renotify: true, lang: 'es', vibrate: [120, 60, 120], data: { jefe: true, recibos: true } });
      await new Promise((ok) => setTimeout(ok, 6000));
      return (await reg.getNotifications({ tag })).forEach((n) => n.close());
    }
    const [n] = await reg.getNotifications({ tag: 'recibo-' + r.id }); if (!n) return;
    return reg.showNotification(n.title.replace('Enviar recibo', '✓ Ya se envió'), { body: n.body, icon: 'icons/whatsapp.png', badge: 'icons/campana.png', tag: 'recibo-' + r.id, lang: 'es', silent: true, data: { jefe: true, recibos: true } });
  }
  /** Se vendió algo en otro celular: monto grande y, debajo, sucursal y quién vendió. Sin datos del cliente. */
  function mostrarVenta(reg, x) {
    const lugar = [x.sucursal, x.empleado].filter(Boolean).join(' · ');
    const [titulo, linea] = x.tipo === 'ventas' ? [`${x.n} ventas nuevas · ${dinero(x.monto)}`, 'Llegaron juntas al volver el internet']
      : x.de === 'anticipo' ? [`Anticipo · ${dinero(x.monto)}`, `Recibo #${x.folio} de ${dinero(x.total)} · Debe ${dinero(x.saldo)}`]
        : x.de === 'saldo' ? [`Saldo cobrado · ${dinero(x.monto)}`, `Recibo #${x.folio} de ${dinero(x.total)}`] : [`Nueva venta · ${dinero(x.total)}`, `Recibo #${x.folio}`];
    return reg.showNotification(titulo, { body: [lugar, linea].filter(Boolean).join('\n'), icon: 'icons/icon-192.png', badge: 'icons/campana.png', tag: `venta-${x.id}-${x.de || 'varias'}`, lang: 'es', vibrate: [120, 60, 120], data: { jefe: true, ventas: true } });
  }
  function mostrar(reg, negocio, v, pago, telefono, whatsapp = true) {
    const conTel = whatsapp && String(telefono || '').replace(/\D/g, '').length >= 10;
    return reg.showNotification(v.clienteNombre || `Recibo #${v.folio}`, {
      body: `${pago.fecha < hoy() ? 'Pago atrasado' : 'Paga hoy'}: ${dinero(aPagar(v, pago))}\nSaldo: ${dinero(v.saldo)}${whatsapp && v.sucursal ? '\n' + v.sucursal : ''}`,
      icon: conTel ? 'icons/whatsapp.png' : 'icons/icon-192.png', badge: 'icons/campana.png',
      tag: 'pago-' + v.id, lang: 'es', vibrate: [120, 60, 120], requireInteraction: true,
      data: { jefe: whatsapp, wa: conTel ? enlace(negocio, v, pago, telefono) : null },
      actions: conTel ? [{ action: 'wa', title: 'Enviar WhatsApp', icon: 'icons/whatsapp.png' }] : [],
    });
  }

  const p = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  function abrir() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('interactia');
      r.onupgradeneeded = () => r.transaction.abort(); // la app todavía no crea sus datos: no hay nada que avisar
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  /** Muestra una notificación por cada pago pendiente que hoy no se haya avisado en este aparato. */
  async function avisar(reg, repetir = false) {
    const d = await abrir();
    try {
      const leer = (t, id) => { const s = d.transaction(t).objectStore(t); return p(id === undefined ? s.getAll() : s.get(id)); };
      const conf = (await leer('ajustes', 'avisos_conf'))?.valor;
      if (!conf?.activo) return 0;
      const previo = (await leer('ajustes', 'avisos_enviados'))?.valor, ids = previo?.dia === hoy() ? previo.ids : [];
      let n = 0;
      for (const { venta: v, pago } of vencidos(await leer('ventas'), conf.sucursal)) {
        const marca = (conf.persona || '') + ':' + v.id; const ya = ids.includes(marca); if (ya && !repetir) continue;
        const cliente = v.clienteId ? await leer('clientes', v.clienteId) : null;
        await mostrar(reg, conf.negocio, v, pago, cliente?.telefono, conf.whatsapp);
        if (!ya) ids.push(marca); n++;
      }
      if (n) await p(d.transaction('ajustes', 'readwrite').objectStore('ajustes').put({ id: 'avisos_enviados', valor: { dia: hoy(), ids } }));
      return n;
    } finally { d.close(); }
  }
  return { programados, enlaceRecibo, mostrarRecibo, reciboEnviado, mostrarVenta, vencidos, enlace, mostrar, avisar, aPagar, hoy };
})();
