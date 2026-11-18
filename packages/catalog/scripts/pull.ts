#!/usr/bin/env node
/**
 * Baixa o banco do R2 para a cópia do R2 (#476): uma pasta fora do git (`scripts/lib/r2-copy.ts`,
 * `GABI_R2_COPY_DIR`), de onde o `db:push` e o `db:reindex -- --push` leem. Nunca grava no fixture
 * dos testes (`packages/catalog/db/`), que tem texto inventado em cases reais, nem através de um
 * link na cópia. Um documento com JSON quebrado no bucket (fora o `db.json`) não é copiado: o pull
 * avisa e segue, para o dono consertá-lo pela cópia (a "Reserva" do runbook). Lê a URL pública,
 * sem credencial.
 *
 * Usage: npm run db:pull
 */
import { DB_DOCUMENT } from '../src/db-paths.ts';
import { parseDatabaseIndex } from '../src/db-schemas.ts';
import { getManifestBaseUrl } from '../src/resolve-url.ts';
import { listMirrorShowcaseSlugs } from './lib/mirror.ts';
import {
  assertPullTarget,
  R2_COPY_DIR,
  removeCopyJson,
  writeCopyJson,
  writeR2CopyMarker,
} from './lib/r2-copy.ts';

type Fetched = { kind: 'ok'; data: unknown } | { kind: 'missing' } | { kind: 'broken' };

async function fetchDocument(base: string, documentPath: string): Promise<Fetched> {
  const res = await fetch(`${base}/${documentPath}`, { cache: 'no-store' });
  if (!res.ok) {
    return { kind: 'missing' };
  }
  const text = await res.text();
  try {
    return { kind: 'ok', data: JSON.parse(text) as unknown };
  } catch {
    return { kind: 'broken' };
  }
}

/**
 * Baixa cada documento para a cópia. O que o bucket não tem, ou tem com JSON quebrado, sai da
 * cópia; os quebrados voltam em `broken`, para a marca.
 */
async function copyDocuments(
  base: string,
  dir: string,
  documents: string[]
): Promise<{ written: number; broken: string[] }> {
  let written = 0;
  const broken: string[] = [];
  for (const documentPath of documents) {
    const fetched = await fetchDocument(base, documentPath);
    if (fetched.kind === 'ok') {
      await writeCopyJson(dir, documentPath, fetched.data);
      written += 1;
      console.log(`  ${documentPath}`);
      continue;
    }
    // A cópia segue o bucket: o que saiu dele, ou que ele tem quebrado, não fica para um push
    // ou reindex depois. O dono recria o quebrado na cópia e o publica com `db:push --only`.
    await removeCopyJson(dir, documentPath);
    if (fetched.kind === 'missing') {
      console.warn(`  ausente no bucket: ${documentPath}`);
      continue;
    }
    // Na marca: o `db:reindex -- --push` recusa enquanto ele faltar na cópia.
    broken.push(documentPath);
    console.warn(`  JSON quebrado no bucket: ${documentPath} (não copiado)`);
  }
  return { written, broken };
}

async function main(): Promise<void> {
  const base = getManifestBaseUrl();
  const dir = R2_COPY_DIR;
  assertPullTarget(dir);
  console.log(`Baixando o banco de ${base} para ${dir}`);

  const indexFetched = await fetchDocument(base, DB_DOCUMENT.index);
  if (indexFetched.kind === 'broken') {
    throw new Error(`${DB_DOCUMENT.index} com JSON quebrado em ${base}: salve uma board no admin.`);
  }
  if (indexFetched.kind === 'missing') {
    throw new Error(
      `${DB_DOCUMENT.index} não encontrado em ${base}: confira PUBLIC_MEDIA_MANIFEST_BASE.`
    );
  }
  const index = parseDatabaseIndex(indexFetched.data);
  // A pasta passa a ser do pull, mas ainda não serve ao push até a marca final.
  await writeR2CopyMarker(dir, base, false);

  const documents = [
    index.config.path,
    index.catalogs.archive.path,
    index.catalogs.branding.path,
    index.catalogs.trabalhos.path,
    index.catalogs.colagens?.path ?? DB_DOCUMENT.catalog('colagens'),
    // A playlist (#171): o admin é o dono dela, mas a cópia precisa dela para o `db:reindex`
    // gerar `catalogs.music`. Sem playlist ainda, o 404 cai no aviso abaixo.
    index.catalogs.music?.path ?? DB_DOCUMENT.catalog('music'),
    ...index.projects.map((project) => project.path),
  ];

  const { written, broken } = await copyDocuments(base, dir, documents);

  await writeCopyJson(dir, DB_DOCUMENT.index, index);

  const remoteSlugs = new Set(index.projects.map((project) => project.slug));
  for (const slug of await listMirrorShowcaseSlugs(dir)) {
    if (!remoteSlugs.has(slug)) {
      await removeCopyJson(dir, DB_DOCUMENT.showcase(slug));
      console.log(`  removido da cópia: ${slug}`);
    }
  }

  // A marca só no fim: uma cópia baixada pela metade não serve de fonte para o push.
  await writeR2CopyMarker(dir, base, true, broken);

  // Só o que foi gravado, mais o índice: um documento ausente no bucket não conta.
  console.log(`\nCópia do R2 sincronizada: ${written + 1} documentos.`);
}

main().catch((err: unknown) => {
  console.error(`\nFalha no pull: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
