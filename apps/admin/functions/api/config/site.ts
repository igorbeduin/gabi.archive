import { type Env, errorMessage, getBucket, json, putDocument } from '../../lib/bucket';
import { DB_DOCUMENT, dbObjectKey, parseSiteConfig } from '../../lib/parse-catalog';

/** Reads and writes `catalogs/site.json` — SEO defaults and the About copy. */

export async function onRequestGet(context: { env: Env }): Promise<Response> {
  const bucket = getBucket(context.env);
  if (!bucket) {
    return json({ error: 'Binding R2 ausente neste ambiente.' }, 503);
  }

  const object = await bucket.get(dbObjectKey(DB_DOCUMENT.site));
  if (!object) {
    return json({ error: 'Configuração ainda não publicada no bucket.' }, 404);
  }

  try {
    return json(parseSiteConfig(await object.json()));
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}

export async function onRequestPut(context: { request: Request; env: Env }): Promise<Response> {
  try {
    const config = parseSiteConfig(await context.request.json());
    const key = dbObjectKey(DB_DOCUMENT.site);
    const bucket = getBucket(context.env);

    if (!bucket) {
      return json({
        success: true,
        storedInR2: false,
        key,
        message: 'Configuração validada. Binding R2 ausente neste ambiente.',
      });
    }

    await putDocument(bucket, key, config);
    return json({ success: true, storedInR2: true, key });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 400);
  }
}
