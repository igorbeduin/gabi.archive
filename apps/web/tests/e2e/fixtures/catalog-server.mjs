// Servidor estático do banco de fixture para os E2E do site (#191): serve o mirror do git
// (`packages/catalog/db/`) em `http://localhost:4399/catalogs/`, que é a base do banco do build dos
// E2E (`PUBLIC_MEDIA_MANIFEST_BASE`, só no passo `E2E build do site` do `ci.yml`). Assim o SSR não lê o R2 nos
// testes. Node puro, sem dependência; só GET e HEAD, só arquivos de dentro do mirror. As exceções são
// o case inválido do `invalid-case.mjs` (#475), que não existe no mirror, e a troca dos contatos do
// `site.json` do `contact-links.mjs` (#627), que só o projeto `contato-variants` liga e desliga, e o
// documento inválido do `invalid-document.mjs` (#742), que só o projeto `db-invalid-pages` liga, e
// as cores do `site-colors.mjs` (#748), que só o projeto `site-colors` liga, e os brilhinhos do
// `site-sparkles.mjs` (#770), que só o projeto `site-sparkles` liga, e as cópias menores do
// `media-copies.mjs` (#696), que só o projeto `media-copies` liga, o vídeo no Acervo do
// `archive-video.mjs` (#814), que só o projeto `archive-video` liga, e o Acervo real do
// `live-archive.mjs` (#821), que só o projeto `r2-archive` liga.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize, sep } from 'node:path';
import { ARCHIVE_VIDEO_PATH, withArchiveVideo } from './archive-video.mjs';
import {
  CONTACT_EMAIL_PATTERN,
  CONTACT_LABELS,
  CONTACT_LINKS_PATH,
  contactWithLinks,
  contactWithSiteLabels,
  INSTAGRAM_FIELDS,
  MAX_CONTACT_LINKS,
  MAX_SITE_LABEL_LENGTH,
  MIN_CONTACT_LINKS,
} from './contact-links.mjs';
import { INVALID_CASE_PATH, invalidCaseDocument, withInvalidCase } from './invalid-case.mjs';
import {
  INVALID_DOCUMENT_FIELDS,
  INVALID_DOCUMENT_PATH,
  invalidDocument,
} from './invalid-document.mjs';
import { fetchLiveArchive, LIVE_ARCHIVE_PATH } from './live-archive.mjs';
import { MEDIA_COPIES_PATH, withMediaCopies } from './media-copies.mjs';
import { SITE_COLORS_PATH, withSiteColors } from './site-colors.mjs';
import { SITE_SPARKLES_PATH, withSiteSparkles } from './site-sparkles.mjs';

const CATALOG_PORT = 4399;
const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..', 'packages', 'catalog', 'db');
const PREFIX = '/catalogs/';

/**
 * Troca dos contatos do `site.json` (#627): a quantidade de links e, se houver, o rótulo de todos os
 * sites e os Instagrams preenchidos (#630); `null` = o fixture.
 */
let contactLinks = null;

/** Documento servido inválido (#742, `invalid-document.mjs`); `null` = nenhum. */
let invalidDocumentPath = null;

/** Cores do teste no `site.json` (#748, `site-colors.mjs`). */
let siteColors = false;

/** Brilhinhos do teste no `site.json` (#770, `site-sparkles.mjs`): `null`, `'on'` ou `'invalid'`. */
let siteSparkles = null;

/** Cópias menores nos manifestos do Acervo e das colagens (#696, `media-copies.mjs`). */
let mediaCopies = false;

/** Vídeo na primeira peça do Acervo (#814, `archive-video.mjs`). */
let archiveVideo = false;

/**
 * O `archive.manifest.json` real do bucket (#821, `live-archive.mjs`), baixado quando a troca liga;
 * `null` = o fixture.
 */
let liveArchive = null;

/**
 * Conta os pedidos da troca do Acervo real: um download que termina depois de um `off` (ou de outro
 * `on`) não grava nada. Sem isto, o download de um teste que estourou o prazo religaria a troca depois
 * do `afterEach`.
 */
let liveArchiveSwitches = 0;

/** Os manifestos que ganham cópias menores (#696). */
const COPIED_MANIFESTS = ['archive.manifest.json', 'colagens.manifest.json'];

/** Trocas do fixture que as specs em série ligam e desligam (#627, #742). */
const FIXTURE_SWITCHES = new Map([
  [CONTACT_LINKS_PATH, switchContactLinks],
  [INVALID_DOCUMENT_PATH, switchInvalidDocument],
  [SITE_COLORS_PATH, switchSiteColors],
  [SITE_SPARKLES_PATH, switchSiteSparkles],
  [MEDIA_COPIES_PATH, switchMediaCopies],
  [ARCHIVE_VIDEO_PATH, switchArchiveVideo],
  [LIVE_ARCHIVE_PATH, switchLiveArchive],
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
  const switchFixture = req.method === 'GET' ? FIXTURE_SWITCHES.get(path) : undefined;
  if (switchFixture) {
    switchFixture(new URL(req.url ?? '/', 'http://localhost').searchParams, res);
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

/**
 * O arquivo do mirror como sai: o `db.json` com o case inválido, o `site.json` com a troca ativa,
 * o documento inválido da vez (#742) estragado, os manifestos com as cópias menores, se ligadas
 * (#696), o do Acervo com o vídeo (#814), e o Acervo real no lugar do fixture, se ligado (#821).
 */
function documentBody(documentPath, raw) {
  if (documentPath === 'archive.manifest.json' && (liveArchive !== null || archiveVideo)) {
    return archiveManifestBody(raw);
  }
  if (documentPath === invalidDocumentPath) {
    return JSON.stringify(invalidDocument(documentPath, JSON.parse(raw.toString('utf8'))));
  }
  if (documentPath === 'db.json') {
    return JSON.stringify(withInvalidCase(JSON.parse(raw.toString('utf8'))));
  }
  if (documentPath === 'site.json' && (contactLinks !== null || siteColors || siteSparkles)) {
    return siteBody(raw);
  }
  if (mediaCopies && COPIED_MANIFESTS.includes(documentPath)) {
    return JSON.stringify(withMediaCopies(JSON.parse(raw.toString('utf8'))));
  }
  return raw;
}

/** O `site.json` com as trocas ligadas: contatos (#627), brilhinhos (#770) e cores (#748). */
function siteBody(raw) {
  let site = JSON.parse(raw.toString('utf8'));
  if (contactLinks !== null) {
    site = withContacts(site, contactLinks);
  }
  if (siteSparkles) {
    site = withSiteSparkles(site, siteSparkles);
  }
  return JSON.stringify(siteColors ? withSiteColors(site) : site);
}

/**
 * O manifesto do Acervo com uma troca ligada: o real do bucket (#821) ou o do fixture com o vídeo na
 * primeira peça (#814). As cópias menores (#696) não se somam a estas: cada projeto liga a sua sozinho.
 */
function archiveManifestBody(raw) {
  if (liveArchive !== null) {
    return liveArchive;
  }
  return JSON.stringify(withArchiveVideo(JSON.parse(raw.toString('utf8'))));
}

/**
 * `?links=N` liga a troca dos contatos; `&siteLabel=…` põe esse rótulo em todos os sites, e
 * `&instagrams=instagram,archiveInstagram…` (só com `siteLabel`) preenche esses Instagrams;
 * `&labels=1` põe os rótulos do admin de `CONTACT_LABELS` (#714), ou, com `siteLabel`, o próprio
 * `siteLabel` no e-mail e nos Instagrams; `&email=…` troca o endereço (#776, o mesmo formato que o
 * schema aceita). Sem `links`, volta ao fixture.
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
  const labels = params.get('labels');
  if (labels !== null && labels !== '1') {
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
  const email = params.get('email');
  if (email !== null && !CONTACT_EMAIL_PATTERN.test(email)) {
    res.writeHead(400).end();
    return;
  }
  contactLinks = { count, siteLabel, instagrams, labels: labels === '1', email };
  res.writeHead(204).end();
}

/** `?document=<um dos INVALID_DOCUMENT_FIELDS>` liga a troca; sem `document`, volta ao fixture. */
function switchInvalidDocument(params, res) {
  const documentPath = params.get('document');
  if (documentPath !== null && !Object.hasOwn(INVALID_DOCUMENT_FIELDS, documentPath)) {
    res.writeHead(400).end();
    return;
  }
  invalidDocumentPath = documentPath;
  res.writeHead(204).end();
}

/** `?on=1` liga as cores do teste no `site.json`; sem `on`, volta ao fixture. */
function switchSiteColors(params, res) {
  const on = params.get('on');
  if (on !== null && on !== '1') {
    res.writeHead(400).end();
    return;
  }
  siteColors = on === '1';
  res.writeHead(204).end();
}

/** `?on=1` liga os brilhinhos do teste, `?on=invalid` os fora da regra; sem `on`, o fixture. */
function switchSiteSparkles(params, res) {
  const on = params.get('on');
  if (on !== null && on !== '1' && on !== 'invalid') {
    res.writeHead(400).end();
    return;
  }
  siteSparkles = on === null ? null : on === '1' ? 'on' : 'invalid';
  res.writeHead(204).end();
}

/** `?on=1` liga as cópias menores nos manifestos; sem `on`, volta ao fixture. */
function switchMediaCopies(params, res) {
  const on = params.get('on');
  if (on !== null && on !== '1') {
    res.writeHead(400).end();
    return;
  }
  mediaCopies = on === '1';
  res.writeHead(204).end();
}

/** `?on=1` liga o vídeo na primeira peça do Acervo; sem `on`, volta ao fixture. */
function switchArchiveVideo(params, res) {
  const on = params.get('on');
  if (on !== null && on !== '1') {
    res.writeHead(400).end();
    return;
  }
  archiveVideo = on === '1';
  res.writeHead(204).end();
}

/**
 * `?on=1` baixa o manifesto real do Acervo e passa a servi-lo (204; 502 se o bucket não responde);
 * sem `on`, volta ao fixture. O download é na troca, não a cada página: o teste vê um Acervo só.
 */
async function switchLiveArchive(params, res) {
  const on = params.get('on');
  if (on !== null && on !== '1') {
    res.writeHead(400).end();
    return;
  }
  const switchId = ++liveArchiveSwitches;
  liveArchive = null;
  if (on === null) {
    res.writeHead(204).end();
    return;
  }
  try {
    const manifest = JSON.stringify(await fetchLiveArchive());
    if (switchId !== liveArchiveSwitches) {
      res
        .writeHead(409, { 'content-type': 'text/plain' })
        .end('troca do Acervo real mudou no meio');
      return;
    }
    liveArchive = manifest;
    res.writeHead(204).end();
  } catch (error) {
    res.writeHead(502, { 'content-type': 'text/plain' }).end(String(error));
  }
}

function withContacts(site, { count, siteLabel, instagrams, labels, email }) {
  const address = email === null ? {} : { email };
  if (siteLabel !== null) {
    return {
      ...site,
      contact: {
        ...contactWithSiteLabels(site.contact, count, siteLabel, instagrams, labels),
        ...address,
      },
    };
  }
  const contact = { ...contactWithLinks(site.contact, count), ...address };
  return { ...site, contact: labels ? { ...contact, ...CONTACT_LABELS } : contact };
}

function sendJson(res, method, body) {
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(method === 'HEAD' ? undefined : body);
}
