import {
  type Env,
  errorMessage,
  getBucket,
  json,
  putDocument,
  type R2BucketLike,
} from '../../lib/bucket';
import {
  buildDatabaseIndex,
  DB_DOCUMENT,
  dbObjectKey,
  directorySlugs,
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseMusicManifest,
  parseShowcaseCase,
} from '../../lib/parse-catalog';

/**
 * Rebuilds `catalogs/db.json` from what the bucket holds (ADR 010).
 *
 * The public build enumerates the Showcase cases through this index, so every
 * board calls it after saving. Listing is available here because the Function
 * has the R2 binding — the public site only has HTTP.
 */

const SHOWCASE_PREFIX = dbObjectKey('showcase/');

async function readJson(bucket: R2BucketLike, key: string): Promise<unknown> {
  const object = await bucket.get(key);
  if (!object) {
    throw new Error(`Documento ausente no bucket: ${key}`);
  }
  return object.json();
}

async function listShowcaseKeys(bucket: R2BucketLike): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | undefined;

  do {
    const page = await bucket.list({ prefix: SHOWCASE_PREFIX, cursor, limit: 1000 });
    for (const object of page.objects) {
      if (object.key.endsWith('.json')) {
        keys.push(object.key);
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  return keys.sort();
}

export async function onRequestPost(context: { env: Env }): Promise<Response> {
  const bucket = getBucket(context.env);
  if (!bucket) {
    return json({ error: 'Binding R2 ausente neste ambiente.' }, 503);
  }

  try {
    const [archive, branding, trabalhos, colagens, music] = await Promise.all([
      readJson(bucket, dbObjectKey(DB_DOCUMENT.catalog('archive'))).then(parseArchiveManifest),
      readJson(bucket, dbObjectKey(DB_DOCUMENT.catalog('branding'))).then(parseDirectoryManifest),
      readJson(bucket, dbObjectKey(DB_DOCUMENT.catalog('trabalhos'))).then(parseDirectoryManifest),
      readJson(bucket, dbObjectKey(DB_DOCUMENT.catalog('colagens')))
        .then(parseColagensManifest)
        .catch(() => ({ version: 1 as const, catalog: 'colagens' as const, order: [], items: {} })),
      // No music manifest until the first track is saved (#39).
      readJson(bucket, dbObjectKey(DB_DOCUMENT.catalog('music')))
        .then(parseMusicManifest)
        .catch(() => undefined),
    ]);

    // Only listed projects are indexed: a case document left behind by a
    // deletion must not become a public /showcase page. Compare slugs, not the
    // `order` ids: a project created in the admin keeps `projeto-<ts>` as id (#89).
    const listed = new Set([...directorySlugs(branding), ...directorySlugs(trabalhos)]);
    const cases = [];
    for (const key of await listShowcaseKeys(bucket)) {
      const object = await bucket.get(key);
      if (!object) {
        continue;
      }
      try {
        const entry = parseShowcaseCase(await object.json());
        if (listed.has(entry.slug)) {
          cases.push(entry);
        }
      } catch {
        // A malformed case must not block the index of the healthy ones.
      }
    }

    const index = buildDatabaseIndex({
      archive,
      branding,
      trabalhos,
      colagens,
      music,
      cases,
      generatedBy: 'admin',
    });
    await putDocument(bucket, dbObjectKey(DB_DOCUMENT.index), index);

    return json({
      success: true,
      projects: index.projects.length,
      archive: index.catalogs.archive.count,
    });
  } catch (err: unknown) {
    return json({ error: errorMessage(err) }, 500);
  }
}
