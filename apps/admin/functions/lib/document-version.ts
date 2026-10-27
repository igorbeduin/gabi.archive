import {
  ABSENT_VERSION,
  BASE_VERSION_HEADER,
  type BaseVersion,
  documentVersion,
} from '../../src/lib/document-version';
import { DOCUMENT_METADATA, putDocument, type R2BucketLike } from './bucket';

export { STALE_DOCUMENT_ERROR } from '../../src/lib/document-version';

/** Versão do documento hoje no bucket (`null` = ausente) e o etag do objeto. */
export async function storedVersion(
  bucket: R2BucketLike,
  key: string
): Promise<{ version: BaseVersion; etag?: string }> {
  const object = await bucket.get(key);
  if (!object) {
    return { version: null };
  }
  return { version: await documentVersion(JSON.parse(await object.text())), etag: object.etag };
}

/** A versão que a board carregou; `undefined` quando o pedido não manda o header. */
export function readBaseVersion(request: Request): BaseVersion | undefined {
  const value = request.headers.get(BASE_VERSION_HEADER);
  if (value === null) {
    return undefined;
  }
  return value === ABSENT_VERSION ? null : value;
}

/**
 * Grava o documento só se o bucket ainda tem a versão `base` (#93). O put leva
 * `onlyIf` com o etag lido, então um save que chegue entre a leitura e a
 * escrita também perde. Devolve a versão nova, ou `null` quando recusou.
 * Sem `base` (pedido sem o header), grava direto.
 */
export async function putDocumentIfUnchanged(
  bucket: R2BucketLike,
  key: string,
  data: unknown,
  base: BaseVersion | undefined
): Promise<string | null> {
  if (base === undefined) {
    await putDocument(bucket, key, data);
    return documentVersion(data);
  }
  const current = await storedVersion(bucket, key);
  if (current.version !== base) {
    return null;
  }
  if (current.etag) {
    const stored = await bucket.put(key, JSON.stringify(data, null, 2), {
      ...DOCUMENT_METADATA,
      onlyIf: { etagMatches: current.etag },
    });
    if (stored === null) {
      return null;
    }
  } else {
    await putDocument(bucket, key, data);
  }
  return documentVersion(data);
}
