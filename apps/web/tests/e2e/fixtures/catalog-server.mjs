// Servidor estático do banco de fixture para os E2E do site (#191): serve o mirror do git
// (`packages/catalog/db/`) em `http://localhost:4399/catalogs/`, que é a base do banco do build dos
// E2E (`PUBLIC_MEDIA_MANIFEST_BASE`, só no passo `E2E build do site` do `ci.yml`). Assim o SSR não lê o R2 nos
// testes. Node puro, sem dependência; só GET e HEAD, só arquivos de dentro do mirror. A única
// exceção é o case inválido do `invalid-case.mjs` (#475), que não existe no mirror.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize, sep } from 'node:path';
import { INVALID_CASE_PATH, invalidCaseDocument, withInvalidCase } from './invalid-case.mjs';

const CATALOG_PORT = 4399;
const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..', 'packages', 'catalog', 'db');
const PREFIX = '/catalogs/';

createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    // `%` malformado: responde em vez de derrubar o servidor no meio da suíte.
    res.writeHead(400).end();
    return;
  }
  if ((req.method !== 'GET' && req.method !== 'HEAD') || !path.startsWith(PREFIX)) {
    res.writeHead(path === '/' ? 200 : 404).end();
    return;
  }
  const documentPath = path.slice(PREFIX.length);
  if (documentPath === INVALID_CASE_PATH) {
    sendJson(res, req.method, JSON.stringify(invalidCaseDocument()));
    return;
  }
  const file = normalize(join(ROOT, documentPath));
  if (!file.startsWith(ROOT + sep)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const raw = await readFile(file);
    const body =
      documentPath === 'db.json'
        ? JSON.stringify(withInvalidCase(JSON.parse(raw.toString('utf8'))))
        : raw;
    res.writeHead(200, {
      'content-type': file.endsWith('.json') ? 'application/json' : 'application/octet-stream',
      'access-control-allow-origin': '*',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(CATALOG_PORT, '127.0.0.1');

function sendJson(res, method, body) {
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(method === 'HEAD' ? undefined : body);
}
