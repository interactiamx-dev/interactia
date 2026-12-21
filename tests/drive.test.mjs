import test from 'node:test';
import assert from 'node:assert/strict';
import { respaldarArchivo, asegurarCarpeta } from '../js/drive_api.js';

const resp = (cuerpo, status = 200) => ({ ok: status < 400, status, json: async () => cuerpo });

test('crea la carpeta si no existe, sube la copia y borra las más viejas', async () => {
  const llamadas = [];
  const f = async (url, op = {}) => {
    llamadas.push([op.method || 'GET', url, op.body]);
    if (url.includes('/upload/')) return resp({ id: 'arch1', name: 'x.json' });
    if (op.method === 'POST') return resp({ id: 'carpeta1' });
    if (op.method === 'DELETE') return resp({}, 204);
    if (url.includes('mimeType')) return resp({ files: [] });
    return resp({ files: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] });
  };
  const r = await respaldarArchivo({ token: 'T', carpeta: 'Interactia respaldos', nombre: 'x.json', contenido: '{"ok":true}', conservar: 2, f });
  assert.equal(r.carpetaId, 'carpeta1');
  assert.equal(r.archivo.id, 'arch1');
  assert.equal(r.borrados, 2);
  const subida = llamadas.find(([, u]) => u.includes('/upload/'));
  assert.match(subida[2], /"parents":\["carpeta1"\]/);
  assert.match(subida[2], /\{"ok":true\}/);
  assert.deepEqual(llamadas.filter(([m]) => m === 'DELETE').map(([, u]) => u.split('/').pop()), ['c', 'd']);
});

test('reutiliza la carpeta que ya existe', async () => {
  const f = async (url) => resp({ files: [{ id: 'yaexiste', name: 'Interactia respaldos' }] });
  assert.equal(await asegurarCarpeta('T', "Interactia respaldos", f), 'yaexiste');
});

test('si Google rechaza el permiso (401) el error trae el código', async () => {
  const f = async () => resp({}, 401);
  await assert.rejects(() => asegurarCarpeta('T', 'x', f), (e) => e.codigo === 401);
});
