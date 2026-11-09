import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';

// Links relativos dos docs vivos (#280): todo link markdown relativo em `AGENTS.md`,
// `CONTEXT.md`, `PROJECT_HUB.md` e `docs/**/*.md` tem de apontar para um arquivo ou pasta
// versionado. `docs/history/` e `docs/specs/` ficam de fora: são congeladas.

/** Docs vivos na raiz; o resto vem de `docs/`. */
const ROOT_DOCS = ['AGENTS.md', 'CONTEXT.md', 'PROJECT_HUB.md'];
/** Pastas congeladas: não se consertam links nelas. */
const FROZEN = ['docs/history/', 'docs/specs/'];

export type BrokenLink = { file: string; line: number; target: string };

/** Os docs vivos, entre os caminhos versionados. */
export function liveDocs(tracked: Iterable<string>): string[] {
  return [...tracked]
    .filter(
      (path) =>
        ROOT_DOCS.includes(path) ||
        (path.startsWith('docs/') &&
          path.endsWith('.md') &&
          !FROZEN.some((dir) => path.startsWith(dir)))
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
  const reference = text.match(/^\s*\[[^\]]+\]:\s*(<[^>]*>|\S+)/);
  if (reference) {
    targets.push(reference[1]);
  }
  return targets.map((target) => target.replace(/^<|>$/g, ''));
}

/** Link externo, âncora na mesma página ou esquema (`mailto:` etc.): fora da conferência. */
function isExternal(target: string): boolean {
  return target === '' || target.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(target);
}

/**
 * Links relativos quebrados nos documentos dados.
 * @param docs caminho (relativo à raiz, com `/`) → conteúdo
 * @param tracked caminhos versionados do repositório
 */
export function brokenLinks(docs: Map<string, string>, tracked: Iterable<string>): BrokenLink[] {
  const files = new Set(tracked);
  const dirs = new Set<string>(['']);
  for (const path of files) {
    for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) {
      dirs.add(dir);
    }
  }
  const broken: BrokenLink[] = [];
  for (const [file, content] of docs) {
    let fenced = false;
    content.split('\n').forEach((line, index) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fenced = !fenced;
        return;
      }
      if (fenced) {
        return;
      }
      for (const target of linkTargets(line)) {
        if (isExternal(target)) {
          continue;
        }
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
        const exists =
          !clean.startsWith('..') && (files.has(clean) || dirs.has(clean === '.' ? '' : clean));
        if (!exists) {
          broken.push({ file, line: index + 1, target });
        }
      }
    });
  }
  return broken;
}

/** Os links quebrados dos docs vivos do repositório em `root`. */
export function repoBrokenLinks(root: string): BrokenLink[] {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const docs = new Map(
    liveDocs(tracked).map((path) => [path, readFileSync(posix.join(root, path), 'utf8')])
  );
  return brokenLinks(docs, tracked);
}
