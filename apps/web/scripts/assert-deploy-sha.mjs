// Antes do build do `upload:beta` e do `deploy:emergencia` (#516, ADR 018): o `DEPLOY_SHA` é um sha
// completo, o worktree está limpo e o HEAD é esse sha. Assim a tag e a mensagem da versão dizem
// exatamente o código que foi buildado.
//
//   DEPLOY_SHA=<sha> node scripts/assert-deploy-sha.mjs
import { execFileSync } from 'node:child_process';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function problem(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) {
    return 'defina DEPLOY_SHA com o sha completo do commit (40 caracteres hexadecimais).';
  }
  try {
    if (git('status', '--porcelain') !== '') {
      return 'o worktree tem mudanças: o build sairia de código que não é o do sha.';
    }
    const head = git('rev-parse', 'HEAD');
    return head === sha ? null : `o HEAD é ${head}, não o DEPLOY_SHA ${sha}.`;
  } catch (error) {
    return `não li o git: ${error instanceof Error ? error.message : String(error)}`;
  }
}

const found = problem(process.env.DEPLOY_SHA);
if (found) {
  process.stderr.write(`Envio recusado (#516): ${found}\n`);
  process.exit(1);
}
