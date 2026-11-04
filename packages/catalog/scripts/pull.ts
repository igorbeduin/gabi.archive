#!/usr/bin/env node
/**
 * Refreshes the git mirror from R2 (ADR 010), so what the admin panel saved
 * lands in the repository. Reads the public JSON base — no credentials needed.
 *
 * Usage: npm run db:pull
 */
import { DB_DOCUMENT } from '../src/db-paths.ts';
import { parseDatabaseIndex } from '../src/db-schemas.ts';
import { getManifestBaseUrl } from '../src/resolve-url.ts';
import { listMirrorShowcaseSlugs, removeMirrorJson, writeMirrorJson } from './lib/mirror.ts';

async function fetchDocument(base: string, documentPath: string): Promise<unknown | null> {
  const res = await fetch(`${base}/${documentPath}`, { cache: 'no-store' });
  if (!res.ok) {
    return null;
  }
  return res.json();
}

async function main(): Promise<void> {
  const base = getManifestBaseUrl();
  console.log(`Baixando o banco de ${base}`);

  const indexRaw = await fetchDocument(base, DB_DOCUMENT.index);
  if (!indexRaw) {
    throw new Error(
      `${DB_DOCUMENT.index} não encontrado. Publique o banco primeiro com "npm run db:push -- --push".`
    );
  }
  const index = parseDatabaseIndex(indexRaw);

  const documents = [
    index.config.path,
    index.catalogs.archive.path,
    index.catalogs.branding.path,
    index.catalogs.trabalhos.path,
    index.catalogs.colagens?.path ?? DB_DOCUMENT.catalog('colagens'),
    // A playlist (#171): o admin é o dono dela, mas o mirror precisa dela para o `db:reindex`
    // gerar `catalogs.music`. Sem playlist ainda, o 404 cai no aviso abaixo.
    index.catalogs.music?.path ?? DB_DOCUMENT.catalog('music'),
    ...index.projects.map((project) => project.path),
  ];

  let written = 0;
  for (const documentPath of documents) {
    const data = await fetchDocument(base, documentPath);
    if (!data) {
      console.warn(`  ausente no bucket: ${documentPath}`);
      continue;
    }
    await writeMirrorJson(documentPath, data);
    written += 1;
    console.log(`  ${documentPath}`);
  }

  await writeMirrorJson(DB_DOCUMENT.index, index);

  const remoteSlugs = new Set(index.projects.map((project) => project.slug));
  for (const slug of await listMirrorShowcaseSlugs()) {
    if (!remoteSlugs.has(slug)) {
      await removeMirrorJson(DB_DOCUMENT.showcase(slug));
      console.log(`  removido do mirror: ${slug}`);
    }
  }

  // Só o que foi gravado, mais o índice: um documento ausente no bucket não conta.
  console.log(`\nMirror sincronizado: ${written + 1} documentos.`);
}

main().catch((err: unknown) => {
  console.error(`\nFalha no pull: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
