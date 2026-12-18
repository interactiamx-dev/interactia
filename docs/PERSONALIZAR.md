# Cómo cambiar Interactia sin programar

Todo lo que se puede cambiar está en la carpeta **`config`**. Son tres archivos de texto.
Se editan directamente en GitHub (botón del lápiz ✏️ al abrir el archivo) y se guarda con **Commit changes**.

> **Regla de oro**: respeta las comillas `" "`, las comas `,` entre elementos y las llaves `{ }`.
> Una coma de más o de menos hace que la app avise *"No pude leer la configuración"*. Si pasa, deshaz el último cambio.
> Las líneas que empiezan con `_` son notas para ti; no hacen nada.

Después de cambiar un archivo: abre la app con internet, y si no ves el cambio ve a **Ajustes → Actualizar la aplicación**.

## `config/ui.json` — cómo se ve

| Quiero… | Cambio… |
|---|---|
| Otro color principal | `"color_principal": "#1f6feb"` por el color que quieras (código de 6 caracteres) |
| Ocultar una sección | En `menu`, pon `"activo": false` en esa sección |
| Cambiar el orden del menú | Cambia el orden de las líneas de `menu` |
| Cambiar una palabra | En `textos`, agrega por ejemplo `"venta.cobrar": "Pagar"` |
| No ver las existencias en los botones | `"mostrar_existencias": false` |
| Que abra en otra sección | `"inicio": "catalogo"` |

## `config/app.json` — reglas del negocio

- **Impuestos**: `tasa` (16 = 16 %), `modo`: `"incluido"` (el precio ya lo trae) o `"agregado"` (se suma al cobrar). Si no cobras IVA, pon `"activo": false`.
- **Formas de pago**: agrega líneas como `{ "id": "vales", "nombre": "Vales", "da_cambio": false }`.
- **Descuentos rápidos**: `"tipo": "porcentaje"` (valor = %) o `"monto"` (valor = pesos).
- **Tipos de pedido** (comer aquí / llevar / domicilio): cambia `"activo": true`.
- **Motivos de ajuste de inventario**: `"modo"` puede ser `sumar`, `restar` o `fijar`.
- **Datos del negocio** (nombre, teléfono, mensaje del ticket): también se editan en la app, en Ajustes.
- **Moneda**: `codigo` (MXN, USD…) y `locale` (es-MX, es-CO…).

## `config/flujos.json` — pasos y datos extra

- `pedir_cliente`: `true` obliga a elegir cliente antes de cobrar.
- `permitir_descuento`, `permitir_notas_en_linea`, `permitir_cuentas_abiertas`: `true`/`false` para mostrar u ocultar.
- `vender_sin_existencia`: `false` impide vender más de lo que hay en inventario.
- `imprimir_ticket_al_cobrar`: `true` abre la impresión automáticamente.
- **Campos extra**: agrega datos propios a productos o clientes. Ejemplo para una óptica, en `campos_extra → clientes`:

```json
"clientes": [
  { "id": "od", "etiqueta": "Graduación ojo derecho", "tipo": "texto" },
  { "id": "oi", "etiqueta": "Graduación ojo izquierdo", "tipo": "texto" },
  { "id": "ultimo_examen", "etiqueta": "Último examen", "tipo": "fecha" }
]
```

Tipos disponibles: `texto`, `numero`, `area` (texto largo), `si_no`, `fecha`, y `lista` (con `"opciones": ["Armazón", "Lente", "Accesorio"]`).

## `config/ejemplos.json`

Productos y clientes de prueba que se cargan desde Ajustes. Los precios van en pesos.
