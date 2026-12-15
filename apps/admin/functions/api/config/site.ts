import { ABOUT_CLIENTS_MAX } from '@gabi/catalog';
import { CLIENTS_LIMIT_MESSAGE, siteLayoutBlocker } from '../../../src/lib/site-layout-limits';
import {
  type Env,
  errorMessage,
  getBucket,
  json,
  R2_BINDING_MISSING_ERROR,
} from '../../lib/bucket';
import {
  putDocumentIfUnchanged,
  readBaseVersion,
  STALE_DOCUMENT_ERROR,
} from '../../lib/document-version';
import {
  DB_DOCUMENT,
  dbObjectKey,
  lowContrastSiteColor,
  parseSiteConfig,
  SITE_COLOR_LABELS,
  sparklesError,
} from '../../lib/parse-catalog';

/** Reads and writes `catalogs/site.json` — SEO defaults, the About copy, colors and sparkles. */

export async function onRequestGet(context: { env: Env }): Promise<Response> {
  const bucket = getBucket(context.env);
  if (!bucket) {
    return json({ error: R2_BINDING_MISSING_ERROR }, 503);
  }

  const object = await bucket.get(dbObjectKey(DB_DOCUMENT.site));
  if (!object) {
    return json({ error: 'Configuração ainda não publicada no bucket.' }, 404);
  }

  try {
    // Devolve o documento como está no R2: a versão que a tela calcula (#93)
    // precisa bater com a da Function, e o parse descarta chaves que não conhece.
    const raw: unknown = JSON.parse(await object.text());
    parseSiteConfig(raw);
    return json(raw);
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}

/** Como `PUT /api/catalogs/:name`: com `x-base-version`, grava só se o R2 não mudou (#93). */
export async function onRequestPut(context: { request: Request; env: Env }): Promise<Response> {
  try {
    const body: unknown = await context.request.json();
    // Clientes acima do limite (#625): o schema também os recusa, mas com a mensagem crua do Zod;
    // aqui a aba antiga do admin recebe a mesma frase da tela.
    const clients = (body as { about?: { clients?: unknown } } | null)?.about?.clients;
    if (Array.isArray(clients) && clients.length > ABOUT_CLIENTS_MAX) {
      return json({ error: CLIENTS_LIMIT_MESSAGE }, 400);
    }
    const config = parseSiteConfig(body);
    // Cores do menu (#748): o schema já exige hex de 6 algarismos; o contraste mínimo com a letra
    // fica fora dele (um `site.json` fora dele derrubaria o site, #475), e é barrado aqui na escrita,
    // como na tela. Brilhinhos (#770): na leitura, um valor inválido vira o padrão sem derrubar o
    // site; na escrita, é recusado aqui (o parse o descartaria em silêncio). Os dois problemas saem
    // juntos, para um PUT com os dois mostrar os dois. Os limites de layout (#636: clientes, contatos
    // e rótulos) são a mesma checagem que a tela faz antes do save, para uma aba antiga do admin não
    // gravar fora do layout; também fora do schema de leitura (#475), menos o máximo de clientes,
    // que o schema impõe desde a #625 (conferido acima, antes do parse).
    const lowContrast = lowContrastSiteColor(config.colors);
    const sparkles = (body as { sparkles?: unknown }).sparkles;
    const problems = [
      lowContrast &&
        `A cor de “${SITE_COLOR_LABELS[lowContrast]}” tem contraste abaixo de 4,5:1 com a letra preta.`,
      sparkles === undefined ? null : sparklesError(sparkles),
      siteLayoutBlocker(config),
    ].filter(Boolean);
    if (problems.length > 0) {
      return json({ error: problems.join(' ') }, 400);
    }
    const key = dbObjectKey(DB_DOCUMENT.site);
    const bucket = getBucket(context.env);
    if (!bucket) {
      return json({ error: R2_BINDING_MISSING_ERROR }, 503);
    }

    const version = await putDocumentIfUnchanged(
      bucket,
      key,
      config,
      readBaseVersion(context.request)
    );
    if (version === null) {
      return json({ error: STALE_DOCUMENT_ERROR }, 409);
    }
    return json({ success: true, key, version });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 400);
  }
}
