import {
  type Env,
  errorMessage,
  getBucket,
  json,
  R2_BINDING_MISSING_ERROR,
} from '../../lib/bucket';
import {
  deleteDocumentIfUnchanged,
  putDocumentIfUnchanged,
  readBaseVersion,
  STALE_DOCUMENT_ERROR,
} from '../../lib/document-version';
import {
  DB_DOCUMENT,
  dbObjectKey,
  isProjectSlug,
  parseShowcaseCase,
} from '../../lib/parse-catalog';
import { isSafeR2ObjectKey } from '../../lib/safe-r2-key';

/**
 * Apaga o case só na versão que a aba carregou (#590): sem o header da versão
 * base o pedido é recusado (falha fechada), e uma versão que não bate é 409.
 */
export async function onRequestDelete(context: {
  request: Request;
  env: Env;
  params: { slug?: string };
}): Promise<Response> {
  const slug = context.params.slug || '';
  if (!isProjectSlug(slug)) {
    return json({ error: 'Slug inválido.' }, 400);
  }
  const base = readBaseVersion(context.request);
  if (base === undefined) {
    return json({ error: 'Falta a versão base do case (x-base-version).' }, 428);
  }

  const key = dbObjectKey(DB_DOCUMENT.showcase(slug));
  const bucket = getBucket(context.env);
  if (!bucket) {
    return json({ error: R2_BINDING_MISSING_ERROR }, 503);
  }

  try {
    const outcome = await deleteDocumentIfUnchanged(bucket, key, base);
    if (outcome === 'stale') {
      return json({ error: STALE_DOCUMENT_ERROR }, 409);
    }
    return json({ success: true, storedInR2: true, key, deleted: outcome === 'deleted' });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}

export async function onRequestPut(context: {
  request: Request;
  env: Env;
  params: { slug?: string };
}): Promise<Response> {
  const { request, env, params } = context;
  const slug = params.slug || '';

  if (!isProjectSlug(slug)) {
    return json({ error: 'Slug inválido.' }, 400);
  }

  try {
    const body: unknown = await request.json();
    const parsed = parseShowcaseCase(body);
    if (parsed.slug !== slug) {
      return json({ error: 'O slug do corpo precisa coincidir com a URL.' }, 400);
    }

    const key = dbObjectKey(DB_DOCUMENT.showcase(slug));
    if (!isSafeR2ObjectKey(key)) {
      return json({ error: 'Chave de objeto inválida.' }, 400);
    }

    const bucket = getBucket(env);
    if (!bucket) {
      return json({ error: R2_BINDING_MISSING_ERROR }, 503);
    }

    const version = await putDocumentIfUnchanged(bucket, key, parsed, readBaseVersion(request));
    if (version === null) {
      return json({ error: STALE_DOCUMENT_ERROR }, 409);
    }
    return json({ success: true, key, version });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 400);
  }
}
