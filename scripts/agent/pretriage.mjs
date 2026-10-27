#!/usr/bin/env node
/**
 * Pré-triagem do agente (#147): quais issues em triagem precisam de um
 * comentário de pré-triagem.
 *
 *   npm run -s agent:pretriage    # lê o GitHub pela REST (`gh api repos/…`)
 *
 * Só leitura: não muda label, não comenta. Imprime JSON com `pending` (até 3,
 * da mais antiga para a mais nova, cada uma com o `corpo` que vai na marca) e
 * `current` (as lidas que já têm pré-triagem atualizada). Quem consome: a
 * rotina `/work-next-issue`, passo 8. Falha → código de saída 1 e nada no stdout.
 */
import { execFileSync } from 'node:child_process';
import { slugFromRemote } from './collect.mjs';
import { listPretriage } from './triage.mjs';

/** Do ambiente ou do remote do git; nunca `gh repo view` (GraphQL, 403 na nuvem). */
function repoSlug() {
  return (
    process.env.GITHUB_REPOSITORY ??
    slugFromRemote(execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }))
  );
}

const ghApi = (path) =>
  JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }));

try {
  process.stdout.write(`${JSON.stringify(listPretriage(repoSlug(), ghApi), null, 2)}\n`);
} catch (error) {
  process.stderr.write(
    `agent:pretriage: ${error instanceof Error ? error.message : String(error)}\n`
  );
  process.exit(1);
}
