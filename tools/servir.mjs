// Servidor local mínimo para probar sin instalar nada:  node tools/servir.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(fileURLToPath(import.meta.url), '..', '..');
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };
const puerto = Number(process.env.PORT) || 8080;

export function servir(p = puerto) {
  const s = http.createServer(async (req, res) => {
    let ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (ruta.endsWith('/')) ruta += 'index.html';
    const archivo = normalize(join(raiz, ruta));
    if (!archivo.startsWith(raiz)) { res.writeHead(403).end(); return; }
    try {
      const datos = await readFile(archivo);
      res.writeHead(200, { 'Content-Type': (tipos[extname(archivo)] || 'application/octet-stream') + '; charset=utf-8', 'Cache-Control': 'no-cache' }).end(datos);
    } catch { res.writeHead(404).end('No encontrado'); }
  });
  return new Promise((ok) => s.listen(p, () => ok(s)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { await servir(); console.log(`Interactia en http://localhost:${puerto}`); }
