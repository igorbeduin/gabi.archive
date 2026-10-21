import { bucketDbReader } from '@gabi/catalog/fetch';
import { readPreviousState } from '@gabi/catalog/ingest';
import type { R2BucketLike } from './bucket';
import {
  DB_DOCUMENT,
  dbObjectKey,
  mediaObjectKeys,
  parseShowcaseCase,
  parseSiteConfig,
} from './parse-catalog';

const SHOWCASE_PREFIX = dbObjectKey('showcase/');

/**
 * Objetos de mídia que o banco **atual** do bucket usa (#60). Lido na hora,
 * depois do save: é a última trava antes de apagar qualquer coisa.
 *
 * Falha fechada: sem `db.json`, sem um dos catálogos principais, ou com um
 * documento ilegível, a leitura lança e nada é apagado. Conta **todo**
 * `showcase/*.json` do bucket, inclusive o de um projeto tirado da listagem
 * (é assim que se mantém um case fora do ar sem perder a mídia).
 */
export async function referencedMediaKeys(bucket: R2BucketLike): Promise<Set<string>> {
  const read = bucketDbReader(bucket);
  const state = await readPreviousState(read);
  if (!state.archive || !state.directories.branding || !state.directories.trabalhos) {
    throw new Error('Banco incompleto no bucket (archive/branding/trabalhos); nada foi apagado.');
  }

  const cases = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: SHOWCASE_PREFIX, cursor, limit: 1000 });
    for (const object of page.objects) {
      if (!object.key.endsWith('.json')) {
        continue;
      }
      const doc = await bucket.get(object.key);
      if (doc) {
        cases.push(parseShowcaseCase(await doc.json()));
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  const site = await read(DB_DOCUMENT.site);
  return mediaObjectKeys({
    ...state,
    cases,
    ogImage: site == null ? undefined : parseSiteConfig(site).site.ogImage,
  });
}
