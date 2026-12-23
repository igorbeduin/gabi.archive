// Promoção do beta para a produção (#516, ADR 018). Só o dono promove, com o login do wrangler e
// sem token no ambiente: `npm run promote:web -- <sha>` confere tudo e imprime os comandos exatos; só
// com `--executar` eles rodam. O agente roda só a conferência, sem `--executar`, no `/promover`, com
// a ordem do dono no chat (`.claude/commands/promover.md`, #518); com `--executar`, o script recusa
// quando acha um agente no ambiente (`AGENT_VARS`, #765, invariante 7).
// No GitHub Actions (`.github/workflows/promote.yml`, só `workflow_dispatch`, #518), `--actions` é o
// caminho explícito do CI: o wrangler e o build do admin usam o `CLOUDFLARE_API_TOKEN` dos secrets,
// a main e as tags vêm do checkout (sem `git fetch`), todo aviso vira recusa, e a tag `prod/*` não é
// gravada aqui: o nome dela sai no `GITHUB_OUTPUT`, e um segundo job do workflow, sem código do
// repositório, a cria pela API com o único token de escrita do GitHub.
// Falha fechada: dado que falta ou não confere para a promoção, com a razão na saída.
// Lógica pura exportada para o teste (`decide` e os auxiliares); `promote` só junta git, GitHub
// (`gh api`, REST) e wrangler, recebidos de fora para o teste trocar por stubs.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CLOUDFLARE_ACCOUNT_ID,
  SITE_PRODUCTION_ORIGIN,
  SITE_WORKER_NAME,
} from '../../packages/catalog/src/cloudflare-account.ts';
import { deploys, e2eOfRun, verifiedByPr } from './plan.mjs';

export const WORKER = SITE_WORKER_NAME;
export const BETA_ALIAS = 'beta';
/** Tamanho do sha curto que o `upload:beta` grava em `--tag` (`printf %.7s`). */
export const TAG_LENGTH = 7;
/** O `wrangler versions list --json` (4.151.3) devolve só as 10 versões mais novas (#516). */
export const LISTED_VERSIONS = 10;
export const SITE_ORIGIN = SITE_PRODUCTION_ORIGIN;
const PROD_TAG = /^prod\/(\d{4}-\d{2}-\d{2})-(\d+)$/;
/** Configurações fora da versão: o `versions deploy` não as aplica (ADR 018, Consequências). */
const OUT_OF_VERSION_KEYS = ['workers_dev', 'preview_urls', 'routes', 'route', 'triggers'];
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const WRANGLER = './node_modules/.bin/wrangler';
/** O repositório é fixo: nunca vem do ambiente. */
export const REPO = 'igorbeduin/gabi.archive';
/** Só o login do wrangler, nunca o token no ambiente (decisão do dono na #516). */
const TOKEN = 'CLOUDFLARE_API_TOKEN';
/**
 * As credenciais da Cloudflare que o wrangler 4 lê do ambiente (#765): o token, o alias dele e a
 * chave global com o e-mail. Fora o `TOKEN` no `--actions`, nenhuma chega a um filho.
 */
export const CLOUDFLARE_CREDENTIALS = [
  TOKEN,
  'CF_API_TOKEN',
  'CLOUDFLARE_API_KEY',
  'CF_API_KEY',
  'CLOUDFLARE_EMAIL',
  'CF_EMAIL',
];
/**
 * Variáveis que denunciam um agente no ambiente (#765): com uma delas, o `--executar` recusa. O
 * `apps/web/scripts/assert-deploy-sha.mjs` repete a lista (um teste confere que são iguais).
 */
export const AGENT_VARS = ['CLAUDECODE', 'CLAUDE_CODE', 'AI_AGENT'];
/**
 * A conta da Cloudflare de todo wrangler da promoção (#834): a do módulo dos valores da conta. Com
 * o login do dono em mais de uma conta, o wrangler sem ela recusa escolher sozinho. Não é segredo.
 */
export const ACCOUNT_VAR = 'CLOUDFLARE_ACCOUNT_ID';
export const ACCOUNT_ID = CLOUDFLARE_ACCOUNT_ID;
const ACCOUNT_ENV = { [ACCOUNT_VAR]: ACCOUNT_ID };
/** Tokens do GitHub: só o `gh` os recebe (#518). */
const GITHUB_TOKENS = ['GH_TOKEN', 'GITHUB_TOKEN'];
/**
 * O que sai do ambiente de todo build e envio feito na máquina do dono: as credenciais da
 * Cloudflare e as variáveis de build do shell. Fonte única da lista `env -u` do passo 2.3 do
 * `/publicar-lote` e do deploy de emergência (`docs/deploy/README.md`), conferida pelo
 * `scripts/agent/command.test.mjs` (#765); aqui, do build do admin de produção.
 */
export const DEPLOY_UNSET = [
  ...CLOUDFLARE_CREDENTIALS,
  'PUBLIC_DEBUG',
  'PUBLIC_PERF',
  'PUBLIC_MEDIA_BASE_URL',
  'PUBLIC_MEDIA_MANIFEST_BASE',
  // Do site, não do admin; sai por coerência com o `/publicar-lote` (#653).
  'PUBLIC_CANONICAL_ORIGIN',
];
const FLAGS = new Set(['--executar', '--confirmo-triggers', '--confirmo-envio', '--actions']);
/** Escape do `.githooks/pre-push` para a tag `prod/*` (#518): só o push da promoção o leva. */
export const PROD_TAG_ESCAPE = 'GABI_ALLOW_PROD_TAG';

const short = (sha) => sha.slice(0, TAG_LENGTH);
const newestFirst = (a, b) =>
  String(b.metadata?.created_on ?? '').localeCompare(String(a.metadata?.created_on ?? ''));

/** Run do `ci.yml` no push deste sha: concluído em `success`, `quality` e os E2E em `success`. */
export function pushRunGreen(run, jobs) {
  if (run?.status !== 'completed' || run.conclusion !== 'success') {
    return false;
  }
  const quality = jobs.find((j) => j.name === 'quality' && j.status === 'completed');
  return quality?.conclusion === 'success' && e2eOfRun(jobs) === 'success';
}

/**
 * Prova do CI: `push` (run verde do próprio sha), `pr` (o PR com o mesmo tree, como o `plan.mjs`
 * aceita; a promoção sempre publica, então E2E pulado não vale) ou `null`.
 */
export function ciProof({ sha, push, pr }) {
  if (push && pushRunGreen(push.run, push.jobs)) {
    return 'push';
  }
  if (pr && verifiedByPr({ ...pr, sha, deploy: { admin: true, web: true } })) {
    return 'pr';
  }
  return null;
}

/**
 * O CI do push rodou de verdade (o `quality` concluído, com passos) e não ficou verde. Um run
 * recusado sem runner (#499) não tem passos e não conta: aí vale a prova do caminho 2.3.
 */
export function ciRanRed(push) {
  const quality = push?.jobs?.find((j) => j.name === 'quality' && j.status === 'completed');
  return (
    push?.run?.status === 'completed' &&
    (quality?.steps ?? []).length > 0 &&
    !pushRunGreen(push.run, push.jobs)
  );
}

/** Issue aberta `Rerun do CI de <sha curto>` (passo 2.3.5 do `/publicar-lote`). */
export function hasRerunIssue(sha, issues) {
  const title = new RegExp(`^Rerun do CI de ${short(sha)}(?![0-9a-f])`);
  return issues.some(
    (i) =>
      i.state === 'open' &&
      !i.pull_request &&
      i.author_association === 'OWNER' &&
      title.test(i.title)
  );
}

/**
 * Prova do caminho 2.3 do `/publicar-lote` (Actions recusado): a issue de rerun aberta e o status
 * de um lote (`<!-- agent-lote-status -->`) que diz "publicado sem CI do GitHub" com o sha, os dois
 * da conta do dono (`OWNER`). É declarativa: o dono ainda confirma que enviou a versão (ADR 018).
 */
export function rerunProof({ sha, issues, loteComments }) {
  const id = new RegExp(`\\b${short(sha)}`);
  return (
    hasRerunIssue(sha, issues) &&
    loteComments.some(
      ({ body = '', author_association: author }) =>
        author === 'OWNER' &&
        body.includes('<!-- agent-lote-status -->') &&
        /publicado sem CI do GitHub/i.test(body) &&
        id.test(body)
    )
  );
}

/** A versão com tag = sha curto; com duas ou mais, a mais nova. */
export function versionOfSha(sha, versions) {
  const tagged = versions
    .filter((v) => v.annotations?.['workers/tag'] === short(sha))
    .sort(newestFirst);
  return { version: tagged[0] ?? null, duplicates: tagged.length };
}

/**
 * A versão do alias `beta`: a mais nova com `annotations["workers/alias"] === "beta"` (decisão do
 * dono na #516). Sem o campo em nenhuma versão listada, `missing` (falha fechada).
 */
export function betaVersion(versions) {
  if (!versions.some((v) => v.annotations && 'workers/alias' in v.annotations)) {
    return { version: null, missing: true };
  }
  const beta = versions.filter((v) => v.annotations['workers/alias'] === BETA_ALIAS);
  return { version: beta.sort(newestFirst)[0] ?? null, missing: false };
}

/** A versão de produção: o deployment atual com uma só versão em 100%; senão `null`. */
export function productionVersion(deployment) {
  const versions = deployment?.versions ?? [];
  return versions.length === 1 && versions[0].percentage === 100 ? versions[0].version_id : null;
}

/** A última tag `prod/<AAAA-MM-DD>-<n>`, por data e número. */
export function lastProdTag(tags) {
  const parsed = tags
    .map((name) => ({ name, m: PROD_TAG.exec(name) }))
    .filter(({ m }) => m)
    .sort((a, b) => a.m[1].localeCompare(b.m[1]) || Number(a.m[2]) - Number(b.m[2]));
  return parsed.at(-1)?.name ?? null;
}

/** A próxima tag do dia: `prod/<hoje>-<n>`, com `n` depois do maior do dia. */
export function nextProdTag(tags, today) {
  const numbers = tags
    .map((name) => PROD_TAG.exec(name))
    .filter((m) => m && m[1] === today)
    .map((m) => Number(m[2]));
  return `prod/${today}-${Math.max(0, ...numbers) + 1}`;
}

/** Fim de uma string JSON aberta em `start` (o índice depois da aspa que a fecha). */
function stringEnd(text, start) {
  let i = start + 1;
  while (i < text.length && text[i] !== '"') {
    i += text[i] === '\\' ? 2 : 1;
  }
  return i + 1;
}

/** Fim de um comentário de JSONC em `start`, ou `start` se ali não começa comentário. */
function commentEnd(text, start) {
  const pair = text.slice(start, start + 2);
  if (pair === '//') {
    // Como o parser do wrangler (`jsonc-parser`), a linha também acaba num `\r` solto: senão o
    // que vem depois dele sumiria daqui e valeria para o wrangler.
    const end = text.slice(start).search(/[\r\n]/);
    return end < 0 ? text.length : start + end;
  }
  if (pair === '/*') {
    const end = text.indexOf('*/', start + 2);
    // Comentário de bloco sem fim: o resto fica como está e o `JSON.parse` recusa (falha fechada).
    return end < 0 ? start : end + 2;
  }
  return start;
}

/**
 * Percorre `text` fora das strings: `skip(text, i)` diz onde retomar, ou `i` para manter. O trecho
 * pulado vira `filler` (um espaço no comentário, para não juntar os tokens dos dois lados).
 */
function filterOutsideStrings(text, skip, filler = '') {
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] === '"') {
      const end = stringEnd(text, i);
      out += text.slice(i, end);
      i = end;
      continue;
    }
    const next = skip(text, i);
    if (next > i) {
      out += filler;
      i = next;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

/**
 * JSONC → JSON (#586): tira os comentários de linha e de bloco em qualquer ponto da linha, fora das
 * strings, e depois as vírgulas finais antes de `}` ou `]`. O resto do texto não muda.
 */
export function stripJsonc(text) {
  const plain = filterOutsideStrings(text, commentEnd, ' ');
  // Só a vírgula depois de um valor: `[,]` e `{,}` continuam inválidos, como no wrangler.
  const trailing = (t, i) =>
    t[i] === ',' && /^\s*[}\]]/.test(t.slice(i + 1)) && !/[[{,]\s*$/.test(t.slice(0, i));
  return filterOutsideStrings(plain, (t, i) => (trailing(t, i) ? i + 1 : i));
}

/** `wrangler.jsonc` lido como JSONC; `null` se não der para ler (falha fechada). */
export function parseWranglerConfig(text) {
  if (typeof text !== 'string') {
    return null;
  }
  try {
    // `__proto__` vira protótipo no parser do wrangler e chave comum no `JSON.parse`: as duas
    // leituras divergiriam, então o arquivo conta como ilegível (falha fechada).
    return JSON.parse(stripJsonc(text), (key, value) => {
      if (key === '__proto__') {
        throw new Error('chave __proto__');
      }
      return value;
    });
  } catch {
    return null;
  }
}

/**
 * Chaves fora da versão que mudaram entre a última produção e o sha, no topo e no
 * `env.production`. Sem uma das duas configurações (primeira promoção, arquivo ilegível), conta
 * como mudança: só o dono sabe se o `triggers deploy` já foi feito.
 */
export function outOfVersionChanges(before, after) {
  if (!before || !after) {
    return ['apps/web/wrangler.jsonc sem base para comparar'];
  }
  const scopes = [
    ['', before, after],
    ['env.production.', before.env?.production ?? {}, after.env?.production ?? {}],
  ];
  return scopes.flatMap(([prefix, a, b]) =>
    OUT_OF_VERSION_KEYS.filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key])).map(
      (key) => `${prefix}${key}`
    )
  );
}

/** Lista de versões do `wrangler versions list --json`; erro se não tiver o formato esperado. */
export function parseVersions(text) {
  const versions = JSON.parse(text);
  if (!Array.isArray(versions) || versions.some((v) => !v?.id || !v.metadata?.created_on)) {
    throw new Error('saída do `wrangler versions list --json` fora do formato esperado');
  }
  return versions;
}

/** Deployment do `wrangler deployments status --json`; erro se não tiver o formato esperado. */
export function parseDeployment(text) {
  const deployment = JSON.parse(text);
  if (!Array.isArray(deployment?.versions)) {
    throw new Error('saída do `wrangler deployments status --json` fora do formato esperado');
  }
  return deployment;
}

/** Erros, avisos e notas de uma promoção; cada conferência acrescenta aos três. */
const report = () => ({ errors: [], warnings: [], notes: [] });

/** O sha está na main e tem prova (CI verde, ou o caminho 2.3 confirmado pelo dono). */
function checkProof(facts, options, out) {
  if (!facts.onMain) {
    out.errors.push(`${facts.sha} não está na origin/main: só um sha da main é promovido.`);
  }
  if (facts.afterLastProd === false) {
    out.errors.push(
      `${facts.sha} não descende da última produção (${facts.lastProdTag}): a promoção nunca volta para trás; para voltar, use o rollback por id.`
    );
  }
  if (facts.ci) {
    out.notes.push(
      facts.ci === 'push' ? 'CI verde no push, com os E2E.' : 'CI verde no PR com o mesmo tree.'
    );
  } else if (facts.ciError) {
    out.errors.push(
      `Sem prova: a leitura do CI no GitHub falhou (${facts.ciError}); nada prova que o CI do push não ficou vermelho.`
    );
  } else if (facts.rerun && facts.ciPending) {
    out.errors.push(
      'O run do push mais recente ainda não terminou (rerun em andamento): espere ele concluir e repita.'
    );
  } else if (facts.rerun && facts.ciRed) {
    out.errors.push(
      'O CI do push rodou e não ficou verde: a prova do caminho 2.3 não vale mais (corrija num lote novo).'
    );
  } else if (facts.rerun && options.confirmUpload) {
    out.warnings.push(
      'Prova do caminho 2.3 (sem CI do GitHub), confirmada pelo dono. Com o Actions de volta, promova só depois do rerun verde.'
    );
  } else if (facts.rerun) {
    out.errors.push(
      'Sem CI verde, só a prova do caminho 2.3 (issue de rerun aberta e lote "publicado sem CI do GitHub"). Confira que foi você quem enviou a versão e repita com --confirmo-envio.'
    );
  } else {
    out.errors.push(
      'Sem prova: nenhum run do ci.yml verde com `quality` e os passos `E2E site`/`E2E admin` em success (nem no push, nem no PR com o mesmo tree), e sem a prova do caminho 2.3.'
    );
  }
}

/** A versão da tag do sha: avisa duplicata e exige o sha completo na mensagem. */
function checkTaggedVersion(sha, version, duplicates, out) {
  if (duplicates > 1) {
    out.warnings.push(
      `${duplicates} versões com a tag ${short(sha)}: usa a mais nova (${version.id}).`
    );
  }
  // A tag é só o prefixo de 7 caracteres: o `upload:beta` grava o sha completo na mensagem, e é
  // ela que prova que a versão é deste commit e não de outro com o mesmo prefixo (#518).
  if (version.annotations?.['workers/message'] !== sha) {
    out.errors.push(
      `A versão ${version.id} (tag ${short(sha)}) não traz o sha completo ${sha} na mensagem (\`workers/message\`): pode ser de outro commit com o mesmo prefixo.`
    );
  }
}

/**
 * A versão do site a promover: a da tag do sha, que tem de ser a do alias `beta`, e a produção
 * atual (alvo do rollback). Devolve `{ id, productionId }`, ou `null` quando não há o que promover
 * no site ou algo não confere (o erro fica em `out`).
 */
function checkSite(facts, out) {
  const versions = facts.versions ?? [];
  const { version, duplicates } = versionOfSha(facts.sha, versions);
  const beta = betaVersion(versions);
  const productionId = productionVersion(facts.deployment);
  if (!version) {
    out.errors.push(
      `Versão ausente: nenhuma versão do Worker ${WORKER} com a tag ${short(facts.sha)} entre as ${LISTED_VERSIONS} listadas. Se o sha só mexeu no admin depois do último upload, promova antes o sha da versão do beta.`
    );
  } else {
    checkTaggedVersion(facts.sha, version, duplicates, out);
  }
  if (beta.missing) {
    out.errors.push(
      'Nenhuma versão listada traz a anotação `workers/alias`: não dá para saber qual versão o alias beta serve (confira o formato, #519).'
    );
  } else if (version && beta.version?.id !== version.id) {
    out.errors.push(
      `A versão ${version.id} não é a do alias beta (${beta.version?.id ?? 'nenhuma listada'}): a produção só recebe o que o beta serviu.`
    );
  }
  if (!productionId) {
    out.errors.push(
      'Produção sem uma única versão em 100% (ou `deployments status` sem dados): confira no dashboard antes de promover.'
    );
    return null;
  }
  if (!versions.some((v) => v.id === productionId)) {
    out.warnings.push(
      `A versão de produção (${productionId}, alvo do rollback) não está entre as ${LISTED_VERSIONS} versões listadas. A Cloudflare só volta para as 100 mais recentes: confira no dashboard quantas versões vieram depois dela.`
    );
  }
  if (version && productionId === version.id) {
    out.notes.push(`O site já está na versão ${version.id} em produção: pula o site.`);
    return null;
  }
  return version ? { id: version.id, productionId } : null;
}

/** Configuração fora da versão mudada desde a última produção: para até o `--confirmo-triggers`. */
function checkTriggers(facts, options, since, out) {
  const changed = outOfVersionChanges(facts.wranglerBefore, facts.wranglerAfter);
  if (!changed.length) {
    return;
  }
  const how = `O dono roda \`${ACCOUNT_VAR}=${ACCOUNT_ID} npx wrangler triggers deploy --env production\` em apps/web (o \`versions deploy\` não aplica ${changed.join(', ')}).`;
  if (options.confirmTriggers) {
    out.warnings.push(`Configuração fora da versão mudou desde ${since}, confirmada. ${how}`);
  } else {
    out.errors.push(
      `Configuração fora da versão mudou desde ${since}: ${changed.join(', ')}. ${how} Depois repita com --confirmo-triggers.`
    );
  }
}

/** No Actions o token fica (é a credencial do CI); na máquina do dono, nunca. */
const withoutToken = (names, actions) => (actions ? names.filter((n) => n !== TOKEN) : names);

const adminDeploy = (sha, { where, actions = false } = {}) => ({
  argv: ['npm', '-w', '@gabi/admin', 'run', 'pages:deploy', '--', '--commit-hash', sha],
  env: { ...ACCOUNT_ENV, PUBLIC_SITE_ORIGIN: SITE_ORIGIN },
  unset: withoutToken(DEPLOY_UNSET, actions),
  ...(where ? { where } : {}),
});

/**
 * Grava a tag `prod/*`: `git tag` e `git push` com o escape do hook. No Actions, nenhum comando:
 * o job seguinte do `promote.yml` a cria pela API, com o nome que este script põe no
 * `GITHUB_OUTPUT`.
 */
function tagCommands(tag, sha, { actions }) {
  if (actions) {
    return [];
  }
  return [
    { argv: ['git', 'tag', tag, sha] },
    { argv: ['git', 'push', 'origin', `refs/tags/${tag}`], env: { [PROD_TAG_ESCAPE]: '1' } },
  ];
}

/**
 * Os comandos da promoção, na ordem, e o rollback correspondente (só impresso, sempre com id e
 * sempre na máquina do dono, sem o token).
 */
function buildCommands(facts, site, admin, { actions = false } = {}) {
  const { sha } = facts;
  const commands = [];
  const rollback = [];
  if (site) {
    const worker = ['--name', WORKER, '-y', '--message'];
    commands.push({
      argv: [WRANGLER, 'versions', 'deploy', `${site.id}@100%`, ...worker, `promote ${sha}`],
      env: ACCOUNT_ENV,
      unset: withoutToken([TOKEN], actions),
    });
    rollback.push({
      argv: [WRANGLER, 'rollback', site.productionId, ...worker, `rollback de ${sha}`],
      env: ACCOUNT_ENV,
      unset: [TOKEN],
    });
  }
  if (admin) {
    commands.push(adminDeploy(sha, { actions }));
    if (facts.lastProdSha) {
      rollback.push(
        adminDeploy(facts.lastProdSha, {
          where: `num worktree limpo em ${facts.lastProdSha} (${facts.lastProdTag})`,
        })
      );
    }
  }
  const tag = nextProdTag(facts.tags ?? [], facts.today);
  commands.push(...tagCommands(tag, sha, { actions }));
  return { commands, rollback, tag };
}

/**
 * A decisão inteira, a partir dos fatos já lidos. Devolve os erros (qualquer um para a promoção),
 * os avisos, os comandos a executar e o rollback correspondente (só impresso).
 */
export function decide(facts, options = {}) {
  const out = report();
  const since = facts.lastProdTag ?? 'o início (nenhuma tag prod/*)';
  const deploy = deploys(facts.files);
  checkProof(facts, options, out);
  const site = deploy.web ? checkSite(facts, out) : null;
  if (!deploy.web) {
    out.notes.push(`O diff desde ${since} não mexe no site: pula o site.`);
  }
  checkTriggers(facts, options, since, out);
  if (deploy.admin && (facts.head !== facts.sha || !facts.clean)) {
    const message = `O admin é buildado deste worktree: rode num worktree limpo da main em ${facts.sha}.`;
    (options.executar ? out.errors : out.warnings).push(message);
  }
  if (deploy.admin && !facts.lastProdSha) {
    out.warnings.push(
      'Sem tag prod/* anterior: não há rollback do admin a imprimir. Anote o deployment de produção atual do Pages (dashboard) antes de promover.'
    );
  }
  if (!site && !deploy.admin && !out.errors.length) {
    out.errors.push(`Nada a promover desde ${since}.`);
  }
  if (options.actions) {
    // No Actions ninguém lê o aviso antes de a produção mudar: todo aviso vira recusa, e o caso
    // vai pelo comando local, onde o dono confere (#518).
    out.errors.push(
      ...out.warnings.map((w) => `No Actions, aviso vira recusa (use o comando local): ${w}`)
    );
    out.warnings = [];
  }
  return { ...out, ...buildCommands(facts, site, deploy.admin, { actions: options.actions }) };
}

/** Comando como o dono o digitaria, na raiz do repositório. */
export function formatCommand({ argv, env = {}, unset = [] }) {
  const quote = (arg) => (/^[\w@%./:=+-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`);
  const prefix = [
    ...(unset.length ? ['env', ...unset.flatMap((name) => ['-u', name])] : []),
    ...Object.entries(env).map(([key, value]) => `${key}=${quote(value)}`),
  ];
  return [...prefix, ...argv.map(quote)].join(' ');
}

/** Lê os fatos da promoção: git, GitHub e wrangler, todos de `deps`. */
export async function gather(input, deps) {
  const { git, gh, wrangler } = deps;
  const tryGit = (...args) => {
    try {
      return git(...args);
    } catch {
      return null;
    }
  };
  const sha = tryGit('rev-parse', '--verify', `${input}^{commit}`);
  if (!sha) {
    return { sha: input, unknown: true };
  }
  const onMain = tryGit('merge-base', '--is-ancestor', sha, 'origin/main') !== null;
  const tags = (tryGit('tag', '--list', 'prod/*') ?? '').split('\n').filter(Boolean);
  const lastTag = lastProdTag(tags);
  const lastProdSha = lastTag ? tryGit('rev-list', '-n', '1', lastTag) : null;
  // Sem a última produção, ou com ela fora da história do sha, os dois apps (lado seguro).
  const linear = lastProdSha && tryGit('merge-base', '--is-ancestor', lastProdSha, sha) !== null;
  const files = linear
    ? (tryGit('diff', '--name-only', lastProdSha, sha) ?? '').split('\n').filter(Boolean)
    : null;
  const config = (ref) => parseWranglerConfig(tryGit('show', `${ref}:apps/web/wrangler.jsonc`));

  // Falha fechada (#765): uma leitura do CI que falha no meio não vira "o CI não ficou vermelho".
  const { ci, ciRed, ciPending, ciError } = await readCiProof(sha, gh).catch((error) => ({
    ci: null,
    ciError: error instanceof Error ? error.message : String(error),
  }));
  const rerun = ci ? false : await readRerunProof(sha, gh).catch(() => false);

  let versions = null;
  let deployment = null;
  if (deploys(files).web) {
    try {
      versions = parseVersions(wrangler(['versions', 'list', '--name', WORKER, '--json']));
      deployment = parseDeployment(wrangler(['deployments', 'status', '--name', WORKER, '--json']));
    } catch (error) {
      return { sha, wranglerError: error.message };
    }
  }
  return {
    sha,
    onMain,
    // Sem tag prod/* (primeira promoção), não há o que conferir.
    afterLastProd: lastProdSha ? Boolean(linear) : !lastTag,
    ci,
    ciRed: Boolean(ciRed),
    ciPending: Boolean(ciPending),
    ciError: ciError ?? null,
    rerun,
    tags,
    lastProdTag: lastTag,
    lastProdSha,
    files,
    wranglerBefore: lastProdSha ? config(lastProdSha) : null,
    wranglerAfter: config(sha),
    versions,
    deployment,
    head: tryGit('rev-parse', 'HEAD'),
    // `--untracked-files=normal`: um `status.showUntrackedFiles=no` não esconde arquivo novo (#765).
    clean: tryGit('status', '--porcelain', '--untracked-files=normal') === '',
    today: deps.today(),
  };
}

const latest = (runs) =>
  [...runs].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];

async function readCiProof(sha, gh) {
  const runs = (await gh(`actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&per_page=20`))
    .workflow_runs;
  const run = latest(runs ?? []);
  const push = run
    ? { run, jobs: (await gh(`actions/runs/${run.id}/jobs?filter=latest`)).jobs ?? [] }
    : null;
  const pulls = await gh(`commits/${sha}/pulls`);
  const merged = pulls.find((p) => p.merged_at && p.merge_commit_sha === sha);
  let pr = null;
  if (merged) {
    const [commit, head, prRuns] = await Promise.all([
      gh(`git/commits/${sha}`),
      gh(`git/commits/${merged.head.sha}`),
      gh(
        `actions/workflows/ci.yml/runs?head_sha=${merged.head.sha}&event=pull_request&per_page=20`
      ),
    ]);
    const prRun = latest(prRuns.workflow_runs ?? []);
    pr = {
      tree: commit.tree?.sha,
      pulls,
      headTree: head.tree?.sha,
      run: prRun,
      jobs: prRun ? ((await gh(`actions/runs/${prRun.id}/jobs?filter=latest`)).jobs ?? []) : [],
    };
  }
  return {
    ci: ciProof({ sha, push, pr }),
    ciRed: ciRanRed(push),
    // O run do push mais recente ainda não concluiu (um rerun em andamento, #765).
    ciPending: Boolean(push && push.run.status !== 'completed'),
  };
}

/** Todas as issues abertas, página a página (mais de 100 não esconde a de rerun). */
async function openIssues(gh) {
  const issues = [];
  for (let page = 1; ; page++) {
    const batch = await gh(`issues?state=open&per_page=100&page=${page}`);
    issues.push(...batch);
    if (batch.length < 100) {
      return issues;
    }
  }
}

async function readRerunProof(sha, gh) {
  const issues = await openIssues(gh);
  if (!hasRerunIssue(sha, issues)) {
    return false;
  }
  const lotes = await gh('issues?labels=agent-lote&state=all&sort=updated&per_page=10');
  const comments = await Promise.all(
    lotes.map((lote) => gh(`issues/${lote.number}/comments?per_page=100`))
  );
  return rerunProof({ sha, issues, loteComments: comments.flat() });
}

function parseArgs(argv) {
  const positional = argv.filter((a) => !a.startsWith('--'));
  const unknown = argv.filter((a) => a.startsWith('--') && !FLAGS.has(a));
  return {
    sha: positional.length === 1 ? positional[0] : null,
    unknown,
    options: {
      executar: argv.includes('--executar'),
      confirmTriggers: argv.includes('--confirmo-triggers'),
      confirmUpload: argv.includes('--confirmo-envio'),
      actions: argv.includes('--actions'),
    },
  };
}

/** Imprime a conferência e os comandos; `false` se a promoção foi recusada. */
function printPlan(facts, result, log) {
  log(`Promoção de ${facts.sha} (última produção: ${facts.lastProdTag ?? 'nenhuma'})`);
  for (const note of result.notes) {
    log(`- ${note}`);
  }
  for (const warning of result.warnings) {
    log(`Aviso: ${warning}`);
  }
  for (const error of result.errors) {
    log(`Recusado: ${error}`);
  }
  if (result.errors.length) {
    return false;
  }
  log('Comandos (na raiz do repositório):');
  for (const command of result.commands) {
    log(`  ${formatCommand(command)}`);
  }
  log('Rollback correspondente (só para registro, sempre com id):');
  for (const command of result.rollback) {
    log(`  ${formatCommand(command)}${command.where ? `  # ${command.where}` : ''}`);
  }
  return true;
}

/** Quem chama não pode rodar com estas opções: a razão, ou `null`. Antes de qualquer comando. */
function callerRefusal(options, deps) {
  // Só o dono executa (#765, invariante 7): com um agente no ambiente, o `--executar` recusa. Sem
  // `--executar`, a conferência do `/promover` roda normal.
  const agent = AGENT_VARS.find((name) => deps.env?.[name] !== undefined);
  if (options.executar && agent) {
    return `só o dono executa a promoção; ${agent} no ambiente indica um agente. Rode sem --executar para a conferência.`;
  }
  // `GITHUB_ACTIONS=true` se forja com uma variável de ambiente: a conferência protege contra
  // engano, não é trava. O agente nunca passa `--actions` nem define `GITHUB_ACTIONS` (roteiro,
  // "Nunca"; `docs/security/threat-model.md`).
  if (options.actions && !(deps.actions && deps.output)) {
    return '--actions só vale no GitHub Actions (promote.yml), com GITHUB_ACTIONS=true e GITHUB_OUTPUT.';
  }
  return accountRefusal(deps.env);
}

/**
 * Um `CLOUDFLARE_ACCOUNT_ID` no ambiente que não é o do módulo (#834): falha fechada, antes de
 * qualquer leitura. Ausente ou igual segue (os filhos recebem o do módulo). O valor do ambiente só
 * aparece na mensagem com o formato de um account ID, para nunca imprimir outra coisa colada ali.
 */
export function accountRefusal(env) {
  // Vazia conta como ausente: os filhos recebem a do módulo de qualquer jeito.
  const value = env?.[ACCOUNT_VAR]?.trim();
  if (!value || value === ACCOUNT_ID) {
    return null;
  }
  const shown = /^[0-9a-f]{32}$/.test(value)
    ? value
    : 'um valor fora do formato de account ID (não impresso)';
  return `${ACCOUNT_VAR} no ambiente é ${shown}, não ${ACCOUNT_ID}, a conta do packages/catalog/src/cloudflare-account.ts. Tire a variável ou corrija o valor.`;
}

/** O comando inteiro; devolve o código de saída. */
export async function promote(argv, deps) {
  const { log } = deps;
  const { sha, unknown, options } = parseArgs(argv);
  if (!sha || unknown.length) {
    log(
      'Uso: npm run promote:web -- <sha> [--executar] [--confirmo-triggers] [--confirmo-envio] [--actions]'
    );
    return 2;
  }
  const refused = callerRefusal(options, deps);
  if (refused) {
    log(`Recusado: ${refused}`);
    return 2;
  }
  // A main e as tags prod/* atualizadas antes de conferir. No Actions, o checkout já as trouxe
  // (`fetch-depth: 0`) e não guarda credencial para um `git fetch` (#211).
  if (!options.actions) {
    deps.sync();
  }
  const facts = await gather(sha, deps);
  if (facts.unknown || facts.wranglerError) {
    log(
      `Promoção recusada: ${facts.unknown ? `${sha} não é um commit deste clone.` : facts.wranglerError}`
    );
    return 1;
  }
  const result = decide(facts, options);
  if (!printPlan(facts, result, log)) {
    return 1;
  }
  if (!options.executar) {
    log('Nada foi executado. Para executar, repita com --executar.');
    return 0;
  }
  for (const command of result.commands) {
    log(`$ ${formatCommand(command)}`);
    deps.exec(command);
  }
  if (options.actions) {
    deps.output({ tag: result.tag, sha: facts.sha });
    log(`Promovido: ${facts.sha}; a tag ${result.tag} sai no job seguinte do promote.yml.`);
    return 0;
  }
  log(`Promovido: ${facts.sha} em ${result.tag}.`);
  return 0;
}

/**
 * Ambiente de cada processo filho (#518), pelo tipo (`kind`):
 * - `gh` (só leituras da prova do CI): o único que recebe o token do GitHub;
 * - `wrangler` (leituras) e `exec` (os comandos da promoção: `versions deploy`, o build e o envio
 *   do admin, a tag local): o token da Cloudflare só no Actions (`actions`); na máquina do dono,
 *   nunca, e o wrangler usa o login do dono;
 * - `git`: nenhum token.
 * `env` acrescenta variáveis; `unset` tira. O `wrangler` e o `exec` levam sempre a conta do módulo
 * (#834), por cima do que vier do ambiente ou do comando.
 */
export function childEnv(base, { kind = 'exec', env = {}, unset = [], actions = false } = {}) {
  const result = { ...base, ...env };
  if (kind === 'wrangler' || kind === 'exec') {
    result[ACCOUNT_VAR] = ACCOUNT_ID;
  }
  const drop = [...unset];
  if (kind !== 'gh') {
    drop.push(...GITHUB_TOKENS);
  }
  // Os aliases e a chave global saem sempre; o `TOKEN` só fica no wrangler e no exec do Actions.
  drop.push(...CLOUDFLARE_CREDENTIALS.filter((name) => name !== TOKEN));
  if (!actions || kind === 'gh' || kind === 'git') {
    drop.push(TOKEN);
  }
  for (const name of drop) {
    delete result[name];
  }
  return result;
}

/** As saídas do passo para o job da tag (`GITHUB_OUTPUT`), conferidas por formato. */
export function outputLines({ tag, sha }) {
  if (!PROD_TAG.test(tag) || !/^[0-9a-f]{40}$/.test(sha)) {
    throw new Error('tag ou sha fora do formato para o GITHUB_OUTPUT');
  }
  return `tag=${tag}\nsha=${sha}\n`;
}

function realDeps(argv) {
  const inActions = process.env.GITHUB_ACTIONS === 'true';
  // Só o `--actions` dentro do Actions guarda o token da Cloudflare (#518).
  const actions = inActions && argv.includes('--actions');
  const outputFile = process.env.GITHUB_OUTPUT;
  const run = (kind, file, args) =>
    execFileSync(file, args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv(process.env, { kind, actions }),
    }).trim();
  const git = (...args) => run('git', 'git', ['-c', 'core.quotePath=false', ...args]);
  return {
    git,
    sync: () => git('fetch', '--quiet', '--tags', 'origin', 'main'),
    gh: async (path) => JSON.parse(run('gh', 'gh', ['api', `repos/${REPO}/${path}`])),
    wrangler: (args) => run('wrangler', WRANGLER, args),
    exec: ({ argv: [file, ...args], env = {}, unset = [] }) =>
      execFileSync(file, args, {
        cwd: ROOT,
        stdio: 'inherit',
        env: childEnv(process.env, { env, unset, actions }),
      }),
    output: outputFile ? (values) => appendFileSync(outputFile, outputLines(values)) : null,
    today: () =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()),
    log: (line) => console.log(line),
    actions: inActions,
    env: process.env,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  process.exitCode = await promote(argv, realDeps(argv));
}
