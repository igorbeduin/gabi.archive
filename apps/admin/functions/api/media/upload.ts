import {
  type Env,
  errorMessage,
  getBucket,
  json,
  R2_BINDING_MISSING_ERROR,
} from '../../lib/bucket';
import { isSafeMediaKey } from '../../lib/safe-r2-key';

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    const key = formData.get('key')?.toString();

    if (!file || !(file instanceof File)) {
      return json({ error: 'Nenhum arquivo enviado.' }, 400);
    }

    if (!key || !isSafeMediaKey(key)) {
      return json({ error: 'Chave de objeto inválida.' }, 400);
    }

    const bucket = getBucket(env);
    if (!bucket) {
      return json({ error: R2_BINDING_MISSING_ERROR }, 503);
    }

    await bucket.put(key, await file.arrayBuffer(), {
      httpMetadata: {
        contentType: file.type || 'application/octet-stream',
        // Chaves versionadas (`<slug>-<stamp>.<ext>`) nunca são reescritas, e o
        // admin apaga o que sai (#60): o mesmo cache longo do ingest (#49).
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });

    return json({
      success: true,
      key,
      size: file.size,
      type: file.type,
    });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}
