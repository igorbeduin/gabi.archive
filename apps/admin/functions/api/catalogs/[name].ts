import { type Env, errorMessage, getBucket, json } from '../../lib/bucket';
import { parseArchiveManifest, parseDirectoryManifest } from '../../lib/parse-catalog';

const CATALOG_NAMES = ['archive', 'branding', 'trabalhos'] as const;
type CatalogName = (typeof CATALOG_NAMES)[number];

function isCatalogName(value: string): value is CatalogName {
  return (CATALOG_NAMES as readonly string[]).includes(value);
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
    } else {
      const parsed = parseDirectoryManifest(body);
      if (parsed.category !== name) {
        return json({ error: `Manifesto de ${name} precisa de category "${name}".` }, 400);
      }
    }

    const key = `catalogs/${name}.manifest.json`;
    const jsonString = JSON.stringify(body, null, 2);
    const bucket = getBucket(env);

    if (bucket) {
      await bucket.put(key, jsonString, {
        httpMetadata: {
          contentType: 'application/json; charset=utf-8',
          cacheControl: 'public, max-age=60',
        },
      });
      return json({ success: true, storedInR2: true, key });
    }

    return json({
      success: true,
      storedInR2: false,
      key,
      message: 'Manifesto validado. Binding R2 ausente neste ambiente.',
    });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 400);
  }
}
