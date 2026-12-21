# Copia automática en Google Drive

La app guarda sola una copia de tus datos en **tu** Google Drive. Conserva las últimas 30 y borra las más viejas.

## Qué necesitas (una sola vez, unos 10 minutos)

1. Entra a <https://console.cloud.google.com> con tu cuenta de Google y crea un proyecto llamado "Interactia".
2. **APIs y servicios → Biblioteca →** busca **Google Drive API → Habilitar**.
3. **APIs y servicios → Pantalla de consentimiento de OAuth →** tipo **Externo**, nombre "Interactia", tu correo. Al final toca **Publicar la app** (así no caduca a los 7 días).
4. **Credenciales → Crear credenciales → ID de cliente de OAuth → Aplicación web.** En **Orígenes autorizados de JavaScript** agrega cada dirección donde uses la app:
   - `https://interactiamx-dev.github.io`
   - `https://interactia.app` (cuando la tengas)
5. Copia el **ID de cliente** (termina en `.apps.googleusercontent.com`).
6. En la app: **Configuración → Respaldo → Copia automática en Google Drive**, pega el ID y toca **Conectar con Google Drive**. Elige tu cuenta y acepta.

El ID de cliente **no es una contraseña**: puede verse en el código sin riesgo. Nunca pegues aquí una "clave secreta".

## Cómo funciona

- Permiso: solo `drive.file`. La app únicamente ve los archivos que ella crea (la carpeta "Interactia respaldos - Nombre del negocio"). No puede leer el resto de tu Drive.
- Cuándo guarda: al abrir la app, al volver el internet y cada 30 minutos, si pasaron más de 6 horas desde la última copia.
- Google da permisos de una hora. Casi siempre la app los renueva sola; si Google pide un toque, sale el aviso **"☁️ Toca para guardar la copia de hoy en tu Drive"** con un botón.
- Sin internet no pasa nada: la copia se hace al volver la conexión.

## Para vender la app a otros negocios

Cada cliente usa **su propia cuenta de Google**: la copia queda en el Drive del cliente, no en el tuyo. El mismo ID de cliente de tu proyecto sirve para todos.

## Recuperar una copia

Descarga el archivo `.json` desde Drive y úsalo en **Configuración → Respaldo → Restaurar respaldo**.

## Ajustes opcionales (`config/app.json → respaldo`)

- `drive_client_id`: si lo escribes ahí, ya no se pide en pantalla.
- `drive_cada_horas`: cada cuántas horas guardar (6).
- `drive_conservar`: cuántas copias conservar (30).
