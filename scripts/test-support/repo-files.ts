// Os arquivos do repositório que um teste de "todo arquivo" tem de ver (#754).
//
// No modo local, a CI roda antes do commit, quando os arquivos novos da issue ainda não estão
// rastreados: um `git ls-files` puro não os vê, e o teste só falha depois do commit, no lote
// (#745, `ecc8459`). Aqui entram os rastreados e os novos fora do `.gitignore`, no padrão do
// `scripts/ci/tiny-png-fixture.test.mjs`. Por padrão, um rastreado apagado do disco e ainda não
// tirado do índice fica de fora, porque não há o que ler; quem só olha o caminho (a classificação
// do #209) pede `onDiskOnly: false` e continua a vê-lo.
//
// Limite: o `--exclude-standard` também aplica o gitignore global de quem roda. Um arquivo novo
// ignorado só pelo gitignore global do dono fica invisível na CI local; a CI remota, sem esse
// arquivo, o vê depois do push.
//
// Só sintaxe que o Node apaga sozinho: os testes do `node --test` importam este arquivo direto.

import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';

export type RepoFilesOptions = {
  /** Descarta o que não existe no disco (padrão). `false` para quem só olha o caminho. */
  onDiskOnly?: boolean;
  /** Ambiente do `git`; os testes em repositório temporário passam `isolatedGitEnv()`. */
  env?: NodeJS.ProcessEnv;
};

/** Caminhos (a partir de `root`) rastreados e novos não ignorados, sem repetição. */
export function repoFiles(root: string, options: RepoFilesOptions = {}): string[] {
  const { onDiskOnly = true, env = process.env } = options;
  const listed = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
    .split('\0')
    .filter(Boolean);
  const unique = [...new Set(listed)];
  return onDiskOnly ? unique.filter((path) => onDisk(join(root, path))) : unique;
}

/**
 * Ambiente hermético para um repositório git temporário de teste (padrão do
 * `scripts/agent/command.test.mjs`, #121): sem nenhum `GIT_*` herdado (ex.: `GIT_DIR` de um hook),
 * sem a config global nem a do sistema e sem o gitignore global. O `GIT_CONFIG_GLOBAL=/dev/null`
 * não basta para este: sem `core.excludesFile`, o git ainda lê `$XDG_CONFIG_HOME/git/ignore` (ou
 * `~/.config/git/ignore`), por isso o `core.excludesFile=/dev/null` vem pela config do ambiente.
 */
export function isolatedGitEnv(): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  );
  return {
    ...inherited,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.excludesFile',
    GIT_CONFIG_VALUE_0: '/dev/null',
  };
}

/** Existe no disco, inclusive um link simbólico (que não é seguido). */
function onDisk(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}
