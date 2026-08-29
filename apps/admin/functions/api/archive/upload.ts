import { isSafeR2ObjectKey } from '../../lib/safe-r2-key';

interface R2BucketLike {
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | string,
    options?: unknown
  ): Promise<unknown>;
}

interface Env {
  REQUIRE_CF_ACCESS?: string;
  R2_BUCKET?: R2BucketLike;
  MEDIA_BUCKET?: R2BucketLike;
  BUCKET?: R2BucketLike;
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    const key = formData.get('key')?.toString();

    if (!file || !(file instanceof File)) {
      return new Response(JSON.stringify({ error: 'Nenhum arquivo enviado.' }), {
        status: 400,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    const resolvedKey = key || `archive/${file.name}`;
    if (!isSafeR2ObjectKey(resolvedKey)) {
      return new Response(JSON.stringify({ error: 'Chave de objeto inválida.' }), {
        status: 400,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    const bucket = env.R2_BUCKET || env.MEDIA_BUCKET || env.BUCKET;

    if (bucket) {
      await bucket.put(resolvedKey, await file.arrayBuffer(), {
        httpMetadata: {
          contentType: file.type || 'application/octet-stream',
          cacheControl: 'public, max-age=31536000, immutable',
        },
      });

      return new Response(
        JSON.stringify({
          success: true,
          key: resolvedKey,
          size: file.size,
          type: file.type,
          storedInR2: true,
        }),
        {
          status: 200,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        key: resolvedKey,
        size: file.size,
        type: file.type,
        storedInR2: false,
        message:
          'Recebido. Para salvar no R2 sem binding Pages, use npm run assets:r2:sync no app web.',
      }),
      {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao processar upload';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
}
