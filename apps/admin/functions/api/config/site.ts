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
} from '../../lib/parse-catalog';

/** Reads and writes `catalogs/site.json` — SEO defaults and the About copy. */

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
    const config = parseSiteConfig(await context.request.json());
    // Cores do menu (#748): o schema já exige hex de 6 algarismos; o contraste mínimo com a letra
    // fica fora dele (um `site.json` fora dele derrubaria o site, #475), e é barrado aqui na escrita,
    // como na tela.
    const lowContrast = lowContrastSiteColor(config.colors);
    if (lowContrast) {
      return json(
        {
          error: `A cor de “${SITE_COLOR_LABELS[lowContrast]}” tem contraste abaixo de 4,5:1 com a letra preta.`,
        },
        400
      );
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
