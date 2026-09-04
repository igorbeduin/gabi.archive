#!/usr/bin/env node
/**
 * Publishes the git mirror of the database to R2 (ADR 010).
 *
 * Usage: npm run db:push -- [--bucket=NAME] [--dry-run]
 */
import { mimeOf } from '../src/ingest/media-kind.ts';
import { listMirrorDocuments, readMirrorJson, reindexMirror } from './lib/mirror.ts';
import { describeTransport, DOCUMENT_CACHE_CONTROL, putObject, resolveTarget } from './lib/r2.ts';

function flag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const target = resolveTarget(flag(argv, 'bucket'));

  await reindexMirror('db:push');
  const documents = await listMirrorDocuments();

  console.log(`Publicando ${documents.length} documentos em ${target.bucket}`);
  console.log(`  transporte: ${describeTransport(target)}${dryRun ? ' (dry-run)' : ''}`);

  for (const documentPath of documents) {
    const key = `catalogs/${documentPath}`;
    if (dryRun) {
      console.log(`  [dry-run] ${key}`);
      continue;
    }
    const data = await readMirrorJson(documentPath);
    const body = new TextEncoder().encode(`${JSON.stringify(data, null, 2)}\n`);
    await putObject(target, key, body, mimeOf('json'), DOCUMENT_CACHE_CONTROL);
    console.log(`  ${key}`);
  }
}

main().catch((err: unknown) => {
  console.error(`\nFalha no push: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
