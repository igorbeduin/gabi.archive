import { bucketDbReader } from '@gabi/catalog/fetch';
import { readPreviousState } from '@gabi/catalog/ingest';
import type { R2BucketLike } from './bucket';
import { mediaObjectKeys } from './parse-catalog';

/**
 * Objetos de mídia que o banco **atual** do bucket usa (#60). Lido na hora,
 * depois do save: é a última trava antes de apagar qualquer coisa. Um
 * documento ilegível faz a leitura falhar, e nada é apagado.
 */
export async function referencedMediaKeys(bucket: R2BucketLike): Promise<Set<string>> {
  const state = await readPreviousState(bucketDbReader(bucket));
  return mediaObjectKeys({ ...state, cases: Object.values(state.cases) });
}
