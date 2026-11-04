#!/usr/bin/env node
/**
 * Publishes the git mirror of the database to R2 (ADR 010).
 *
 * Só grava no bucket com `--push` (invariante 3 da #182, #234): sem a flag, o
 * comando reindexa o mirror e lista o que publicaria, sem tocar no R2.
 *
 * Usage: npm run db:push -- --push [--bucket=NAME] [--dry-run]
 */
import { mimeOf } from '../src/ingest/media-kind.ts';
import { listMirrorDocuments, readMirrorJson, reindexMirror } from './lib/mirror.ts';
import { DOCUMENT_CACHE_CONTROL, describeTransport, putObject, resolveTarget } from './lib/r2.ts';

function flag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const dryRun = !argv.includes('--push') || argv.includes('--dry-run');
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
  if (dryRun) {
    console.log('Dry-run: nada foi gravado. Rode com --push para gravar no R2.');
  }
}

main().catch((err: unknown) => {
  console.error(`\nFalha no push: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
