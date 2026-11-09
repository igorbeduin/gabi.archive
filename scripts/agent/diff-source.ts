// Diff da execução para `agent:risk` e `agent:checks` (#175, irmã da trama#139): o que mudou desde a base, com as
// mudanças ainda não commitadas e os arquivos novos não rastreados. A base padrão é o ponto em
// que a branch saiu da `main` (`git merge-base origin/main HEAD`), como num PR; `--base HEAD`
// olha só o que ainda não foi commitado (útil num lote local, nunca para a condição de merge).
//
// Configuração do usuário não muda a leitura: prefixos `a/`/`b/`, caminhos sem aspas
// (`core.quotePath=false`), sem renomes nem `textconv`. Falha fechada: o que não dá para ler
// direito vira erro, nunca "nada mudou".
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { ChangedFile, ChangeStatus, InvariantInputs } from './security.ts';
import { parseDiff } from './security.ts';

/** Arquivo não rastreado maior que isto não é lido: o comando falha (fechado). */
export const MAX_UNTRACKED_BYTES = 2 * 1024 * 1024;

const git = (args: string[], cwd?: string): string =>
  execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });

/** `--base <commit>`, validado como commit; sem ele, o merge-base com a `origin/main`. */
export function resolveBase(argv: readonly string[], cwd?: string): string {
  const index = argv.indexOf('--base');
  if (index < 0) {
    return git(['merge-base', 'origin/main', 'HEAD'], cwd).trim();
  }
  const value = argv[index + 1];
  if (!value || value.startsWith('-')) {
    throw new Error('--base precisa de um commit (ex.: origin/main, HEAD)');
  }
  return git(['rev-parse', '--verify', '--end-of-options', `${value}^{commit}`], cwd).trim();
}

const DIFF_FLAGS = [
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--no-renames',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];

/** Status de cada caminho mudado desde a base (rastreados), pelo `--raw`: modo 120000 = link. */
function trackedChanges(base: string, cwd?: string): { path: string; status: ChangeStatus }[] {
  const fields = git(['diff', '--raw', '-z', '--no-renames', base, '--'], cwd).split('\0');
  const changes: { path: string; status: ChangeStatus }[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const meta = (fields[i] as string).replace(/^:/, '').split(' ');
    const path = fields[i + 1] as string;
    const dstMode = meta[1] ?? '';
    const letter = meta[4] ?? '';
    let status: ChangeStatus = 'M';
    if (dstMode === '120000' || letter === 'T') {
      status = 'L';
    } else if (letter === 'D' || letter === 'A') {
      status = letter;
    }
    if (path) {
      changes.push({ path, status });
    }
  }
  return changes;
}

/** Diff da execução: todo caminho mudado (inclusive apagados e links) e o texto unificado. */
export function readChanges(base: string, cwd = '.'): { files: ChangedFile[]; diff: string } {
  let diff = git(['diff', ...DIFF_FLAGS, base, '--'], cwd);
  const added = new Map(parseDiff(diff).map((file) => [file.path, file.lines.map((l) => l.text)]));
  const files: ChangedFile[] = trackedChanges(base, cwd).map(({ path, status }) => ({
    path,
    status,
    added: added.get(path) ?? [],
  }));
  const untracked = git(['ls-files', '--others', '--exclude-standard', '-z'], cwd)
    .split('\0')
    .filter(Boolean);
  for (const path of untracked) {
    const stat = lstatSync(join(cwd, path));
    if (!stat.isFile()) {
      // Link simbólico, FIFO ou outro: nunca é lido (poderia apontar para fora do repositório).
      files.push({ path, status: 'L', added: [] });
      continue;
    }
    if (stat.size > MAX_UNTRACKED_BYTES) {
      throw new Error(`${path}: arquivo não rastreado grande demais para conferir`);
    }
    const lines = readFileSync(join(cwd, path), 'utf8').split('\n');
    if (lines.at(-1) === '') {
      lines.pop();
    }
    files.push({ path, status: 'A', added: lines });
    diff += `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n`;
  }
  return { files, diff };
}

/** O arquivo como estava na base (`null` se não existia). */
export function readAtBase(base: string, path: string, cwd?: string): string | null {
  try {
    return git(['show', `${base}:${path}`], cwd);
  } catch {
    return null;
  }
}

/** O arquivo atual do disco, sem seguir link: link, pasta ou ausente → `null`. */
function readRegular(path: string, cwd: string): string | null {
  try {
    return lstatSync(join(cwd, path)).isFile() ? readFileSync(join(cwd, path), 'utf8') : null;
  } catch {
    return null;
  }
}

/**
 * O `AGENTS.md` da base: ausente → `null` (vira `edit`); erro do git lança, como os outros erros
 * de infraestrutura do `agent:risk` (alto/completo, sem virar o motivo).
 */
function agentsAtBase(base: string, cwd: string): string | null {
  const entry = git(['ls-tree', base, '--', 'AGENTS.md'], cwd);
  return entry.startsWith('100') ? git(['show', `${base}:AGENTS.md`], cwd) : null;
}

/** Tipo e alvo do `CLAUDE.md` na base, pelo git: `link:<alvo>`, `file` ou `null` (ausente). */
function claudeAtBase(base: string, cwd: string): string | null {
  const entry = git(['ls-tree', '-z', base, '--', 'CLAUDE.md'], cwd).split('\0')[0] ?? '';
  if (!entry) {
    return null;
  }
  const mode = entry.split(' ')[0];
  return mode === '120000' ? `link:${readAtBase(base, 'CLAUDE.md', cwd) ?? ''}` : 'file';
}

/** Tipo e alvo do `CLAUDE.md` agora, sem seguir o link. */
function claudeNow(cwd: string): string | null {
  try {
    const stat = lstatSync(join(cwd, 'CLAUDE.md'));
    return stat.isSymbolicLink() ? `link:${readlinkSync(join(cwd, 'CLAUDE.md'))}` : 'file';
  } catch {
    return null;
  }
}

/**
 * Teste citado por uma invariante (#247): arquivo regular rastreado (lido do índice do git, não
 * do disco), com `.test.` ou `.spec.` no nome, que diz "Invariante N".
 */
export function citedTestCheck(cwd = '.'): (path: string, invariant: number) => boolean {
  return (path, invariant) => {
    if (!/\.(?:test|spec)\./.test(path.split('/').at(-1) ?? '')) {
      return false;
    }
    try {
      const [meta = '', listed] = git(
        ['ls-files', '-s', '-z', '--', `:(literal)${path}`],
        cwd
      ).split('\t');
      if (!/^100(?:644|755) /.test(meta) || listed !== `${path}\0`) {
        return false;
      }
      const text = git(['show', `:${path}`], cwd);
      return new RegExp(`invariante ${invariant}(?!\\d)`, 'i').test(text);
    } catch {
      return false;
    }
  };
}

/** Seção "Segurança" e `CLAUDE.md` na base e agora, para o sinal de invariante do `agent:risk`. */
export function readInvariantInputs(base: string, cwd = '.'): InvariantInputs {
  return {
    section: {
      before: agentsAtBase(base, cwd),
      after: readRegular('AGENTS.md', cwd),
      isCitedTest: citedTestCheck(cwd),
    },
    claudeLink: { before: claudeAtBase(base, cwd), after: claudeNow(cwd) },
  };
}
