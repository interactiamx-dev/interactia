# Propuesta de módulos — Interactia v1

Base: el manual de Loyverse POS (diciembre 2026). De ahí tomé lo que sirve a los cinco negocios
(óptica, salón de eventos, cafetería, taquería, restaurante) y dejé fuera lo que es de pago,
de hardware especial o que solo tiene sentido con internet permanente.

## Incluido en la versión 1

| Módulo | Qué hace | Sección del manual |
|---|---|---|
| **Venta** | Cuadrícula de productos, búsqueda, categorías, escáner de código de barras (lector USB), cantidad, venta por peso, nota por producto, descuentos, tipo de pedido (opcional), cuentas abiertas (mesas / pedidos en espera), cobro en efectivo, tarjeta, transferencia o mixto, cambio, ticket imprimible | Cómo hacer ventas · Vender por peso · Descuentos · Tickets abiertos · Tipos de pedido · Dividir pago |
| **Catálogo** | Productos y categorías con color, precio, costo, REF, código de barras, impuesto, "se vende por pieza/peso", precio abierto, campos extra configurables | Artículos y categorías |
| **Inventario** | Existencias, aviso de stock bajo, ajustes con motivo (recepción, merma, conteo), historial de movimientos, valor del inventario | Ajustes de stock · Historial · Valoración |
| **Clientes** | Alta, teléfono, correo, notas, historial de compras y total gastado, campos extra configurables | Registrar clientes · Historial de compras |
| **Reportes** | Ventas brutas, descuentos, reembolsos, netas y utilidad (mismas fórmulas del manual), por método de pago, lo más vendido, lista de recibos con reembolso y cancelación | Resumen de ventas · Cancelar recibos · Reembolsos |
| **Respaldo** | Exportar/restaurar respaldo, exportar a Excel (CSV), recordatorio si pasan días sin respaldar | Exportar datos |
| **Ajustes** | Datos del negocio, datos de ejemplo, actualizar la app, proteger datos | Configurar la tienda |
| **Sin internet** | Todo funciona sin conexión (la app guarda todo en el propio equipo) | Modo offline |

## Para la versión 2 y siguientes

1. **Turnos de caja** (abrir con fondo, entradas/salidas, corte con diferencia).
2. **Empleados y PIN** con permisos (cajero, gerente, dueño).
3. **Modos por tipo de negocio**: cada uno es un archivo de configuración.
   - Taquería / restaurante: mesas, comanda a cocina, modificadores ("sin cebolla"), propinas, dividir cuenta.
   - Cafetería: modificadores y tamaños (variantes), venta rápida.
   - Óptica: ficha de graduación del cliente, trabajos en proceso (laboratorio), anticipos y saldo.
   - Salón de eventos: agenda, cotizaciones, anticipos y pagos parciales.
4. Reembolso parcial, variantes de producto, productos compuestos (receta), órdenes de compra a proveedores.
5. Respaldo automático a Google Drive, sincronizar varios equipos, impresoras Bluetooth, cámara como escáner.

## Decisiones de diseño

- **Sin instalar nada**: solo archivos HTML/CSS/JS. Se publica gratis en GitHub Pages.
- **Datos en el equipo** (IndexedDB), no en un servidor: sin internet no se pierde nada y no hay mensualidad.
  A cambio, **cada equipo tiene sus propios datos** y el respaldo es responsabilidad del dueño (por eso el aviso).
- **Dinero en centavos** internamente, para que nunca haya errores de redondeo.
- **Interfaz y reglas en archivos de configuración** (`config/*.json`), explicados en `docs/PERSONALIZAR.md`.
