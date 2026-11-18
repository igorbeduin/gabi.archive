#!/usr/bin/env node
/**
 * Publica no R2 **um** documento da cópia do R2 (#476): a pasta que o `db:pull` baixou
 * (`scripts/lib/r2-copy.ts`), nunca o fixture dos testes (`packages/catalog/db/`). É a reserva
 * do dono para consertar um documento quebrado no bucket (`docs/deploy/media-database.md`).
 *
 * Falha fechada: sem `--only=<caminho>` (um só), sem a marca do `db:pull` na cópia, com a cópia no
 * lugar do fixture, com o documento fora do schema ou igual ao do fixture, não grava nada.
 * Só grava no bucket com `--push` (invariante 3 da #182, #234): sem a flag, valida e mostra o que
 * publicaria, sem tocar no R2.
 *
 * Usage: npm run db:push -- --only=<caminho> [--push] [--bucket=NAME] [--dry-run]
 *   <caminho> é relativo a `catalogs/`, ex.: `site.json`, `showcase/<slug>.json`.
 */
import { isSafeDbDocumentPath } from '../src/db-paths.ts';
import { mimeOf } from '../src/ingest/media-kind.ts';
import { readMirrorJson } from './lib/mirror.ts';
import { DOCUMENT_CACHE_CONTROL, describeTransport, putObject, resolveTarget } from './lib/r2.ts';
import {
  assertNotFixtureDocument,
  assertPushSource,
  R2_COPY_DIR,
  reportR2Copy,
  validateCopyDocument,
} from './lib/r2-copy.ts';

function flag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

/** Exatamente um `--only=<caminho>`, sem lista: o push grava um documento por vez. */
function onlyDocument(argv: string[]): string {
  const values = argv.filter((arg) => arg.startsWith('--only=')).map((arg) => arg.slice(7));
  if (values.length !== 1 || !values[0] || values[0].includes(',')) {
    throw new Error(
      'diga qual documento publicar, um por vez: --only=<caminho> (ex.: --only=showcase/<slug>.json).'
    );
  }
  return values[0];
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const dryRun = !argv.includes('--push') || argv.includes('--dry-run');
  const documentPath = onlyDocument(argv);

  const marker = assertPushSource(R2_COPY_DIR);
  if (!isSafeDbDocumentPath(documentPath)) {
    throw new Error(`caminho de documento inválido: ${documentPath}`);
  }
  const raw = await readMirrorJson(documentPath, R2_COPY_DIR);
  if (raw === null) {
    throw new Error(`${documentPath} não está na cópia do R2 (${R2_COPY_DIR}).`);
  }
  validateCopyDocument(documentPath, raw);
  assertNotFixtureDocument(documentPath, raw);

  const target = resolveTarget(flag(argv, 'bucket'));
  const key = `catalogs/${documentPath}`;
  console.log(`Publicando ${key} em ${target.bucket}, lido de ${R2_COPY_DIR}`);
  reportR2Copy(marker);
  console.log(`  transporte: ${describeTransport(target)}${dryRun ? ' (dry-run)' : ''}`);

  if (dryRun) {
    console.log(`  [dry-run] ${key}`);
    console.log('Dry-run: nada foi gravado. Rode com --push para gravar no R2.');
    return;
  }
  const body = new TextEncoder().encode(`${JSON.stringify(raw, null, 2)}\n`);
  await putObject(target, key, body, mimeOf('json'), DOCUMENT_CACHE_CONTROL);
  console.log(`  ${key}`);
}

main().catch((err: unknown) => {
  console.error(`\nFalha no push: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
