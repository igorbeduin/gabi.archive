// O `dist` que o `upload:beta` e o `deploy:emergencia` aceitam (#193, #516): o build de produção,
// com o Worker `gabi-archive`.
// Um `dist` dos E2E (banco em `localhost`) ou de `npm run build` sai com `targetEnvironment` vazio
// e o nome `gabi-archive-local`. O CLI é `assert-production-dist.mjs`.
// A origem anunciada (#653) também é conferida no `dist`: um `.env` esquecido não publica um site que
// se anuncia no beta, no admin ou no host antigo. A regra é a mesma do build (`site-origin.ts`).

import { SITE_WORKER_NAME } from '../../../packages/catalog/src/cloudflare-account.ts';
import { DEFAULT_SITE_ORIGIN, siteOriginProblem } from '../src/lib/site-origin.ts';

export const PRODUCTION_WORKER = SITE_WORKER_NAME;

/** O problema do `wrangler.json` gerado pelo build, ou `null` quando é o de produção. */
export function productionDistProblem(config) {
  if (config?.targetEnvironment !== 'production') {
    return `o dist não é o build de produção (targetEnvironment: ${config?.targetEnvironment ?? 'nenhum'}); rode \`npm run build:production\``;
  }
  if (config.name !== PRODUCTION_WORKER) {
    return `o Worker do dist é ${config.name}, não ${PRODUCTION_WORKER}`;
  }
  return null;
}

/** O `site` que o Astro serializa no manifesto do `entry.mjs` (`"site":"https://…"`, com ou sem espaço). */
const SERIALIZED_SITE = /"site"\s*:\s*"([^"]*)"/g;

/**
 * A origem anunciada embutida no `entry.mjs` do `dist` (#653): `{ origin }` quando há uma só, ela
 * passa na regra do build e é o `DEFAULT_SITE_ORIGIN`; `{ problem }` quando não. Nenhuma ou mais de
 * uma é problema: a trava falha fechada se o Astro mudar o formato do manifesto. Igual ao padrão
 * porque só o `upload:beta` e o `deploy:emergencia` chamam esta trava: a `PUBLIC_CANONICAL_ORIGIN` é
 * para builds pontuais e testes, nunca para um deploy.
 */
export function announcedOrigin(entrySource) {
  const found = [...new Set([...entrySource.matchAll(SERIALIZED_SITE)].map((match) => match[1]))];
  if (found.length !== 1) {
    return {
      problem: `achei ${found.length} origens anunciadas no entry.mjs, e não uma (formato do manifesto do Astro mudou?)`,
    };
  }
  const problem = siteOriginProblem(found[0]);
  if (problem) {
    return { problem: `a origem anunciada no dist é recusada: ${problem}` };
  }
  if (found[0] !== DEFAULT_SITE_ORIGIN) {
    return {
      problem: `a origem anunciada no dist é ${found[0]}, não o DEFAULT_SITE_ORIGIN (${DEFAULT_SITE_ORIGIN}). A PUBLIC_CANONICAL_ORIGIN não vale para deploy; no domínio próprio (#97), troca-se o DEFAULT_SITE_ORIGIN em apps/web/src/lib/site-origin.ts`,
    };
  }
  return { origin: found[0] };
}
