// Antes do build do `upload:beta` e do `deploy:emergencia` (#516, ADR 018): o `DEPLOY_SHA` é um sha
// completo, o worktree está limpo e o HEAD é esse sha. Assim a tag e a mensagem da versão dizem
// exatamente o código que foi buildado.
// O build também não leva nada de fora do sha (#765): nenhum `PUBLIC_*` no ambiente e nenhum `.env*`
// não rastreado (ignorado pelo git, ele não aparece no `git status`) em `apps/web`, que o Vite leria.
// Com `--emergencia` (o `deploy:emergencia`), recusa também quando acha um agente no ambiente: só o
// dono faz o deploy de emergência (invariante 7). O `upload:beta` não tem essa trava: roda no CI e
// no caminho 2.3 do `/publicar-lote`, pelo dono.
// A conta é sempre a do `packages/catalog/src/cloudflare-account.ts` (#834, #836): fora do Actions
// (na emergência, sempre) o `CLOUDFLARE_ACCOUNT_ID` é obrigatório, porque sem ele o wrangler cai no
// alias `CF_ACCOUNT_ID` ou na conta do cache dele; e um `CF_ACCOUNT_ID` de outra conta recusa sempre.
//
//   DEPLOY_SHA=<sha> node scripts/assert-deploy-sha.mjs [--emergencia]
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { CLOUDFLARE_ACCOUNT_ID } from '../../../packages/catalog/src/cloudflare-account.ts';

/** As mesmas de `AGENT_VARS` do `scripts/ci/promote.mjs` (o teste confere). */
const AGENT_VARS = ['CLAUDECODE', 'CLAUDE_CODE', 'AI_AGENT'];

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/**
 * Os `.env*` de `apps/web` (o diretório de onde o npm roda o script, e de onde o Vite lê) que não
 * vêm do sha: não rastreados, ignorados ou não.
 */
function strayEnvFiles() {
  const tracked = new Set(git('ls-files', '--', '.env*').split('\n').filter(Boolean));
  return readdirSync('.').filter((name) => name.startsWith('.env') && !tracked.has(name));
}

/** Mostra o valor do ambiente só com o formato de um account ID, nunca outra coisa colada ali. */
const shownAccount = (value) =>
  /^[0-9a-f]{32}$/.test(value) ? value : 'um valor fora do formato de account ID';

/**
 * A conta do ambiente contra a do módulo (#834, #836); `null` se está certa. O wrangler escolhe a
 * conta pelo `CLOUDFLARE_ACCOUNT_ID`, depois pelo alias `CF_ACCOUNT_ID` e por fim pelo cache dele.
 */
function accountProblem(env, emergency) {
  // O alias antigo só vale sem a variável, mas um de outra conta no shell recusa em qualquer modo:
  // é sinal de ambiente da conta antiga.
  const alias = env.CF_ACCOUNT_ID;
  if (alias && alias !== CLOUDFLARE_ACCOUNT_ID) {
    return `CF_ACCOUNT_ID no ambiente é ${shownAccount(alias)}, não ${CLOUDFLARE_ACCOUNT_ID}, a conta do packages/catalog/src/cloudflare-account.ts; tire-o do ambiente.`;
  }
  // Vazia conta como ausente (o wrangler também a ignora). O resto vale exato: o wrangler recebe o
  // valor cru e recusa um com espaço, então a trava recusa antes do build.
  const value = env.CLOUDFLARE_ACCOUNT_ID;
  if (!value) {
    // No Actions o `deploy-web.yml` a define pelo secret; fora dele (a máquina do dono), o wrangler
    // sem ela usaria o alias ou a conta do cache, sem aviso.
    if (emergency) {
      return `defina CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID}: com o login em mais de uma conta, o wrangler não escolhe sozinho.`;
    }
    return env.GITHUB_ACTIONS === 'true'
      ? null
      : `defina CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID}: fora do Actions, sem ela o wrangler usaria o CF_ACCOUNT_ID ou a conta do cache dele.`;
  }
  if (value === CLOUDFLARE_ACCOUNT_ID) {
    return null;
  }
  if (value.trim() === CLOUDFLARE_ACCOUNT_ID) {
    return 'CLOUDFLARE_ACCOUNT_ID no ambiente tem espaço ou quebra de linha em volta, que o wrangler recusa; tire-os.';
  }
  return `CLOUDFLARE_ACCOUNT_ID no ambiente é ${shownAccount(value)}, não ${CLOUDFLARE_ACCOUNT_ID}, a conta do packages/catalog/src/cloudflare-account.ts.`;
}

function problem(sha, env, emergency) {
  const agent = AGENT_VARS.find((name) => env[name] !== undefined);
  if (emergency && agent) {
    return `só o dono faz o deploy de emergência; ${agent} no ambiente indica um agente.`;
  }
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) {
    return 'defina DEPLOY_SHA com o sha completo do commit (40 caracteres hexadecimais).';
  }
  const exported = Object.keys(env)
    .filter((name) => name.startsWith('PUBLIC_'))
    .sort();
  if (exported.length) {
    return `${exported.join(', ')} no ambiente entraria no build; rode com o \`env -u\` do docs/deploy/README.md.`;
  }
  try {
    // `--untracked-files=normal`: um `status.showUntrackedFiles=no` não esconde arquivo novo.
    if (git('status', '--porcelain', '--untracked-files=normal') !== '') {
      return 'o worktree tem mudanças: o build sairia de código que não é o do sha.';
    }
    const stray = strayEnvFiles();
    if (stray.length) {
      return `apps/web tem ${stray.join(', ')}, fora do git, que o build leria; envie de um worktree novo.`;
    }
    const head = git('rev-parse', 'HEAD');
    if (head !== sha) {
      return `o HEAD é ${head}, não o DEPLOY_SHA ${sha}.`;
    }
  } catch (error) {
    return `não li o git: ${error instanceof Error ? error.message : String(error)}`;
  }
  return accountProblem(env, emergency);
}

const found = problem(process.env.DEPLOY_SHA, process.env, process.argv.includes('--emergencia'));
if (found) {
  process.stderr.write(`Envio recusado (#516): ${found}\n`);
  process.exit(1);
}
