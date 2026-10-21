import {
  type Env,
  errorMessage,
  getBucket,
  json,
  R2_BINDING_MISSING_ERROR,
} from '../../lib/bucket';
import { referencedMediaKeys } from '../../lib/media-refs';
import { isSafeMediaKey } from '../../lib/safe-r2-key';

/**
 * POST /api/media/prune `{ keys }` — apaga as mídias que o banco atual não usa
 * mais (#60). O admin chama depois de um save, com o que a board deixou de
 * referenciar; a referência é conferida aqui, no bucket, então uma chave ainda
 * usada (por outra board, ou por um save concorrente) fica.
 */
const MAX_KEYS = 1000;

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  let keys: unknown;
  try {
    keys = ((await context.request.json()) as { keys?: unknown }).keys;
  } catch {
    keys = undefined;
  }
  if (
    !Array.isArray(keys) ||
    keys.length > MAX_KEYS ||
    !keys.every((key): key is string => typeof key === 'string' && isSafeMediaKey(key))
  ) {
    return json({ error: 'Lista de chaves inválida.' }, 400);
  }

  const bucket = getBucket(context.env);
  if (!bucket) {
    return json({ error: R2_BINDING_MISSING_ERROR }, 503);
  }

  try {
    const referenced = await referencedMediaKeys(bucket);
    const unique = [...new Set(keys)];
    const kept = unique.filter((key) => referenced.has(key));
    const unused = unique.filter((key) => !referenced.has(key));
    if (unused.length === 0) {
      return json({ deleted: [], kept, failed: [] });
    }
    try {
      // Uma chamada só (delete de várias chaves do binding), não uma por chave.
      await bucket.delete(unused);
      return json({ deleted: unused, kept, failed: [] });
    } catch {
      return json({ deleted: [], kept, failed: unused });
    }
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}
