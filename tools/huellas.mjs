// Pone en sw.js la huella de cada archivo de la app:  node tools/huellas.mjs   (hay que correrlo en cada versión)
// Con ella el celular comprueba que bajó todo de la misma versión antes de cambiarse; si no, se queda con la que ya tenía.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const raiz = new URL('../', import.meta.url), sw = new URL('sw.js', raiz);
export function calcular(texto = readFileSync(sw, 'utf8')) {
  const base = [...texto.match(/const BASE = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  return Object.fromEntries(base.map((f) => [f, createHash('sha256').update(readFileSync(new URL(f === './' ? 'index.html' : f, raiz))).digest('hex').slice(0, 12)]));
}
export const guardadas = (texto = readFileSync(sw, 'utf8')) => JSON.parse(texto.match(/const HUELLAS = (\{[^}]*\})/)[1]);
if (process.argv[1] === fileURLToPath(import.meta.url)) { const t = readFileSync(sw, 'utf8'); writeFileSync(sw, t.replace(/const HUELLAS = \{[^}]*\}/, () => 'const HUELLAS = ' + JSON.stringify(calcular(t)))); console.log('Huellas al día'); }
