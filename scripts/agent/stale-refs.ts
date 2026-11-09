// Referências ao que o diff tirou (#284, irmã da trama#253): lista os caminhos que o diff
// apagou ou renomeou e as linhas do repositório que ainda os citam, para o agente corrigir no
// mesmo PR. Também procura as pastas que sumiram por inteiro (`pasta/`).
//
//   npm run -s agent:stale-refs                 # desde que a branch saiu da main (como num PR)
//   npm run -s agent:stale-refs -- --base HEAD  # só o que ainda não foi commitado (lote local)
//
// Só leitura. Imprime JSON (`removed` e `references`) e sai com 0; erro do git → código 1 e
// nada no stdout. Identificadores, labels, comandos e nomes de regra não entram: ficam no passo
// manual do roteiro (`git grep -n`).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveBase } from './diff-source.ts';

/** Pastas congeladas (histórico e specs antigas): citar caminho velho lá é esperado, como na #280. */
export const FROZEN_DIRS = ['docs/history/', 'docs/specs/'];

export type StaleReference = { ref: string; file: string; line: number; text: string };

const git = (args: string[], cwd: string, okCodes: number[] = [0]): string => {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status !== undefined && okCodes.includes(status)) {
      return String((error as { stdout?: unknown }).stdout ?? '');
    }
    throw error;
  }
};

/** Caminhos apagados ou renomeados (o nome antigo) desde a base, inclusive no que não foi commitado. */
export function removedPaths(base: string, cwd: string): string[] {
  const fields = git(['diff', '--name-status', '-z', '-M', '--diff-filter=DR', base, '--'], cwd)
    .split('\0')
    .filter(Boolean);
  const removed: string[] = [];
  for (let i = 0; i < fields.length; i++) {
    const status = fields[i] as string;
    removed.push(fields[i + 1] as string);
    i += status.startsWith('R') ? 2 : 1;
  }
  return [...new Set(removed)].filter((path) => !existsSync(join(cwd, path))).sort();
}

/** O que procurar: cada caminho tirado e cada pasta dele que não existe mais (com `/` no fim). */
export function needlesFor(removed: readonly string[], cwd: string): string[] {
  const needles = new Set(removed);
  for (const path of removed) {
    for (let dir = dirname(path); dir !== '.' && dir !== '/'; dir = dirname(dir)) {
      if (existsSync(join(cwd, dir))) {
        break;
      }
      needles.add(`${dir}/`);
    }
  }
  return [...needles].sort();
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A linha cita o caminho como caminho, não como pedaço de outro nome: antes, nada de letra,
 * dígito, `-`, `_` ou `.`, nem uma pasta (`outra/x` não cita `x`; `./x` e `../x` valem); depois
 * de um arquivo, nada de letra ou dígito.
 */
export function citesPath(text: string, needle: string): boolean {
  const tail = needle.endsWith('/') ? '' : '(?![\\w])';
  return new RegExp(`(?<![\\w.-])(?<![\\w-]/)${escapeRegExp(needle)}${tail}`).test(text);
}

/** Linhas (rastreadas e novas, fora das pastas congeladas) que citam a agulha. */
function grep(needle: string, cwd: string): { file: string; line: number; text: string }[] {
  const out = git(
    [
      'grep',
      '-n',
      '-z',
      '-I',
      '-F',
      '--untracked',
      '--no-color',
      '-e',
      needle,
      '--',
      '.',
      ...FROZEN_DIRS.map((dir) => `:(exclude)${dir}`),
    ],
    cwd,
    [1]
  );
  return out
    .split('\n')
    .filter(Boolean)
    .map((row) => {
      const [file = '', line = '0', ...rest] = row.split('\0');
      return { file, line: Number(line), text: rest.join('\0') };
    })
    .filter((hit) => citesPath(hit.text, needle));
}

/** Cada linha sai uma vez, atribuída à agulha mais longa (a mais específica) que ela cita. */
export function staleReferences(
  base: string,
  cwd = '.'
): { removed: string[]; references: StaleReference[] } {
  const removed = removedPaths(base, cwd);
  const byLine = new Map<string, StaleReference>();
  for (const ref of needlesFor(removed, cwd)) {
    for (const hit of grep(ref, cwd)) {
      const key = `${hit.file}:${hit.line}`;
      const seen = byLine.get(key);
      if (!seen || ref.length > seen.ref.length) {
        byLine.set(key, { ref, ...hit, text: hit.text.trim() });
      }
    }
  }
  const references = [...byLine.values()].sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line
  );
  return { removed, references };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = staleReferences(resolveBase(process.argv));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(
      `agent:stale-refs: ${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exit(1);
  }
}
