import {
  type Env,
  errorMessage,
  getBucket,
  json,
  R2_BINDING_MISSING_ERROR,
} from '../../lib/bucket';
import { checkMediaUpload, MAX_UPLOAD_BYTES } from '../../lib/media-types';
import { isSafeMediaKey } from '../../lib/safe-r2-key';

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  // Recusa cedo um corpo maior que o maior teto, antes do `formData()` guardá-lo em memória (#207).
  // Não é a regra: um corpo sem `content-length` passa daqui, e o `file.size` abaixo decide.
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_UPLOAD_BYTES + 1024 * 1024) {
    return json({ error: 'Arquivo grande demais.' }, 413);
  }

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

    // Tipo e tamanho conferidos aqui, e o tipo gravado é o da tabela, não o do cliente (#207).
    const checked = checkMediaUpload(key, file);
    if ('error' in checked) {
      return json({ error: checked.error }, 400);
    }
    if (!checked.contentType) {
      // Nunca grava sem tipo: o bucket público serviria o objeto com o tipo adivinhado. Hoje toda
      // entrada da tabela tem tipo, então isto não dispara; fica como defesa se a tabela mudar.
      return json({ error: 'Tipo de arquivo indefinido.' }, 400);
    }

    const bucket = getBucket(env);
    if (!bucket) {
      return json({ error: R2_BINDING_MISSING_ERROR }, 503);
    }

    await bucket.put(key, await file.arrayBuffer(), {
      httpMetadata: {
        contentType: checked.contentType,
        // Chaves versionadas (`<slug>-<stamp>.<ext>`) nunca são reescritas, e o
        // admin apaga o que sai (#60): o mesmo cache longo do ingest (#49).
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });

    return json({
      success: true,
      key,
      size: file.size,
      type: checked.contentType,
    });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}
