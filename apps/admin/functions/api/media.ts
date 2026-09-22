import { type Env, errorMessage, getBucket, json, R2_BINDING_MISSING_ERROR } from '../lib/bucket';
import { isSafeR2ObjectKey } from '../lib/safe-r2-key';

export async function onRequestDelete(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  try {
    const url = new URL(request.url);
    let key = url.searchParams.get('key') || '';

    if (!key) {
      try {
        const body = (await request.json()) as { key?: unknown };
        if (typeof body.key === 'string') {
          key = body.key;
        }
      } catch {
        key = '';
      }
    }

    if (!isSafeR2ObjectKey(key)) {
      return json({ error: 'Chave de objeto inválida.' }, 400);
    }

    const bucket = getBucket(env);
    if (!bucket) {
      return json({ error: R2_BINDING_MISSING_ERROR }, 503);
    }

    await bucket.delete(key);
    return json({ success: true, key });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}
