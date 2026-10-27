import {
  type Env,
  errorMessage,
  getBucket,
  json,
  R2_BINDING_MISSING_ERROR,
} from '../../lib/bucket';
import { storedVersion } from '../../lib/document-version';
import { dbObjectKey } from '../../lib/parse-catalog';

/**
 * Confere, antes de um save que grava vários documentos (manifesto + cases de
 * Branding/Trabalhos), se o bucket ainda tem as versões que a board carregou
 * (#93). Corpo: `{ documents: { "<caminho em catalogs/>": versão | null } }`;
 * resposta: `{ stale: [caminhos que mudaram] }`. Cada PUT confere de novo.
 */

const DOCUMENT_RE = /^(?:[a-z]+\.manifest\.json|showcase\/[a-z0-9]+(?:-[a-z0-9]+)*\.json)$/;

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  let documents: Record<string, unknown>;
  try {
    const body = (await context.request.json()) as { documents?: unknown };
    if (!body.documents || typeof body.documents !== 'object' || Array.isArray(body.documents)) {
      throw new Error('Corpo precisa de documents.');
    }
    documents = body.documents as Record<string, unknown>;
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 400);
  }

  for (const [path, version] of Object.entries(documents)) {
    if (!DOCUMENT_RE.test(path) || (version !== null && typeof version !== 'string')) {
      return json({ error: `Documento inválido: ${path}` }, 400);
    }
  }

  const bucket = getBucket(context.env);
  if (!bucket) {
    return json({ error: R2_BINDING_MISSING_ERROR }, 503);
  }

  try {
    const stale: string[] = [];
    for (const [path, version] of Object.entries(documents)) {
      const current = await storedVersion(bucket, dbObjectKey(path));
      if (current.version !== version) {
        stale.push(path);
      }
    }
    return json({ stale });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}
