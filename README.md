# Interactia

Punto de venta (POS) para **óptica, salón de eventos, cafetería, taquería y restaurante**.
Funciona en computadora, celular y tablet, **y sin internet** (PWA). Inspirado en el manual de Loyverse POS.

**Versión 0.2** — Venta · Catálogo · Inventario · Clientes · Reportes · Respaldo · Acceso por PIN y roles · Modo claro/oscuro.

## Para empezar

| Quiero… | Lee |
|---|---|
| Usarla / publicarla / respaldar | [docs/GUIA_PASO_A_PASO.md](docs/GUIA_PASO_A_PASO.md) |
| Cambiar colores, menú, impuestos, pasos de venta | [docs/PERSONALIZAR.md](docs/PERSONALIZAR.md) |
| Ver qué incluye y qué sigue | [docs/PROPUESTA_MODULOS.md](docs/PROPUESTA_MODULOS.md) |

```bash
node tools/servir.mjs     # abre http://localhost:8080
npm test                  # pruebas de cálculos
npm run test:e2e          # recorrido completo en navegador (requiere playwright)
```

## Estructura

```
index.html, manifest.webmanifest, sw.js   La aplicación y el modo sin internet
config/        app.json, ui.json, flujos.json, ejemplos.json   ← lo que se personaliza
js/            calc.js (cálculos), db.js (datos), servicios.js, views/ (pantallas)
docs/          Guías en español
tests/         Pruebas automáticas
```

Sin dependencias, sin compilar: son archivos que el navegador abre tal cual.
