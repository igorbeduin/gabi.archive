import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { repoFiles } from '../test-support/repo-files.ts';
import { FROZEN_DIRS } from './stale-refs.ts';

// Links relativos dos docs vivos (#280): todo link markdown relativo em `AGENTS.md`,
// `CONTEXT.md`, `PROJECT_HUB.md` e `docs/**/*.md` tem de apontar para um arquivo ou pasta
// versionado ou novo fora do `.gitignore` (#754: a CI local roda antes do commit). `docs/history/`
// e `docs/specs/` ficam de fora: são congeladas.

/** Docs vivos na raiz; o resto vem de `docs/`. */
const ROOT_DOCS = ['AGENTS.md', 'CONTEXT.md', 'PROJECT_HUB.md'];
export type BrokenLink = { file: string; line: number; target: string };

/** Os docs vivos, entre os caminhos versionados. */
export function liveDocs(tracked: Iterable<string>): string[] {
  return [...tracked]
    .filter(
      (path) =>
        ROOT_DOCS.includes(path) ||
        (path.startsWith('docs/') &&
          path.endsWith('.md') &&
          !FROZEN_DIRS.some((dir) => path.startsWith(dir)))
    )
    .sort();
}

/** Destinos de link `[texto](destino)` e `[ref]: destino` de uma linha, fora de código. */
function linkTargets(line: string): string[] {
  const text = line.replace(/`[^`]*`/g, '');
  const targets: string[] = [];
  for (const match of text.matchAll(/\]\(\s*(<[^>]*>|[^\s)]+)/g)) {
    targets.push(match[1]);
  }
  const reference = text.match(/^\s*\[(?!\^)[^\]]+\]:\s*(<[^>]*>|\S+)/);
  if (reference) {
    targets.push(reference[1]);
  }
  return targets.map((target) => target.replace(/^<|>$/g, ''));
}

/** Link externo, âncora na mesma página ou esquema (`mailto:` etc.): fora da conferência. */
function isExternal(target: string): boolean {
  return target === '' || target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target);
}

/** Os caminhos versionados e todas as pastas que os contêm (`''` é a raiz). */
function repoPaths(tracked: Iterable<string>): Set<string> {
  const paths = new Set<string>(['']);
  for (const path of tracked) {
    paths.add(path);
    for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) {
      paths.add(dir);
    }
  }
  return paths;
}

/** Caminho, relativo à raiz, para onde aponta o destino de um link escrito em `file`. */
function resolveTarget(file: string, target: string): string {
  let path = target.replace(/[#?].*$/, '');
  try {
    path = decodeURIComponent(path);
  } catch {
    // destino com `%` solto: confere como está
  }
  const resolved = path.startsWith('/')
    ? posix.normalize(path.slice(1))
    : posix.normalize(posix.join(posix.dirname(file), path));
  const clean = resolved.replace(/\/$/, '');
  return clean === '.' ? '' : clean;
}

/** Destinos de link de cada linha (número a partir de 1), fora dos blocos de código. */
function* linksOutsideCode(content: string): Generator<{ line: number; target: string }> {
  // cerca aberta (``` ou ~~~, com o tamanho dela): só fecha com a mesma marca, de tamanho igual ou maior
  let fence = '';
  for (const [index, line] of content.split('\n').entries()) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1] ?? '';
    if (marker && !fence) {
      fence = marker;
    } else if (marker && marker[0] === fence[0] && marker.length >= fence.length) {
      fence = '';
    } else if (!fence) {
      for (const target of linkTargets(line)) {
        yield { line: index + 1, target };
      }
    }
  }
}

/**
 * Links relativos quebrados nos documentos dados.
 * @param docs caminho (relativo à raiz, com `/`) → conteúdo
 * @param tracked caminhos versionados do repositório
 */
export function brokenLinks(docs: Map<string, string>, tracked: Iterable<string>): BrokenLink[] {
  const paths = repoPaths(tracked);
  const broken: BrokenLink[] = [];
  for (const [file, content] of docs) {
    for (const { line, target } of linksOutsideCode(content)) {
      if (isExternal(target)) {
        continue;
      }
      const path = resolveTarget(file, target);
      if (path.startsWith('..') || !paths.has(path)) {
        broken.push({ file, line, target });
      }
    }
  }
  return broken;
}

/** Os links quebrados dos docs vivos do repositório em `root`. */
export function repoBrokenLinks(root: string, env?: NodeJS.ProcessEnv): BrokenLink[] {
  // Também os novos ainda não rastreados (#754): um doc novo é conferido, e um link para um
  // arquivo novo não é acusado, já antes do commit.
  const tracked = repoFiles(root, { env });
  const docs = new Map(
    liveDocs(tracked).map((path) => [path, readFileSync(posix.join(root, path), 'utf8')])
  );
  return brokenLinks(docs, tracked);
}
