# Cómo cambiar Interactia sin programar

Todo lo que se puede cambiar está en la carpeta **`config`**. Son tres archivos de texto.
Se editan directamente en GitHub (botón del lápiz ✏️ al abrir el archivo) y se guarda con **Commit changes**.

> **Regla de oro**: respeta las comillas `" "`, las comas `,` entre elementos y las llaves `{ }`.
> Una coma de más o de menos hace que la app avise *"No pude leer la configuración"*. Si pasa, deshaz el último cambio.
> Las líneas que empiezan con `_` son notas para ti; no hacen nada.

Después de cambiar un archivo: abre la app con internet, y si no ves el cambio ve a **Configuración → Opciones de la demo → Actualizar la aplicación**.

## `config/ui.json` — cómo se ve

| Quiero… | Cambio… |
|---|---|
| Cambiar un color | En `tema → claro` u `oscuro`, agrega por ejemplo `"principal": "#007D90"`. Nombres: `principal`, `acento`, `fondo`, `papel`, `texto`, `titulo`, `suave`, `borde`, `panel`, `ok`, `aviso`, `peligro` |
| Que abra en oscuro | `"modo": "oscuro"` (o `"auto"` para seguir al equipo). Cada equipo también lo cambia con el botón de arriba |
| Qué ve cada puesto | En `roles → vendedor → menu` pon la lista de secciones, por ejemplo `["venta", "clientes"]` |
| Ocultar una sección | En `menu`, pon `"activo": false` en esa sección |
| Cambiar el orden del menú | Cambia el orden de las líneas de `menu` |
| Cambiar una palabra | En `textos`, agrega por ejemplo `"venta.cobrar": "Pagar"` |
| No ver las existencias en los botones | `"mostrar_existencias": false` |
| Que abra en otra sección | `"inicio": "catalogo"` |

## `config/app.json` — reglas del negocio

- **Impuestos**: `tasa` (16 = 16 %), `modo`: `"incluido"` (el precio ya lo trae) o `"agregado"` (se suma al cobrar). Si no cobras IVA, pon `"activo": false`.
- **Formas de pago y descuentos**: se editan dentro de la app (Configuración → Formas de pago / General). Lo que pongas ahí tiene prioridad sobre este archivo. En el archivo se agregan líneas como `{ "id": "vales", "nombre": "Vales", "da_cambio": false }`.
- **Descuentos rápidos**: `"tipo": "porcentaje"` (valor = %) o `"monto"` (valor = pesos).
- **Tipos de pedido** (comer aquí / llevar / domicilio): cambia `"activo": true`.
- **Motivos de ajuste de inventario**: `"modo"` puede ser `sumar`, `restar` o `fijar`.
- **Proveedores**: las pestañas salen de `proveedores → tipos` (ej. `["Laboratorios", "Distribuidoras"]` o solo `["Proveedores"]`). Los registros se capturan en Configuración → Proveedores.
- **Datos del negocio** (nombre, teléfono, mensaje del ticket): también se editan en la app, en Configuración → General.
- **Moneda**: `codigo` (MXN, USD…) y `locale` (es-MX, es-CO…).

## `config/flujos.json` — pasos y datos extra

- `acceso`: largo del PIN (`largo_pin`), minutos sin usar antes de bloquear (`bloquear_tras_minutos`, 0 = nunca) y espera tras fallar (`intentos_antes_de_esperar`, `segundos_de_espera`).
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

## `config/perfiles/*.json` — artículos de ejemplo por tipo de negocio

Cada tipo de negocio (óptica, salón de eventos, cafetería, taquería, restaurante) tiene su archivo en `config/perfiles/`. El asistente de bienvenida (primer arranque) carga el que elija el cliente. `mxoptica.json` es el perfil propio de MX Óptica: se activa solo en los equipos que ya tenían datos, o abriendo la app con `?perfil=mxoptica`. Lo que sigue explica el formato de esos archivos (antes se llamaba `catalogo_inicial.json`).

Aquí van tus categorías y artículos (precios en pesos). Luego, en la app: **Configuración → Opciones de la demo → Cargar catálogo inicial**.
No duplica lo que ya exista, así que se puede volver a pulsar cada vez que se agreguen artículos al archivo.
Un artículo se escribe así (el campo `_formato_producto` del archivo muestra todos los datos posibles):

```json
{ "nombre": "Armazón clásico", "categoria": "Armazones", "precio": 850, "costo": 300, "sku": "ARM-001", "seguir": true, "existencia": 5 }
```

Todo lo cargado se puede editar después en **Catálogo**.

**Vista del Mostrador** (pantalla de Venta): en `config/ui.json → venta → vista_mostrador` pon `"filas"`, `"cuadros"` o `"todo"`. Cada equipo también puede elegirla en Configuración → General.

## `config/ejemplos.json`

Productos y clientes de prueba que se cargan desde Configuración → Opciones de la demo. Los precios van en pesos.


## Colores y tonos de un artículo (ej. Entintado)
En Catálogo, al editar un artículo marca **Este artículo tiene colores y tonos**. Con **+** agregas colores o tonos, cambias su nombre y subes una foto de la muestra de cada combinación. El precio y el costo son los mismos para todos. Al vender, la app pide el color y el tono y el recibo lo anota (ej. "Entintado · Azul · Tono 2").
En `config/perfiles/mxoptica.json` el campo `variantes` (`colores`, `tonos` y `fotos`) hace lo mismo; las fotos van en la carpeta `muestras/`.
