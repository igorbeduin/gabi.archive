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
  parseDatabaseIndex,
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

/** A required document (#212): missing or invalid fails with the key and the reason. */
async function readRequired<T>(
  bucket: R2BucketLike,
  key: string,
  parse: (data: unknown) => T
): Promise<T> {
  const object = await bucket.get(key);
  if (!object) {
    throw new Error(`Documento ausente no bucket: ${key}`);
  }
  try {
    return parse(await object.json());
  } catch (err: unknown) {
    throw new Error(`documento inválido no bucket (${key}): ${errorMessage(err)}`);
  }
}

/**
 * A document that may not exist yet (#204): only absence becomes `undefined`. One that exists but
 * is broken JSON or fails the schema fails the reindex with the key and the reason, instead of
 * indexing 0 in silence. A `bucket.get` that throws also fails it (uncaught here).
 */
async function readOptional<T>(
  bucket: R2BucketLike,
  key: string,
  parse: (data: unknown) => T
): Promise<T | undefined> {
  const object = await bucket.get(key);
  if (!object) {
    return undefined;
  }
  try {
    return parse(await object.json());
  } catch (err: unknown) {
    throw new Error(`documento inválido no bucket (${key}): ${errorMessage(err)}`);
  }
}

const EMPTY_COLAGENS = { version: 1 as const, catalog: 'colagens' as const, order: [], items: {} };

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
      readRequired(bucket, dbObjectKey(DB_DOCUMENT.catalog('archive')), parseArchiveManifest),
      readRequired(bucket, dbObjectKey(DB_DOCUMENT.catalog('branding')), parseDirectoryManifest),
      readRequired(bucket, dbObjectKey(DB_DOCUMENT.catalog('trabalhos')), parseDirectoryManifest),
      // No collages yet: an empty catalog. An invalid one fails (#204).
      readOptional(
        bucket,
        dbObjectKey(DB_DOCUMENT.catalog('colagens')),
        parseColagensManifest
      ).then((manifest) => manifest ?? EMPTY_COLAGENS),
      // No music manifest until the first track is saved (#39); an invalid one fails (#204).
      readOptional(bucket, dbObjectKey(DB_DOCUMENT.catalog('music')), parseMusicManifest),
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
      } catch (err: unknown) {
        // A malformed leftover (not listed) must not block the index of the healthy ones; a
        // malformed *listed* case would vanish from the site in silence, so it fails with the key
        // (#212, the same rule as the collages and the playlist in #204).
        const slug = key.slice(SHOWCASE_PREFIX.length).replace(/\.json$/, '');
        if (listed.has(slug)) {
          throw new Error(`documento inválido no bucket (${key}): ${errorMessage(err)}`);
        }
      }
    }

    // A listed project with no valid case would vanish from the site in silence (#212): fail with
    // the slugs. The admin writes a case for every item it saves, so this means a broken bucket or
    // a case put that just failed in the same save (the toast shows both; saving again fixes it).
    const indexed = new Set(cases.map((entry) => entry.slug));
    const missing = [...listed].filter((slug) => !indexed.has(slug)).sort();
    if (missing.length > 0) {
      throw new Error(`projeto listado sem case válido no bucket: ${missing.join(', ')}`);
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
    // Only an index every reader accepts is written (#205): a bad slug would break them all. An
    // unlisted case with a bad slug was skipped above and a listed one already failed, so today
    // this only trips on two case documents declaring the same slug: the old index stays (500).
    parseDatabaseIndex(index);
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
