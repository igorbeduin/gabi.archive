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

/**
 * Apaga o documento só se o bucket ainda tem a versão `base` (#590), como o
 * `putDocumentIfUnchanged`: um case que outra aba (ou a outra listagem) gravou
 * no mesmo slug depois que esta carregou não é apagado. Devolve `'stale'`
 * quando recusou e `'absent'` quando o documento já não estava lá (o pedido
 * repetido depois de uma resposta perdida não trava o save). O R2 não tem
 * `delete` condicional: entre a leitura e o `delete` sobra uma janela curta.
 */
export async function deleteDocumentIfUnchanged(
  bucket: R2BucketLike,
  key: string,
  base: BaseVersion
): Promise<'deleted' | 'absent' | 'stale'> {
  const current = await storedVersion(bucket, key);
  if (current.version === null) {
    return 'absent';
  }
  if (current.version !== base) {
    return 'stale';
  }
  await bucket.delete(key);
  return 'deleted';
}
