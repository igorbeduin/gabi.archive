#!/usr/bin/env node
/**
 * Turns the translatable fields of the database into `{ pt, en? }` (ADR 013,
 * #71). Reads the documents from R2 — never from the mirror, which can be
 * behind what the admin saved — and only writes with `--push`.
 *
 * Usage: npm run db:migrate-locales -- [--push] [--bucket=NAME]
 */
import { DB_DOCUMENT } from '../src/db-paths.ts';
import { parseDatabaseIndex } from '../src/db-schemas.ts';
import { mimeOf } from '../src/ingest/media-kind.ts';
import { localeMigrationTargets, migrateLocaleDocument } from '../src/migrate-locales.ts';
import { getManifestBaseUrl } from '../src/resolve-url.ts';
import { DOCUMENT_CACHE_CONTROL, describeTransport, putObject, resolveTarget } from './lib/r2.ts';

function flag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

async function fetchDocument(base: string, documentPath: string): Promise<unknown | null> {
  const res = await fetch(`${base}/${documentPath}`, { cache: 'no-store' });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`${documentPath}: HTTP ${res.status}`);
  }
  return res.json();
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const push = argv.includes('--push');
  const base = getManifestBaseUrl();

  const indexRaw = await fetchDocument(base, DB_DOCUMENT.index);
  if (!indexRaw) {
    throw new Error(`${DB_DOCUMENT.index} não encontrado em ${base}.`);
  }
  const targets = localeMigrationTargets(parseDatabaseIndex(indexRaw));

  console.log(`Lendo ${targets.length} documentos de ${base}`);
  const results = [];
  for (const target of targets) {
    const data = await fetchDocument(base, target.path);
    if (data == null) {
      console.warn(`  ausente no bucket: ${target.path}`);
      continue;
    }
    const result = migrateLocaleDocument(target, data);
    console.log(
      `  ${result.converted ? `${String(result.converted).padStart(4)} campos` : '  já migrado'}  ${target.path}`
    );
    results.push(result);
  }

  const pending = results.filter((result) => result.converted > 0);
  const total = pending.reduce((sum, result) => sum + result.converted, 0);
  console.log(`\n${pending.length} documentos a migrar, ${total} campos.`);
  if (!push) {
    console.log('Dry-run: nada foi gravado. Rode com --push para gravar no R2.');
    return;
  }

  const r2 = resolveTarget(flag(argv, 'bucket'));
  console.log(`Gravando em ${r2.bucket} (${describeTransport(r2)})`);
  for (const result of pending) {
    const key = `catalogs/${result.path}`;
    const body = new TextEncoder().encode(`${JSON.stringify(result.data, null, 2)}\n`);
    await putObject(r2, key, body, mimeOf('json'), DOCUMENT_CACHE_CONTROL);
    console.log(`  ${key}`);
  }
}

main().catch((err: unknown) => {
  console.error(`\nFalha na migração: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
