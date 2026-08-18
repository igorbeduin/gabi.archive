interface R2BucketLike {
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | string,
    options?: unknown
  ): Promise<unknown>;
  get(key: string): Promise<{ body: ReadableStream; arrayBuffer(): Promise<ArrayBuffer> } | null>;
}

interface Env {
  CFP_PASSWORD?: string;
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

    // Se o binding do R2 não estiver configurado no Cloudflare Pages,
    // retorna sucesso informando que o cliente pode baixar ou sincronizar via CLI.
    return new Response(
      JSON.stringify({
        success: true,
        key: resolvedKey,
        size: file.size,
        type: file.type,
        storedInR2: false,
        message: 'Recebido. Para salvar no R2 sem binding Pages, use npm run assets:r2:sync.',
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
