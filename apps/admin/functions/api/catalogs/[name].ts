import {
  type Env,
  errorMessage,
  getBucket,
  json,
  R2_BINDING_MISSING_ERROR,
} from '../../lib/bucket';
import {
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
} from '../../lib/parse-catalog';

const CATALOG_NAMES = ['archive', 'branding', 'trabalhos', 'colagens'] as const;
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
    const object = await bucket.get(`catalogs/${name}.manifest.json`);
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
    } else {
      const parsed = parseDirectoryManifest(body);
      if (parsed.category !== name) {
        return json({ error: `Manifesto de ${name} precisa de category "${name}".` }, 400);
      }
    }

    const key = `catalogs/${name}.manifest.json`;
    const jsonString = JSON.stringify(body, null, 2);
    const bucket = getBucket(env);

    if (!bucket) {
      return json({ error: R2_BINDING_MISSING_ERROR }, 503);
    }

    await bucket.put(key, jsonString, {
      httpMetadata: {
        contentType: 'application/json; charset=utf-8',
        cacheControl: 'public, max-age=60',
      },
    });
    return json({ success: true, key });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 400);
  }
}
