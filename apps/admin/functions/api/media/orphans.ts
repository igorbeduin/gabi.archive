import { MEDIA_PREFIXES } from '@gabi/catalog';
import {
  type Env,
  errorMessage,
  getBucket,
  json,
  R2_BINDING_MISSING_ERROR,
} from '../../lib/bucket';
import { referencedMediaKeys } from '../../lib/media-refs';

/**
 * GET /api/media/orphans — objetos sob os prefixos de mídia que o banco atual
 * não usa (#60). Serve à limpeza única dos órfãos acumulados desde o #42; o
 * admin mostra a lista e apaga via `POST /api/media/prune` depois de confirmar.
 *
 * Objetos enviados há menos de `MIN_AGE_MS` ficam de fora: podem ser o upload
 * de uma board que ainda não foi salva.
 */
export const MIN_AGE_MS = 24 * 60 * 60 * 1000;

export async function onRequestGet(context: { env: Env }): Promise<Response> {
  const bucket = getBucket(context.env);
  if (!bucket) {
    return json({ error: R2_BINDING_MISSING_ERROR }, 503);
  }

  try {
    const referenced = await referencedMediaKeys(bucket);
    const cutoff = Date.now() - MIN_AGE_MS;
    const orphans: string[] = [];
    for (const prefix of MEDIA_PREFIXES) {
      let cursor: string | undefined;
      do {
        const page = await bucket.list({ prefix, cursor, limit: 1000 });
        for (const object of page.objects) {
          const uploaded = object.uploaded ? new Date(object.uploaded).getTime() : 0;
          if (!referenced.has(object.key) && uploaded <= cutoff) {
            orphans.push(object.key);
          }
        }
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    }
    return json({ orphans: orphans.sort(), referenced: referenced.size });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}
