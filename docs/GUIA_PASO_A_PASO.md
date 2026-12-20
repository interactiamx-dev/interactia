# Guía paso a paso (sin tecnicismos)

## 1. Probarla en tu computadora (2 minutos)

Necesitas tener **Node.js** instalado (nodejs.org, botón verde "LTS"). Luego, dentro de la carpeta del proyecto:

```bash
node tools/servir.mjs
```

Abre en el navegador **http://localhost:8080**. Para cerrar el programa, presiona `Ctrl + C`.

## 2. Ponerla en internet gratis (para usarla en celular y tablet)

1. En GitHub, entra al repositorio `interactia`.
2. Une la rama de trabajo con `main` (botón **Pull request → Merge**).
3. Ve a **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Espera 1–2 minutos. En **Actions** verás "Publicar Interactia" en verde; la dirección aparece en Settings → Pages
   (algo como `https://interactiamx-dev.github.io/interactia/`).

## 3. Instalarla como aplicación

- **Celular Android**: abre la dirección en Chrome → menú ⋮ → **Instalar aplicación**.
- **iPhone / iPad**: abre en Safari → botón Compartir → **Agregar a pantalla de inicio**.
- **Computadora**: en Chrome, icono de instalar a la derecha de la barra de direcciones.

La primera vez que abras la app **hazlo con internet**, para que se guarde. Desde ahí funciona sin conexión.

## 4. Primeros pasos dentro de la app

El menú ☰ (arriba a la izquierda) lleva a Venta, Catálogo, Inventario, Clientes, Reportes y Configuración. En **Catálogo** arrastra el asa ⠿ para ordenar las categorías, y usa los iconos para ver sus artículos, editar, copiar o retirar.


1. **Configuración → General**: pon el nombre, teléfono y mensaje del ticket.
2. **Configuración → Opciones de la demo → Cargar datos de ejemplo** (opcional): para practicar. Luego los borras desde Catálogo.
3. **Catálogo → Nuevo producto**: nombre, precio, y si quieres control de existencias márcalo.
4. **Venta**: toca productos, **Cobrar**, elige cómo pagó el cliente.
5. **Reportes**: ventas del día, por forma de pago y lo más vendido.

## 5. Personal y PIN (opcional)

1. **Configuración → Empleados → Crear mi PIN de dueño**. Escribe tu nombre y un PIN de 4 números.
2. **Anota el código de recuperación** que aparece (una sola vez). Es lo único que sirve si olvidas tu PIN.
3. Agrega a tu personal con **+ Agregar persona** (puesto: Vendedor o Dueño). Cada quien necesita un PIN distinto.
4. Desde ese momento la app pide PIN al abrir, y tras 10 minutos sin usarla. El botón con tu nombre (arriba a la derecha) bloquea al instante.
5. El Vendedor solo ve Venta, Clientes y Reportes. El Dueño ve todo.

El PIN es un candado de **este equipo**: evita que cualquiera venda o vea reportes, pero no es una cuenta en internet.

## 6. Respaldar tu información (¡importante!)

Tus datos están **solo en el equipo donde vendes**. Si se pierde el equipo o se borra el navegador, se pierden.

1. **Configuración → Respaldo → Exportar respaldo**. Se descarga un archivo `interactia-respaldo-FECHA.json`.
2. Súbelo a tu Google Drive, carpeta **Interactia POS / 03_Respaldos_de_datos**.
3. Hazlo al cerrar el día. La app te avisa si pasan 7 días.

Para recuperar: **Configuración → Respaldo → Restaurar respaldo** y elige el archivo.

## 7. Si algo no funciona

| Pasa esto | Haz esto |
|---|---|
| "No pude leer la configuración" | Se te pasó una coma o comilla en `config/`. Deshaz el último cambio. |
| Cambié la configuración y no se ve | Configuración → Opciones de la demo → Actualizar la aplicación |
| Quiero empezar de cero | Exporta respaldo primero. Luego, en el navegador, borra los datos del sitio. |
| La impresión sale muy grande | En el cuadro de imprimir elige tu impresora de tickets y papel de 80 mm (o 58 mm) |


## Publicar sin estar en la laptop (unión autorizada)
Cuando me dices "autorizo", le pongo la etiqueta `autorizado` al PR. GitHub corre las pruebas y, si pasan, une el PR y publica la página solo. Solo funciona con PRs de mi rama `claude/…`. Sin tu "autorizo" no pongo la etiqueta y no se une nada. Archivo: `.github/workflows/unir-autorizado.yml`.


## Si olvidas tu PIN de dueño

Hay tres caminos, del más fácil al último recurso:
1. **Pregunta secreta:** en la pantalla del PIN toca "¿Olvidé mi PIN?" → "No tengo el código: usar mi pregunta secreta". Se configura en Configuración → Empleados → Pregunta secreta.
2. **Código de recuperación:** el que se mostró al crear tu PIN.
3. **Otra persona con puesto Dueño:** entra y te cambia el PIN en Configuración → Empleados.


## Dar Interactia a un cliente nuevo

1. El cliente abre la dirección de la app en su equipo (vacío, sin nada tuyo).
2. Le sale **Bienvenido a Interactia**: escribe el nombre de su negocio, elige el tipo (óptica, salón de eventos, cafetería, taquería, restaurante u otro) y, si quiere, sube su logotipo.
3. Se cargan artículos de ejemplo de su tipo, que puede cambiar o borrar en Configuración → Catálogo.
4. Cuando termine de probar: Configuración → Opciones de la demo → **Borrar pruebas y empezar**.

Tus datos de MX Óptica no se ven: cada equipo y cada dirección guardan sus datos aparte.
