// Servidor estático do banco de fixture para os E2E do site (#191): serve o mirror do git
// (`packages/catalog/db/`) em `http://localhost:4399/catalogs/`, que é a base do banco do build dos
// E2E (`PUBLIC_MEDIA_MANIFEST_BASE`, só no passo `E2E build do site` do `ci.yml`). Assim o SSR não lê o R2 nos
// testes. Node puro, sem dependência; só GET e HEAD, só arquivos de dentro do mirror. As exceções são
// o case inválido do `invalid-case.mjs` (#475), que não existe no mirror, e a troca dos contatos do
// `site.json` do `contact-links.mjs` (#627), que só o projeto `contato-variants` liga e desliga.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize, sep } from 'node:path';
import {
  CONTACT_LINKS_PATH,
  contactWithLinks,
  MAX_CONTACT_LINKS,
  MIN_CONTACT_LINKS,
} from './contact-links.mjs';
import { INVALID_CASE_PATH, invalidCaseDocument, withInvalidCase } from './invalid-case.mjs';

const CATALOG_PORT = 4399;
const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..', 'packages', 'catalog', 'db');
const PREFIX = '/catalogs/';

/** Quantidade de links da troca dos contatos do `site.json` (#627); `null` = o fixture. */
let contactLinks = null;

createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    // `%` malformado: responde em vez de derrubar o servidor no meio da suíte.
    res.writeHead(400).end();
    return;
  }
  if (req.method === 'GET' && path === CONTACT_LINKS_PATH) {
    switchContactLinks(new URL(req.url ?? '/', 'http://localhost').searchParams, res);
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
    const body = documentBody(documentPath, raw);
    res.writeHead(200, {
      'content-type': file.endsWith('.json') ? 'application/json' : 'application/octet-stream',
      'access-control-allow-origin': '*',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(CATALOG_PORT, '127.0.0.1');

/** O arquivo do mirror como sai: o `db.json` com o case inválido, o `site.json` com a troca ativa. */
function documentBody(documentPath, raw) {
  if (documentPath === 'db.json') {
    return JSON.stringify(withInvalidCase(JSON.parse(raw.toString('utf8'))));
  }
  if (documentPath === 'site.json' && contactLinks !== null) {
    return JSON.stringify(withContacts(JSON.parse(raw.toString('utf8')), contactLinks));
  }
  return raw;
}

/** `?links=N` liga a troca dos contatos; sem `links`, volta ao fixture. */
function switchContactLinks(params, res) {
  if (!params.has('links')) {
    contactLinks = null;
    res.writeHead(204).end();
    return;
  }
  const count = Number(params.get('links'));
  if (!(Number.isInteger(count) && count >= MIN_CONTACT_LINKS && count <= MAX_CONTACT_LINKS)) {
    res.writeHead(400).end();
    return;
  }
  contactLinks = count;
  res.writeHead(204).end();
}

function withContacts(site, count) {
  return { ...site, contact: contactWithLinks(site.contact, count) };
}

function sendJson(res, method, body) {
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(method === 'HEAD' ? undefined : body);
}
