#!/usr/bin/env node
/**
 * Reconstrói o `catalogs/db.json` a partir do mirror do git (ADR 010).
 *
 * Uso: npm run db:reindex -- [--push] [--bucket=NOME]
 */
import { DB_DOCUMENT } from '../src/db-paths.ts';
import { mimeOf } from '../src/ingest/media-kind.ts';
import { reindexMirror } from './lib/mirror.ts';
import { DOCUMENT_CACHE_CONTROL, putObject, resolveTarget } from './lib/r2.ts';

function flag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const index = await reindexMirror('db:reindex');
  console.log(
    `db.json: ${index.projects.length} projetos, ${index.catalogs.archive.count} peças no acervo`
  );

  if (argv.includes('--push')) {
    const target = resolveTarget(flag(argv, 'bucket'));
    const body = new TextEncoder().encode(`${JSON.stringify(index, null, 2)}\n`);
    await putObject(
      target,
      `catalogs/${DB_DOCUMENT.index}`,
      body,
      mimeOf('json'),
      DOCUMENT_CACHE_CONTROL
    );
    console.log(`publicado em ${target.bucket}/catalogs/${DB_DOCUMENT.index}`);
  }
}

main().catch((err: unknown) => {
  console.error(`\nFalha no reindex: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
