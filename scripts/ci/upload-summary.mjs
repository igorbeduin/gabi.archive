// Resumo do job "Deploy web (beta)" (#518, ADR 018): o id da versão enviada e a URL do beta, lidos
// da saída estruturada do wrangler (`WRANGLER_OUTPUT_FILE_PATH`, uma linha JSON por evento; o
// `versions upload` grava um evento `version-upload`). Imprime o markdown do resumo; o workflow o
// acrescenta ao `$GITHUB_STEP_SUMMARY`.
//
//   node scripts/ci/upload-summary.mjs <arquivo da saída do wrangler> <sha>
//
// Só o id (uuid) e a URL (o alias `beta` do Worker `gabi-archive`) saem do arquivo, conferidos por
// formato: nenhum outro texto da saída vai para o resumo. Sem eles, o resumo diz o que faltou e
// emite um aviso no log do job; o upload em si já terminou (o passo anterior), e é a promoção
// (`promote.mjs`) que confere de novo a versão do alias.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_BETA_ORIGIN } from '../../packages/catalog/src/cloudflare-account.ts';

export const BETA_URL = SITE_BETA_ORIGIN;
const VERSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{40}$/;

/** O último evento `version-upload` do arquivo, ou `null`. Linhas que não são JSON são puladas. */
export function lastUpload(text) {
  const events = String(text ?? '')
    .split('\n')
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  return events.filter((event) => event?.type === 'version-upload').at(-1) ?? null;
}

/** O id e a URL do beta, cada um só quando tem o formato esperado; os problemas, em texto. */
export function uploadFacts(text) {
  const event = lastUpload(text);
  const versionId = VERSION_ID.test(event?.version_id ?? '') ? event.version_id : null;
  const aliasUrl = event?.preview_alias_url === BETA_URL ? BETA_URL : null;
  const problems = [];
  if (!event) {
    problems.push('a saída do wrangler não tem o evento `version-upload`');
  }
  if (event && !versionId) {
    problems.push('o evento `version-upload` não traz um id de versão');
  }
  if (event && !aliasUrl) {
    problems.push(`a URL do alias não é ${BETA_URL} (o alias beta não andou?)`);
  }
  return { versionId, aliasUrl, problems };
}

/** O markdown do resumo do job. */
export function summaryMarkdown({ versionId, aliasUrl, problems }, sha) {
  const commit = SHA.test(sha ?? '') ? `\`${sha}\`` : '(sha inválido)';
  return [
    '### Beta do site (ADR 018)',
    '',
    `- Commit: ${commit}`,
    `- Versão: ${versionId ? `\`${versionId}\`` : 'não lida'}`,
    `- Beta: ${aliasUrl ?? 'não lido'}`,
    '- Produção: sem mudança (só o dono promove, `/promover`)',
    ...problems.map((problem) => `- Atenção: ${problem}; confira no dashboard do Worker.`),
    '',
  ].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, sha] = process.argv.slice(2);
  let text = '';
  try {
    text = readFileSync(file ?? '', 'utf8');
  } catch {
    text = '';
  }
  const facts = uploadFacts(text);
  process.stdout.write(summaryMarkdown(facts, sha));
  for (const problem of facts.problems) {
    process.stderr.write(`::warning title=Deploy web (beta)::${problem}\n`);
  }
}
