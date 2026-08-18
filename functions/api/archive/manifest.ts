interface R2BucketLike {
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | string,
    options?: unknown
  ): Promise<unknown>;
  get(key: string): Promise<{ text(): Promise<string> } | null>;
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
    const body = await request.json();

    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ error: 'Corpo inválido.' }), {
        status: 400,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    const bucket = env.R2_BUCKET || env.MEDIA_BUCKET || env.BUCKET;
    const jsonString = JSON.stringify(body, null, 2);

    if (bucket) {
      await bucket.put('catalogs/archive.manifest.json', jsonString, {
        httpMetadata: {
          contentType: 'application/json; charset=utf-8',
          cacheControl: 'public, max-age=60',
        },
      });

      return new Response(
        JSON.stringify({
          success: true,
          storedInR2: true,
          message: 'Manifesto salvo no R2 com sucesso.',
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
        storedInR2: false,
        message: 'Manifesto validado. Salve em src/data/catalogs/archive.manifest.json.',
        manifest: body,
      }),
      {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao processar manifesto';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  }
}
