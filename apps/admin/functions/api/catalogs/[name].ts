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
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseMusicManifest,
} from '../../lib/parse-catalog';

const CATALOG_NAMES = ['archive', 'branding', 'trabalhos', 'colagens', 'music'] as const;
type CatalogName = (typeof CATALOG_NAMES)[number];

function isCatalogName(value: string): value is CatalogName {
  return (CATALOG_NAMES as readonly string[]).includes(value);
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
  params: { name?: string };
}): Promise<Response> {
  const { env, params } = context;
  const name = params.name || '';

  if (!isCatalogName(name)) {
    return json({ error: 'Catálogo desconhecido.' }, 400);
  }

  const bucket = getBucket(env);
  if (!bucket) {
    return json({ error: R2_BINDING_MISSING_ERROR }, 503);
  }

  try {
    const object = await bucket.get(dbObjectKey(DB_DOCUMENT.catalog(name)));
    if (!object) {
      return json({ error: 'Catálogo não encontrado.' }, 404);
    }
    return json(JSON.parse(await object.text()));
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}

export async function onRequestPut(context: {
  request: Request;
  env: Env;
  params: { name?: string };
}): Promise<Response> {
  const { request, env, params } = context;
  const name = params.name || '';

  if (!isCatalogName(name)) {
    return json({ error: 'Catálogo desconhecido.' }, 400);
  }

  try {
    const body: unknown = await request.json();
    if (name === 'archive') {
      parseArchiveManifest(body);
    } else if (name === 'colagens') {
      parseColagensManifest(body);
    } else if (name === 'music') {
      parseMusicManifest(body);
    } else {
      const parsed = parseDirectoryManifest(body);
      if (parsed.category !== name) {
        return json({ error: `Manifesto de ${name} precisa de category "${name}".` }, 400);
      }
    }

    const key = dbObjectKey(DB_DOCUMENT.catalog(name));
    const bucket = getBucket(env);
    if (!bucket) {
      return json({ error: R2_BINDING_MISSING_ERROR }, 503);
    }

    const version = await putDocumentIfUnchanged(bucket, key, body, readBaseVersion(request));
    if (version === null) {
      return json({ error: STALE_DOCUMENT_ERROR }, 409);
    }
    return json({ success: true, key, version });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 400);
  }
}
