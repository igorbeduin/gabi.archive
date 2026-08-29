import { type Env, errorMessage, getBucket, json } from '../../lib/bucket';
import { parseShowcaseCase } from '../../lib/parse-catalog';
import { isSafeR2ObjectKey } from '../../lib/safe-r2-key';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function onRequestPut(context: {
  request: Request;
  env: Env;
  params: { slug?: string };
}): Promise<Response> {
  const { request, env, params } = context;
  const slug = params.slug || '';

  if (!SLUG_RE.test(slug)) {
    return json({ error: 'Slug inválido.' }, 400);
  }

  try {
    const body: unknown = await request.json();
    const parsed = parseShowcaseCase(body);
    if (parsed.slug !== slug) {
      return json({ error: 'O slug do corpo precisa coincidir com a URL.' }, 400);
    }

    const key = `catalogs/showcase/${slug}.json`;
    if (!isSafeR2ObjectKey(key)) {
      return json({ error: 'Chave de objeto inválida.' }, 400);
    }

    const jsonString = JSON.stringify(parsed, null, 2);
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
      message: 'Case validado. Binding R2 ausente neste ambiente.',
    });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 400);
  }
}
