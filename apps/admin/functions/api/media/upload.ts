import {
  type Env,
  errorMessage,
  getBucket,
  json,
  R2_BINDING_MISSING_ERROR,
} from '../../lib/bucket';
import { isSafeR2ObjectKey } from '../../lib/safe-r2-key';

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    const key = formData.get('key')?.toString();

    if (!file || !(file instanceof File)) {
      return json({ error: 'Nenhum arquivo enviado.' }, 400);
    }

    if (!key || !isSafeR2ObjectKey(key)) {
      return json({ error: 'Chave de objeto inválida.' }, 400);
    }

    const bucket = getBucket(env);
    if (!bucket) {
      return json({ error: R2_BINDING_MISSING_ERROR }, 503);
    }

    await bucket.put(key, await file.arrayBuffer(), {
      httpMetadata: {
        contentType: file.type || 'application/octet-stream',
        cacheControl: 'public, max-age=3600',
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
