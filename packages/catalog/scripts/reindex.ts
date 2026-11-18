#!/usr/bin/env node
/**
 * Reconstrói o `catalogs/db.json` (ADR 010).
 *
 * Sem `--push`, reindexa o fixture dos testes (`packages/catalog/db/`, ou o `GABI_DB_DIR`) e não
 * toca no R2. Com `--push`, reindexa a **cópia do R2** que o `db:pull` baixou e publica o `db.json`
 * dela (#476): o fixture tem texto inventado em cases reais e nunca vai ao R2. Falha fechada: sem
 * uma cópia completa do `db:pull`, ou com a cópia no lugar do fixture, não grava nada.
 *
 * Uso: npm run db:reindex -- [--push] [--bucket=NOME]
 */
import { DB_DOCUMENT } from '../src/db-paths.ts';
import { mimeOf } from '../src/ingest/media-kind.ts';
import { reindexMirror } from './lib/mirror.ts';
import { DOCUMENT_CACHE_CONTROL, putObject, resolveTarget } from './lib/r2.ts';
import { assertPushSource, R2_COPY_DIR, reportR2Copy } from './lib/r2-copy.ts';

function flag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const push = argv.includes('--push');
  if (push) {
    reportR2Copy(assertPushSource(R2_COPY_DIR, { requireBrokenFixed: true }));
  }
  const index = push
    ? await reindexMirror('db:reindex', R2_COPY_DIR, 'na cópia do R2')
    : await reindexMirror('db:reindex');
  console.log(
    `db.json: ${index.projects.length} projetos, ${index.catalogs.archive.count} peças no acervo` +
      (push ? ` (cópia do R2 em ${R2_COPY_DIR})` : '')
  );

  if (push) {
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
