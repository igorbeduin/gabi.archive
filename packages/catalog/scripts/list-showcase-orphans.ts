#!/usr/bin/env node
/**
 * Lista os cases órfãos em `catalogs/showcase/` (#590, item 6): documentos cujo slug nenhuma
 * listagem (Branding ou Trabalhos) usa mais, deixados por trocas de slug anteriores à #462.
 *
 * Só leitura: não fala com o R2 nem apaga nada. A listagem das chaves vem de um arquivo (ou da
 * entrada padrão), uma chave por linha, como o dono a tirar do bucket (painel da Cloudflare,
 * `rclone lsf`, `aws s3 ls`…): vale a última coluna da linha, com ou sem o prefixo `catalogs/`.
 * Os manifestos vêm da cópia do R2 (`npm run db:pull`, só o dono) ou de `--manifests=<pasta>`.
 * Sem os dois manifestos o script para: sem um deles, todo case dele pareceria órfão.
 * A exclusão é decisão do dono, fora daqui (ADR 016, invariante 3).
 *
 * Usage:
 *   npm run db:pull
 *   node --experimental-strip-types packages/catalog/scripts/list-showcase-orphans.ts --keys=chaves.txt
 *   rclone lsf r2:gabi-archive-media/catalogs/showcase/ | node --experimental-strip-types packages/catalog/scripts/list-showcase-orphans.ts
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DB_DOCUMENT, isProjectSlug } from '../src/db-paths.ts';
import { directorySlugs } from '../src/directory-slugs.ts';
import { parseDirectoryManifest } from '../src/schemas.ts';
import { R2_COPY_DIR, R2_COPY_MARKER } from './lib/r2-copy.ts';

/**
 * O slug de uma linha da listagem, ou `null` se ela não é a chave `catalogs/showcase/<slug>.json`
 * nem o nome solto `<slug>.json` (listagem tirada de dentro do prefixo). Outro prefixo não vale.
 */
export function showcaseSlugFromLine(line: string): string | null {
  const key = line.trim().split(/\s+/).pop() ?? '';
  const match = /^(?:catalogs\/showcase\/)?([^/]+)\.json$/.exec(key);
  return match?.[1] && isProjectSlug(match[1]) ? match[1] : null;
}

/** A linha como vai para o terminal: sem caracteres de controle (escapes de cor, `\r`…). */
export function printableLine(line: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: é justamente o que sai da linha.
  return line.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?');
}

/** De quando são os manifestos: a marca do `db:pull` na pasta, se houver. */
async function copyDate(dir: string): Promise<string> {
  try {
    const marker = JSON.parse(await readFile(path.join(dir, R2_COPY_MARKER), 'utf8')) as {
      pulledAt?: unknown;
    };
    if (typeof marker.pulledAt === 'string') {
      return `Manifestos da cópia do db:pull de ${printableLine(marker.pulledAt)} (${dir}).`;
    }
  } catch {
    // Sem a marca: pasta que não veio do db:pull.
  }
  return `Manifestos de ${dir}, sem a marca do db:pull: confira se estão atualizados.`;
}

/** Os slugs da listagem e as linhas que não pareciam chave de case (para o aviso). */
export function parseKeyListing(text: string): { slugs: string[]; ignored: string[] } {
  const slugs = new Set<string>();
  const ignored: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const slug = showcaseSlugFromLine(line);
    if (slug) {
      slugs.add(slug);
    } else {
      ignored.push(line.trim());
    }
  }
  return { slugs: [...slugs], ignored };
}

/** As chaves `catalogs/showcase/<slug>.json` que nenhum dos manifestos lista, em ordem. */
export function findShowcaseOrphans(
  storedSlugs: Iterable<string>,
  manifests: readonly unknown[]
): string[] {
  const listed = new Set(
    manifests.flatMap((raw) => [...directorySlugs(parseDirectoryManifest(raw))])
  );
  return [...new Set(storedSlugs)]
    .filter((slug) => !listed.has(slug))
    .sort()
    .map((slug) => `catalogs/${DB_DOCUMENT.showcase(slug)}`);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main(argv: string[]): Promise<void> {
  const option = (name: string) =>
    argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const keysFile = option('keys');
  const manifestsDir = option('manifests') ?? R2_COPY_DIR;
  if (!keysFile && process.stdin.isTTY) {
    throw new Error(
      'Passe a listagem de catalogs/showcase/ em --keys=<arquivo> ou pela entrada padrão.'
    );
  }
  const listing = keysFile ? await readFile(keysFile, 'utf8') : await readStdin();
  const manifests = await Promise.all(
    (['branding', 'trabalhos'] as const).map(async (name) => {
      const file = path.join(manifestsDir, DB_DOCUMENT.catalog(name));
      try {
        return JSON.parse(await readFile(file, 'utf8')) as unknown;
      } catch (err) {
        throw new Error(
          `Não consegui ler ${file} (${err instanceof Error ? err.message : err}). Rode o db:pull ou passe --manifests=<pasta>.`
        );
      }
    })
  );
  const { slugs, ignored } = parseKeyListing(listing);
  const orphans = findShowcaseOrphans(slugs, manifests);
  for (const key of orphans) {
    console.log(key);
  }
  for (const line of ignored) {
    console.error(`ignorada (não é catalogs/showcase/<slug>.json): ${printableLine(line)}`);
  }
  console.error(await copyDate(manifestsDir));
  console.error(
    `${orphans.length} órfão(s) entre ${slugs.length} case(s) listados. Nada foi apagado.`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
