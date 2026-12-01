// Servidor estático do banco de fixture para os E2E do site (#191): serve o mirror do git
// (`packages/catalog/db/`) em `http://localhost:4399/catalogs/`, que é a base do banco do build dos
// E2E (`PUBLIC_MEDIA_MANIFEST_BASE`, só no passo `E2E build do site` do `ci.yml`). Assim o SSR não lê o R2 nos
// testes. Node puro, sem dependência; só GET e HEAD, só arquivos de dentro do mirror. As exceções são
// o case inválido do `invalid-case.mjs` (#475), que não existe no mirror, e a troca dos contatos do
// `site.json` do `contact-links.mjs` (#627), que só o projeto `contato-variants` liga e desliga, e as
// cópias menores do `media-copies.mjs` (#696), que só o projeto `media-copies` liga e desliga.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize, sep } from 'node:path';
import {
  CONTACT_LINKS_PATH,
  contactWithLinks,
  contactWithSiteLabels,
  INSTAGRAM_FIELDS,
  MAX_CONTACT_LINKS,
  MAX_SITE_LABEL_LENGTH,
  MIN_CONTACT_LINKS,
} from './contact-links.mjs';
import { INVALID_CASE_PATH, invalidCaseDocument, withInvalidCase } from './invalid-case.mjs';
import { MEDIA_COPIES_PATH, withMediaCopies } from './media-copies.mjs';

const CATALOG_PORT = 4399;
const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..', 'packages', 'catalog', 'db');
const PREFIX = '/catalogs/';

/**
 * Troca dos contatos do `site.json` (#627): a quantidade de links e, se houver, o rótulo de todos os
 * sites e os Instagrams preenchidos (#630); `null` = o fixture.
 */
let contactLinks = null;

/** Cópias menores nos manifestos do Acervo e das colagens (#696); `false` = o fixture. */
let mediaCopies = false;

/** As trocas do fixture, pelo caminho que as liga e desliga. */
const SWITCHES = new Map([
  [CONTACT_LINKS_PATH, switchContactLinks],
  [MEDIA_COPIES_PATH, switchMediaCopies],
]);

createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    // `%` malformado: responde em vez de derrubar o servidor no meio da suíte.
    res.writeHead(400).end();
    return;
  }
  if (req.method === 'GET' && SWITCHES.has(path)) {
    SWITCHES.get(path)(new URL(req.url ?? '/', 'http://localhost').searchParams, res);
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

/** Os manifestos que ganham cópias menores (#696). */
const COPIED_MANIFESTS = ['archive.manifest.json', 'colagens.manifest.json'];

/**
 * O arquivo do mirror como sai: o `db.json` com o case inválido, o `site.json` com a troca ativa e
 * os manifestos com as cópias menores, se ligadas.
 */
function documentBody(documentPath, raw) {
  if (documentPath === 'db.json') {
    return JSON.stringify(withInvalidCase(JSON.parse(raw.toString('utf8'))));
  }
  if (documentPath === 'site.json' && contactLinks !== null) {
    return JSON.stringify(withContacts(JSON.parse(raw.toString('utf8')), contactLinks));
  }
  if (mediaCopies && COPIED_MANIFESTS.includes(documentPath)) {
    return JSON.stringify(withMediaCopies(JSON.parse(raw.toString('utf8'))));
  }
  return raw;
}

/**
 * `?links=N` liga a troca dos contatos; `&siteLabel=…` põe esse rótulo em todos os sites, e
 * `&instagrams=instagram,archiveInstagram…` (só com `siteLabel`) preenche esses Instagrams. Sem
 * `links`, volta ao fixture.
 */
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
  const siteLabel = params.get('siteLabel');
  if (siteLabel !== null && !(siteLabel.trim() && siteLabel.length <= MAX_SITE_LABEL_LENGTH)) {
    res.writeHead(400).end();
    return;
  }
  const instagrams = params.get('instagrams')?.split(',').filter(Boolean) ?? [];
  const known = instagrams.every((field) => INSTAGRAM_FIELDS.includes(field));
  if (
    !known ||
    new Set(instagrams).size !== instagrams.length ||
    (instagrams.length > 0 && siteLabel === null) ||
    count - 1 - instagrams.length < 0
  ) {
    res.writeHead(400).end();
    return;
  }
  contactLinks = { count, siteLabel, instagrams };
  res.writeHead(204).end();
}

/** `?on=1` liga as cópias menores; qualquer outro valor volta ao fixture. */
function switchMediaCopies(params, res) {
  mediaCopies = params.get('on') === '1';
  res.writeHead(204).end();
}

function withContacts(site, { count, siteLabel, instagrams }) {
  const contact =
    siteLabel === null
      ? contactWithLinks(site.contact, count)
      : contactWithSiteLabels(site.contact, count, siteLabel, instagrams);
  return { ...site, contact };
}

function sendJson(res, method, body) {
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(method === 'HEAD' ? undefined : body);
}
