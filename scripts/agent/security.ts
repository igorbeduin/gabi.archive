// Validações de segurança de toda execução do agente (#175, irmã da trama#139): risco do diff e
// checagens locais.
// Puro (sem git, sem rede): os CLIs `agent:risk` e `agent:checks` leem o diff e o `npm audit` e
// chamam estas funções. As listas de perímetro e de guardas são as do roteiro
// (`.claude/commands/work-next-issue.md`, passo 4); `scripts/agent/command.test.mjs` confere que
// batem.

import {
  ADMIN_BETA_HOST,
  ADMIN_PAGES_HOST,
  ADMIN_PRODUCTION_HOST,
  R2_PUBLIC_HOST,
  SITE_BETA_HOST,
  SITE_PRODUCTION_HOST,
  SITE_WORKERS_DEV_HOST,
} from '../../packages/catalog/src/cloudflare-account.ts';

export type RiskLevel = 'baixo' | 'médio' | 'alto';

/**
 * Perímetro (roteiro, passo 4, "Perímetro"): o site público (código, assets servidos e a trava de
 * deploy da #193), o admin (Access + JWT, grava no R2), os CLIs do catálogo que mexem no bucket, o
 * fixture do banco (`packages/catalog/db/`, que esses CLIs nunca podem gravar no R2, #476), os
 * estilos compilados no site, as configurações de deploy e
 * os testes que os cobrem (#209). `security.test.ts` confere que todo arquivo rastreado do
 * repositório está aqui, nas guardas ou na lista de fora da produção.
 */
export const PERIMETER = [
  'apps/web/src/',
  'apps/web/public/',
  'apps/web/scripts/',
  'apps/web/astro.config.mjs',
  'apps/web/wrangler.jsonc',
  'apps/web/tests/',
  'apps/admin/src/',
  'apps/admin/functions/',
  'apps/admin/scripts/',
  'apps/admin/astro.config.mjs',
  'apps/admin/wrangler.toml',
  'apps/admin/tests/',
  // Fontes do admin (#351): copiadas para `public/` pelo `sync-brand-assets.mjs` e servidas pelo
  // admin atrás do Access, como os assets do site.
  'apps/admin/fonts/',
  // O Worker de 301 do `workers.dev` antigo para o domínio novo (#682): config de conta, publicada
  // só pelo dono, com o nome do Worker do site na conta antiga.
  'apps/redirect/',
  'packages/catalog/scripts/',
  'packages/catalog/db/',
  // Travas de chave do R2 (`isSafeR2ObjectKey`), referências do prune e leitura do banco pelo site.
  'packages/catalog/src/',
  'packages/catalog/tests/',
  'packages/styles/',
  // Gerador da tabela de larguras da Archivo Narrow (#745): grava
  // `apps/web/src/lib/archivo-narrow-widths.ts`, que vai para o site.
  'scripts/fonts/',
  'scripts/agent/security.test.ts',
  // A promoção do beta para a produção (ADR 018, #518): o script e o workflow que a executam, e o
  // plano do CI, de onde o script tira a prova do CI e o que cada diff publica.
  'scripts/ci/plan.mjs',
  'scripts/ci/promote.mjs',
  '.github/workflows/promote.yml',
] as const;

/** Regras e guardas do agente (roteiro, passo 4, "Regras e guardas do agente"). */
export const GUARDS = [
  '.claude/',
  'AGENTS.md',
  'CLAUDE.md',
  'docs/agents/',
  'docs/architecture/',
  'docs/security/',
  '.github/',
  '.githooks/',
  // Roda na máquina do agente, com os tokens dela, no `build-storybook` do `agent:quality` (#209).
  'apps/web/.storybook/',
  // O VS Code roda tarefas e binários configurados aqui ao abrir a pasta (#209).
  'apps/web/.vscode/',
  'package.json',
  'package-lock.json',
  'apps/web/package.json',
  'apps/admin/package.json',
  'packages/catalog/package.json',
  'packages/styles/package.json',
  'CONTEXT.md',
  // Pôr um arquivo no .gitignore tira ele da varredura de segredos (#175).
  '.gitignore',
  'docs/deploy/',
  // Regras de token e allowlist do painel de métricas (#299): o token de leitura do WAE só no
  // datasource do Grafana e a allowlist `METRICS_HOSTS` do admin. O JSON do painel fica fora.
  'observability/README.md',
  'scripts/agent/',
  'scripts/ci/',
  // A prova de tempo linear dos testes das guardas do npx e do R2 (#746): afrouxá-la enfraquece
  // esses testes.
  'scripts/test-support/',
  'apps/web/playwright.config.ts',
  'apps/admin/playwright.config.ts',
  'apps/web/vitest.config.ts',
  'apps/admin/vitest.config.ts',
  'packages/catalog/vitest.config.ts',
  'biome.json',
  'tsconfig*.json',
  'apps/web/tsconfig.json',
  'apps/admin/tsconfig.json',
  'packages/catalog/tsconfig.json',
  '.node-version',
  '.npmrc',
] as const;

/** Hosts que o código pode citar em URL literal (o resto sobe o risco no `agent:risk`). */
export const ALLOWED_HOSTS = [
  'github.com',
  'api.github.com',
  'docs.github.com',
  'api.cloudflare.com',
  'developers.cloudflare.com',
  'schema.org',
  'www.w3.org',
  // O registro do `npm audit` (o mesmo host do `npm ci`) e os hostnames do próprio projeto.
  'registry.npmjs.org',
  // Valores em `packages/catalog/src/cloudflare-account.ts` (#680).
  SITE_PRODUCTION_HOST,
  SITE_WORKERS_DEV_HOST,
  ADMIN_PRODUCTION_HOST,
  ADMIN_PAGES_HOST,
  // O beta (ADR 018, #518): o alias do Worker e o branch `beta` do Pages, atrás do Access.
  SITE_BETA_HOST,
  ADMIN_BETA_HOST,
  // URL pública do bucket R2 de mídia (ADR 010).
  R2_PUBLIC_HOST,
] as const;

/** TLDs e domínios reservados (RFC 2606/6761): não resolvem para fora, servem a testes. */
const RESERVED_HOST = /(?:^|\.)(?:example|invalid|test|localhost)$|^example\.(?:com|net|org)$/;

function matches(path: string, entry: string): boolean {
  if (entry.endsWith('/')) {
    return path.startsWith(entry);
  }
  if (entry.includes('*')) {
    const [head = '', tail = ''] = entry.split('*');
    return path.startsWith(head) && path.endsWith(tail) && !path.slice(head.length).includes('/');
  }
  return path === entry;
}

export function inPerimeter(path: string): boolean {
  return PERIMETER.some((entry) => matches(path, entry));
}

export function inGuards(path: string): boolean {
  return GUARDS.some((entry) => matches(path, entry));
}

/** Documentação pura: o único caso de risco baixo fora das listas. Teste é código (roda no CI). */
function isProse(path: string): boolean {
  return /\.(?:md|txt)$/i.test(path);
}

/** Como o arquivo mudou: acrescentado, modificado, apagado, ou link simbólico/arquivo especial. */
export type ChangeStatus = 'A' | 'M' | 'D' | 'L';

/** Uma mudança do diff: o caminho, como mudou e as linhas acrescentadas (sem o `+`). */
export interface ChangedFile {
  path: string;
  status?: ChangeStatus;
  added: string[];
}

interface DiffFile {
  path: string;
  lines: { line: number; text: string }[];
}

/**
 * Lê um `git diff` unificado (prefixos `a/` e `b/`, `core.quotePath=false`): as linhas
 * acrescentadas de cada arquivo e o número de cada uma no arquivo novo. Os cabeçalhos (`---`,
 * `+++`) só valem antes do primeiro `@@`, e cada hunk é lido pelo tamanho que o `@@` declara:
 * uma linha acrescentada com o texto `++ /dev/null` continua sendo conteúdo. Arquivo apagado,
 * binário ou só renomeado não tem linhas: a lista de caminhos vem do `--name-status`.
 */
export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let header = false;
  let oldLeft = 0;
  let newLeft = 0;
  let line = 0;
  for (const raw of diff.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      if (raw.startsWith('+')) {
        current?.lines.push({ line, text: raw.slice(1) });
        line += 1;
        newLeft -= 1;
      } else if (raw.startsWith('-')) {
        oldLeft -= 1;
      } else if (raw.startsWith(' ') || raw === '') {
        line += 1;
        oldLeft -= 1;
        newLeft -= 1;
      }
      // `\ No newline at end of file` não conta.
      continue;
    }
    if (raw.startsWith('diff --git ')) {
      current = null;
      header = true;
      continue;
    }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
    if (hunk) {
      header = false;
      oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
      line = Number(hunk[2]);
      newLeft = hunk[3] === undefined ? 1 : Number(hunk[3]);
      continue;
    }
    if (header && raw.startsWith('+++ ')) {
      const target = raw.slice(4).replace(/\t$/, '');
      current = target === '/dev/null' ? null : { path: target.replace(/^b\//, ''), lines: [] };
      if (current) {
        files.push(current);
      }
    }
  }
  return files;
}

// --- Segredos ---------------------------------------------------------------------------------

/** Antes do prefixo do token não pode haver letra nem dígito (mas `_` e `-` podem: `X_ghp_…`). */
const START = '(?<![A-Za-z0-9])';

/**
 * Padrões de credencial. Só o tipo sai no resultado: o valor nunca é guardado nem impresso.
 * Os padrões são escritos de forma que este arquivo não case com eles.
 */
const SECRET_PATTERNS: { type: string; pattern: RegExp }[] = [
  { type: 'token do GitHub', pattern: new RegExp(`${START}gh[pousr]_[A-Za-z0-9]{36,}`) },
  {
    type: 'PAT fine-grained do GitHub',
    pattern: new RegExp(`${START}github_pat_[A-Za-z0-9_]{50,}`),
  },
  { type: 'token do npm', pattern: new RegExp(`${START}npm_[A-Za-z0-9]{36}`) },
  { type: 'chave da Anthropic', pattern: new RegExp(`${START}sk-ant-[A-Za-z0-9_-]{20,}`) },
  { type: 'token do Slack', pattern: new RegExp(`${START}xox[baprs]-[A-Za-z0-9-]{10,}`) },
  { type: 'chave do Google', pattern: new RegExp(`${START}AIza[0-9A-Za-z_-]{35}`) },
  { type: 'chave de acesso da AWS', pattern: new RegExp(`${START}AKIA[0-9A-Z]{16}(?![A-Z0-9])`) },
  { type: 'chave privada', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  // O fim do bloco também: apagar só o cabeçalho deixaria o corpo e o fim no diff (#175).
  { type: 'fim de chave privada', pattern: /-----END [A-Z ]*PRIVATE KEY-----/ },
  {
    type: 'JWT',
    pattern: new RegExp(
      `${START}eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}`
    ),
  },
  { type: 'Bearer literal', pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{24,}/ },
  {
    type: 'chave global da Cloudflare',
    pattern: /X-Auth-Key["'\]]*\s*[:=,]\s*["'`]?[0-9a-f]{37}\b/i,
  },
  {
    // `GITHUB_TOKEN = "…"`, `CF_ANALYTICS_TOKEN=…` (.env), `fireToken: '…'`: nome com token,
    // secret, senha ou chave, e um valor de 24+ caracteres com ao menos um dígito (o que tira
    // `process.env.X` e nomes de variável).
    type: 'credencial atribuída',
    pattern:
      /[A-Za-z0-9_]*(?:token|secret|password|passwd|api[_-]?key)[A-Za-z0-9_]*["']?\s*[:=]\s*["'`]?(?=[A-Za-z0-9_\-+/=]*\d)[A-Za-z0-9_\-+/=]{24,}/i,
  },
];

export interface SecretFinding {
  file: string;
  line: number;
  type: string;
}

/** Credenciais nas linhas acrescentadas do diff. Nunca devolve o valor encontrado. */
export function scanSecrets(diff: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  for (const file of parseDiff(diff)) {
    for (const { line, text } of file.lines) {
      for (const { type, pattern } of SECRET_PATTERNS) {
        if (pattern.test(text)) {
          findings.push({ file: file.path, line, type });
        }
      }
    }
  }
  return findings;
}

// --- Conteúdo perigoso ------------------------------------------------------------------------

/** Linha acrescentada que, em código, sobe o risco para alto (com o motivo). */
const DANGEROUS: { why: string; pattern: RegExp }[] = [
  {
    why: 'API que interpreta HTML ou código',
    pattern:
      /\b(?:innerHTML|outerHTML|insertAdjacentHTML|srcdoc|setHTMLUnsafe|dangerouslySetInnerHTML)\b|\bset:html\b|document\.write|\beval\s*\(|\bnew\s+Function\b/,
  },
  {
    why: 'escrita ou exclusão no R2',
    pattern: /\.(?:delete|put)\s*\(|\bprune\w*|\bputObject\b|\bdeleteObjects?\b/,
  },
  { why: 'CSP afrouxada', pattern: /unsafe-inline|unsafe-eval/ },
  { why: 'escrita no GitHub', pattern: /\bmethod:\s*["'](?:POST|PUT|PATCH|DELETE)["']/ },
  {
    why: 'segredo ou token',
    pattern:
      /\b(?:secret|GITHUB_\w*TOKEN|CLOUDFLARE_\w*(?:TOKEN|KEY)|\w*ACCESS_AUD|REQUIRE_CF_ACCESS|CF_ACCESS_\w+)\b|X-Auth-Key/,
  },
  {
    why: 'log que pode levar credencial',
    pattern: /\bconsole\.\w+\([^)]*\b(?:env|token|secret|authorization|headers)\b/i,
  },
  { why: 'ambiente ou processo filho', pattern: /\bprocess\.env\b|\bchild_process\b|\bexecSync\b/ },
];

/**
 * Hosts de URL literal (`https://host/...`) num texto. Credencial embutida na URL
 * (`https://usuário:senha@host`) é pulada: o host devolvido é o de depois do `@`, e o resto
 * nunca sai daqui.
 */
export function literalHosts(text: string): string[] {
  return [...text.matchAll(/https?:\/\/(?:[^@/\s"'`]*@)?([A-Za-z0-9.-]+)/g)].map((m) =>
    (m[1] as string).toLowerCase()
  );
}

/** Na allowlist, ou um nome reservado que não resolve para fora (`.example`, `.invalid`…). */
export function allowedHost(host: string): boolean {
  return (ALLOWED_HOSTS as readonly string[]).includes(host) || RESERVED_HOST.test(host);
}

// --- Invariantes de segurança (ADR 016, #247) -------------------------------------------------

/** O ADR das invariantes: qualquer diff nele é mudança de invariante. */
export const INVARIANTS_ADR = 'docs/architecture/016-invariantes-de-seguranca.md';

/**
 * O ADR do beta e da promoção (#518): as invariantes 2 e 7 delegam a ele o deploy de emergência
 * (D6), os curingas do Access (D7) e a promoção (D4). Qualquer diff nele também é mudança de
 * invariante, no mesmo papel do ADR 016.
 */
export const BETA_ADR = 'docs/architecture/018-ambiente-beta-e-promocao.md';

/**
 * As exceções do `npm audit` (#501): qualquer diff nelas também é mudança de invariante, porque
 * afrouxam a invariante 6 (renovar uma exceção é decisão do dono).
 */
export const AUDIT_EXCEPTIONS = 'docs/security/audit-exceptions.json';

/**
 * A seção `## Segurança` do `AGENTS.md`: da linha exata `## Segurança` até a próxima que começa
 * com `## ` (exclusive). Só `\r\n` vira `\n`. Título ausente ou repetido é erro: quem chama trata
 * como mudança de invariante (lado seguro).
 */
export function securitySection(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const starts = lines.flatMap((line, index) => (line === '## Segurança' ? [index] : []));
  if (starts.length !== 1) {
    throw new Error(
      starts.length === 0 ? 'seção "## Segurança" ausente' : 'seção "## Segurança" repetida'
    );
  }
  const start = starts[0] as number;
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return lines.slice(start, next < 0 ? undefined : next).join('\n');
}

/** Confere se `path` é um teste rastreado (índice do git) que cita "Invariante N". */
export type CitedTestCheck = (path: string, invariant: number) => boolean;

// Um caminho por `*Teste:*` (#586): numa lista (`a`, `b`) só o primeiro é lido, e a linha não sai de
// trocas de marcador (`reachable`), então a lista é `edit` (lado seguro). O `command.test.mjs` a recusa.
const TEST_CITATION = /\*Teste:\* `([^`]+)`/g;
// A cláusula vai até o fim da frase: o ponto fecha a linha ou abre a próxima cláusula `*…*`.
// Frase com ponto interno não casa, e a troca dela é `edit` (lado seguro).
const MARKER_CLAUSE = /\*(?:Teste a acrescentar|A acrescentar):\* [^.\n]*\.(?=$| \*)/g;
/** Caminho de teste citado: só caminho simples, sem espaço nem `..` (não carrega texto de regra). */
const PLAIN_PATH = /^(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_./-]+$/;
/** Os testes das próprias guardas citam as invariantes de passagem: não provam nenhuma. */
const GUARD_TESTS = /^scripts\/(?:agent|ci)\//;

function citedPaths(line: string): string[] {
  return [...line.matchAll(TEST_CITATION)].map((m) => m[1] as string);
}

/** As linhas que uma troca de marcador com `path` gera a partir de `line` (um passo). */
function citationSteps(line: string, path: string): string[] {
  const clause = `*Teste:* \`${path}\`.`;
  const steps = [...line.matchAll(MARKER_CLAUSE)].map(
    (m) => line.slice(0, m.index) + clause + line.slice(m.index + m[0].length)
  );
  for (const m of line.matchAll(/\*Teste:\* `([^`]+)`\./g)) {
    const end = m.index + m[0].length;
    steps.push(line.slice(0, m.index) + clause + line.slice(end));
    steps.push(`${line.slice(0, end)} ${clause}${line.slice(end)}`);
  }
  steps.push(`${line} ${clause}`);
  return steps;
}

/** `after` sai de `before` só com trocas de marcador, cada uma usando um dos `paths` novos. */
function reachable(before: string, after: string, paths: readonly string[]): boolean {
  if (before === after) {
    return true;
  }
  return paths.some((path, index) => {
    const rest = paths.filter((_, i) => i !== index);
    return citationSteps(before, path).some((step) => reachable(step, after, rest));
  });
}

function lineIsCitationChange(before: string, after: string, isCitedTest: CitedTestCheck): boolean {
  const number = /^(\d+)\. \*\*/.exec(before)?.[1];
  if (number === undefined || !after.startsWith(`${number}. **`)) {
    return false;
  }
  const cited = citedPaths(after);
  const old = new Set(citedPaths(before));
  const fresh = cited.filter((path) => !old.has(path));
  return (
    new Set(cited).size === cited.length &&
    fresh.every(
      (path) =>
        PLAIN_PATH.test(path) && !GUARD_TESTS.test(path) && isCitedTest(path, Number(number))
    ) &&
    reachable(before, after, fresh)
  );
}

/**
 * As duas seções diferem só por troca de marcador (ADR 016, #247): (a) uma cláusula
 * `*Teste a acrescentar:* …` ou `*A acrescentar:* …` (até o fim da frase) trocada por
 * `*Teste:* \`<caminho>\`.`; (b) o caminho de um `*Teste:*` trocado; (c) um `*Teste:*`
 * acrescentado. Todo caminho novo passa por `isCitedTest` e não pode repetir na invariante.
 * Seções iguais não são troca de marcador. Qualquer outro caso também não (lado seguro).
 */
export function markerOnlyChange(
  before: string,
  after: string,
  isCitedTest: CitedTestCheck
): boolean {
  const old = before.split('\n');
  const now = after.split('\n');
  if (before === after || old.length !== now.length) {
    return false;
  }
  return old.every(
    (line, index) =>
      line === now[index] || lineIsCitationChange(line, now[index] as string, isCitedTest)
  );
}

/** O que o `agent:risk` sabe da seção e do `CLAUDE.md` na base e agora (`null`: não leu). */
export interface InvariantInputs {
  section?: { before: string | null; after: string | null; isCitedTest: CitedTestCheck };
  claudeLink?: { before: string | null; after: string | null };
}

export type InvariantSignal = 'edit' | 'test-citation';

function sectionSignal(section: NonNullable<InvariantInputs['section']>): InvariantSignal | null {
  let before: string;
  let after: string;
  try {
    before = securitySection(section.before ?? '');
    after = securitySection(section.after ?? '');
  } catch {
    return 'edit';
  }
  if (before === after) {
    return null;
  }
  return markerOnlyChange(before, after, section.isCitedTest) ? 'test-citation' : 'edit';
}

/** Mudança nas invariantes: `edit` vai para o dono; `test-citation` é a exceção do ADR 016. */
export function invariantSignal(
  files: readonly ChangedFile[],
  { section, claudeLink }: InvariantInputs
): InvariantSignal | null {
  const touched = files.some(({ path }) =>
    [INVARIANTS_ADR, BETA_ADR, 'CLAUDE.md', AUDIT_EXCEPTIONS].includes(path)
  );
  if (touched || (claudeLink && claudeLink.before !== claudeLink.after)) {
    return 'edit';
  }
  return section ? sectionSignal(section) : null;
}

// --- Configuração de conta ------------------------------------------------------------------

/**
 * Configuração de conta da Cloudflare (#297): bindings (`r2_buckets`, `ratelimits`,
 * `analytics_engine_datasets`…), `vars`, rotas e domínios, `compatibility_*`, `name` e
 * `workers_dev` vivem nos `wrangler.*` (inclusive variantes como `wrangler.production.toml`,
 * #325), e o merge os publica na conta pelo CI. O adapter do Cloudflare também acrescenta
 * bindings a partir do `astro.config.*` (#325). Qualquer mudança num desses arquivos, em qualquer
 * pasta, conta (lado seguro): o PR é sempre merge do dono.
 */
export function isAccountConfig(path: string): boolean {
  return (
    /(?:^|\/)wrangler(?:\.[^/]+)?\.(?:json|jsonc|toml)$/.test(path) ||
    /(?:^|\/)astro\.config\.(?:mjs|cjs|js|mts|cts|ts)$/.test(path)
  );
}

/**
 * Flag do `wrangler` que muda a conta numa linha de script, seguida de qualquer coisa que não
 * continue o nome (espaço, `=`, aspas, `;`, `&`, `|`, `)` ou o fim da linha): `--var`, `--name` e `--compatibility-date` (#325); `--env`/`-e` e
 * `--config`/`-c` (outro ambiente ou outro arquivo de configuração), `--route(s)`,
 * `--compatibility-flag(s)`, e `--project-name`, `--branch` e `--production-branch` do Pages
 * (#444); `--triggers`, `--dispatch-namespace` e o `--preview-alias` do beta (#516, ADR 018). A
 * flag também conta entre aspas (`'--env'`, `\"--env\"` dentro do JSON). Na dúvida acende: um
 * `-e` ou `-c` de outro comando depois do `wrangler` na mesma linha também conta (lado seguro). Só
 * a linha acrescentada é vista: tirar a flag sem mexer em mais nada da linha não acende (o diff
 * guarda só o que entra), e o `wrangler` chamado de forma indireta (`npm run x -- --var A:1`,
 * `execFile('wrangler', …)`) fica com o review completo (limites em
 * `docs/security/threat-model.md`, "Regras do agente").
 */
const WRANGLER_ACCOUNT_FLAG =
  /\bwrangler\b.*[\s'"](?:--(?:var|name|compatibility-date|compatibility-flags?|env|config|routes?|project-name|branch|production-branch|triggers|dispatch-namespace|preview-alias)|-[ec])(?![\w-])/;

/**
 * Subcomando do `wrangler` que muda o que a conta serve (#516, ADR 018): o envio ao beta
 * (`versions upload`), a promoção (`versions deploy`), o `rollback`, o `triggers deploy`
 * (configurações fora da versão) e, desde a #518, o `deploy` e o `pages deploy` mesmo sem flag
 * (produção direta; #586, item 2).
 */
const WRANGLER_ACCOUNT_COMMAND =
  /\bwrangler\b.*[\s'"](?:versions\s+(?:deploy|upload)|rollback|triggers\s+deploy|deploy|pages\s+deploy)(?![\w-])/;

/**
 * Segredo do Worker (#518): `wrangler secret put` e `wrangler versions secret put` mudam o que a
 * conta serve fora do registro de promoção (ADR 018, Consequências).
 */
const WRANGLER_SECRET = /\bwrangler\b.*[\s'"](?:versions\s+)?secret\s+(?:put|bulk)(?![\w-])/;

/** Variável que escolhe o ambiente ou a conta do wrangler e do adapter (#444). */
const CLOUDFLARE_TARGET_ENV = /\bCLOUDFLARE_(?:ENV|ACCOUNT_ID)=/;

/**
 * Os scripts e workflows de envio ao beta, promoção e emergência (ADR 018, #518): mudar um deles
 * muda o que chega à conta, mesmo sem tocar no `wrangler.*`. As travas do `dist` e do sha
 * (`assert-production-dist.mjs`, #193; `assert-deploy-sha.mjs`, #516) fazem parte deles.
 */
export const DEPLOY_FILES = [
  // O ci.yml decide se o deploy-web e o deploy-admin rodam (e com que prova).
  '.github/workflows/ci.yml',
  'scripts/ci/plan.mjs',
  'scripts/ci/promote.mjs',
  'apps/web/scripts/assert-deploy-sha.mjs',
  'apps/web/scripts/assert-production-dist.mjs',
  '.github/workflows/deploy-web.yml',
  '.github/workflows/deploy-admin.yml',
  '.github/workflows/promote.yml',
  // Os valores da conta, dos hosts e do login (#680): a origem que a promoção confere, o `site` do
  // admin, a origem que a trava do `dist` aceita e os hosts do `ALLOWED_HOSTS` vêm daqui.
  'packages/catalog/src/cloudflare-account.ts',
  // O que a trava do `dist` importa (#665): as regras do `dist` e da origem anunciada (#653) e da
  // base de produção. Mudar só um deles afrouxa a trava; `security.test.ts` segue a cadeia de
  // imports do `assert-production-dist.mjs` e reprova o arquivo local que ficar de fora daqui.
  'apps/web/scripts/production-dist.mjs',
  'apps/web/src/lib/site-origin.ts',
  'apps/web/src/lib/production-base.ts',
] as const;

/**
 * Linha de script que chama um deles (#518): o `promote:web` (`promote.mjs`), e o `deploy`,
 * o `upload:beta` e o `deploy:emergencia` (as travas do `dist` e do sha antes do `wrangler`).
 * Assim o `deploy:emergencia`, que é um `wrangler deploy` sem flag, também acende.
 */
const DEPLOY_SCRIPT_CALL = /\b(?:promote|assert-deploy-sha|assert-production-dist)\.mjs\b/;

/**
 * A chave de um script de build, envio, promoção ou emergência (#518), numa linha acrescentada ou
 * alterada, com o hook `pre`/`post` do npm (que roda junto dele): trocar o que ela roda
 * (`"upload:beta": "npm run deploy"`, `"postupload:beta": "npm run deploy:emergencia"`) muda o que
 * chega à conta, mesmo sem `wrangler` na linha. O `build` entra porque o `pages:build` do admin e o
 * `build:production` do site o chamam.
 */
const DEPLOY_SCRIPT_KEY =
  /^\s*"(?:pre|post)?(?:upload:beta|pages:deploy:beta|pages:deploy|pages:build|build|deploy|deploy:web|deploy:emergencia|build:production|promote:web|pages:deploy:admin)"\s*:/;

/**
 * Mudança de configuração de conta no arquivo (#297, #325, #444): o caminho de `isAccountConfig`
 * ou de `DEPLOY_FILES` (#518) ou, num `package.json`, uma linha acrescentada que roda o `wrangler`
 * com flag ou subcomando de conta (#516), que grava segredo do Worker, chama um dos scripts de
 * envio, promoção ou emergência ou define um deles pela chave (#518), ou que define `CLOUDFLARE_ENV` ou `CLOUDFLARE_ACCOUNT_ID`
 * (o `build:production` do web escolhe o `env.production` assim, com um `wrangler deploy` sem
 * flag).
 */
export function changesAccountConfig({ path, added }: ChangedFile): boolean {
  if (isAccountConfig(path) || (DEPLOY_FILES as readonly string[]).includes(path)) {
    return true;
  }
  const isPackageJson = path === 'package.json' || path.endsWith('/package.json');
  return (
    isPackageJson &&
    added.some(
      (text) =>
        WRANGLER_ACCOUNT_FLAG.test(text) ||
        WRANGLER_ACCOUNT_COMMAND.test(text) ||
        WRANGLER_SECRET.test(text) ||
        DEPLOY_SCRIPT_CALL.test(text) ||
        DEPLOY_SCRIPT_KEY.test(text) ||
        CLOUDFLARE_TARGET_ENV.test(text)
    )
  );
}

// --- Risco ------------------------------------------------------------------------------------

export interface RiskReason {
  path: string;
  level: RiskLevel;
  why: string;
}

export interface Risk {
  level: RiskLevel;
  reasons: RiskReason[];
  /** Checagens obrigatórias desta execução (todas rodam em `agent:checks`). */
  checks: string[];
  /** Profundidade do review de segurança por agente (obrigatório em todo PR). */
  review: 'rápido' | 'padrão' | 'completo';
  /** Mudança nas invariantes (#247): o roteiro casa este campo, nunca o texto do motivo. */
  securityInvariant?: InvariantSignal;
  /** Configuração de conta (`wrangler.*`, `astro.config.*`, flags do `wrangler`, scripts e workflows de deploy; #297, #325, #444, #518): merge do dono; o roteiro casa este campo. */
  accountConfig?: true;
}

const INVARIANT_WHY: Record<InvariantSignal, string> = {
  edit: 'invariante alterada',
  'test-citation': 'teste citado atualizado',
};

const ORDER: Record<RiskLevel, number> = { baixo: 0, médio: 1, alto: 2 };

/** `package.json` de qualquer workspace, ou o lockfile: pedem a checagem do lockfile. */
export function isManifest(path: string): boolean {
  return path === 'package.json' || path.endsWith('/package.json') || path === 'package-lock.json';
}

/**
 * Classifica o diff pelo caminho (inclusive os apagados) e pelo conteúdo das linhas
 * acrescentadas. Determinístico. Só documentação (`.md`, `.txt`) fora das listas é risco baixo;
 * todo o resto (teste, config, `.gitignore`, arquivo novo na raiz) é ao menos médio.
 */
export function classifyRisk(files: readonly ChangedFile[], inputs: InvariantInputs = {}): Risk {
  // Diff vazio é base errada (ex.: `--base HEAD` depois do commit), não "nada a revisar": completo.
  if (files.length === 0) {
    return {
      level: 'alto',
      reasons: [{ path: '(nenhum)', level: 'alto', why: 'diff vazio: confira a base' }],
      checks: ['segredos', 'npm audit', 'review de segurança (padrões só sobem o risco)'],
      review: 'completo',
    };
  }
  const reasons: RiskReason[] = [];
  for (const file of files) {
    const { path, added, status } = file;
    const deleted = status === 'D' ? ' (apagado)' : '';
    if (inPerimeter(path)) {
      reasons.push({ path, level: 'alto', why: `perímetro${deleted}` });
    } else if (inGuards(path)) {
      reasons.push({ path, level: 'alto', why: `regras e guardas do agente${deleted}` });
    } else if (status === 'L') {
      reasons.push({ path, level: 'alto', why: 'link simbólico ou arquivo especial' });
    } else if (isProse(path)) {
      reasons.push({ path, level: 'baixo', why: `documentação${deleted}` });
    } else {
      reasons.push({ path, level: 'médio', why: `código ou configuração${deleted}` });
    }
    if (changesAccountConfig(file)) {
      reasons.push({ path, level: 'alto', why: 'configuração de conta (merge do dono)' });
    }
    if (isProse(path)) {
      continue;
    }
    for (const text of added) {
      for (const { why, pattern } of DANGEROUS) {
        if (pattern.test(text)) {
          reasons.push({ path, level: 'alto', why });
        }
      }
      if (literalHosts(text).some((host) => !allowedHost(host))) {
        // O host não vai no motivo: pode ser parte de algo que não devia ser impresso.
        reasons.push({ path, level: 'alto', why: 'URL para host fora da allowlist' });
      }
    }
  }
  const signal = invariantSignal(files, inputs);
  if (signal) {
    reasons.push({ path: 'AGENTS.md', level: 'alto', why: INVARIANT_WHY[signal] });
  }
  const unique = reasons.filter(
    (reason, index) =>
      reasons.findIndex((r) => r.path === reason.path && r.why === reason.why) === index
  );
  const level = unique.reduce<RiskLevel>(
    (worst, reason) => (ORDER[reason.level] > ORDER[worst] ? reason.level : worst),
    'baixo'
  );
  // Os padrões perigosos só sobem o risco e orientam o review de segurança. As invariantes têm
  // testes próprios (seção "Segurança" do AGENTS.md), e mudar a seção é do dono (#247).
  const checks = ['segredos', 'npm audit', 'review de segurança (padrões só sobem o risco)'];
  if (files.some(({ path }) => isManifest(path))) {
    checks.push('lockfile');
  }
  return {
    level,
    reasons: unique,
    checks,
    review: level === 'alto' ? 'completo' : level === 'médio' ? 'padrão' : 'rápido',
    ...(signal ? { securityInvariant: signal } : {}),
    ...(files.some(changesAccountConfig) ? { accountConfig: true as const } : {}),
  };
}

// --- Lockfile ---------------------------------------------------------------------------------

interface LockPackage {
  name?: string;
  version?: string;
  resolved?: string;
  integrity?: string;
  hasInstallScript?: boolean;
  inBundle?: boolean;
  dev?: boolean;
}

interface Lockfile {
  packages?: Record<string, LockPackage>;
}

export interface LockfileCheck {
  added: string[];
  unapprovedScripts: string[];
  invalidAllowScripts: string[];
  warnings: string[];
}

function lockName(key: string): string {
  const at = key.lastIndexOf('node_modules/');
  return at < 0 ? key : key.slice(at + 'node_modules/'.length);
}

const REGISTRY_TARBALL = /^https:\/\/registry\.npmjs\.org\/((?:@[^/]+\/)?[^/@]+)\/-\/([^/]+)\.tgz$/;

/**
 * `nome@versão` confiável de uma entrada do lockfile: só da URL `resolved` do registro do npm
 * (`https://registry.npmjs.org/<nome>/-/<base>-<versão>.tgz`), como o `getTrustedRegistryIdentity`
 * do npm (`@npmcli/arborist/lib/script-allowed.js`). O `name` e a `version` da entrada vêm do
 * tarball e podem ser forjados; o caminho também não serve (alias `npm:`). Por isso
 * `node_modules/wrangler/node_modules/workerd` é `workerd@<versão>`. Fora do registro (git,
 * tarball, `file:`, link, outro host): `null`.
 */
export function registryIdentity(pkg: LockPackage): string | null {
  const match = REGISTRY_TARBALL.exec(pkg.resolved ?? '');
  if (!match) {
    return null;
  }
  const [, name, file] = match;
  const base = `${name.slice(name.lastIndexOf('/') + 1)}-`;
  const version = file.startsWith(base) ? file.slice(base.length) : '';
  // Versão ancorada nas duas pontas: `?x=.tgz`, `#.tgz` ou `%2f` no fim não viram parte do id.
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version) ? `${name}@${version}` : null;
}

/** Rótulo da entrada no relatório: a identidade do registro ou, fora dele, caminho e `resolved`. */
function entryId(key: string, pkg: LockPackage): string {
  return (
    registryIdentity(pkg) ??
    `${lockName(key)}@${pkg.version ?? '?'} (${pkg.resolved ?? 'sem resolved'})`
  );
}

/** "Igual à base" é mesma chave com o mesmo `resolved`, `integrity` e `hasInstallScript`. */
function signature(pkg: LockPackage): string {
  return JSON.stringify([pkg.resolved ?? null, pkg.integrity ?? null, !!pkg.hasInstallScript]);
}

/**
 * Só `nome@versão` exata (com escopo opcional). De propósito mais estrita que o npm, que também
 * aceita nome solto (qualquer versão) e versões exatas juntas com `||`: cada versão aprovada é
 * uma entrada própria, revista no PR que a traz (#759, ADR 016).
 */
const PINNED_SCRIPT = /^(@[a-z0-9._~-]+\/)?[a-z0-9._~-]+@\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Entradas `true` fixadas por versão e as que fogem do formato (nome solto, faixa, `||`). */
function allowList(allowScripts: Record<string, unknown>): {
  pinned: Set<string>;
  invalid: string[];
} {
  const pinned = new Set<string>();
  const invalid: string[] = [];
  for (const [key, value] of Object.entries(allowScripts)) {
    if (value === true && PINNED_SCRIPT.test(key)) {
      pinned.add(key);
    } else if (value !== false) {
      invalid.push(`${key}: use "nome@versão" exata com true (ex.: "esbuild@0.28.2": true)`);
    }
  }
  return { pinned, invalid };
}

/** Por que um script de instalação não está aprovado, ou `null` se a lista o cobre. */
function scriptProblem(key: string, pkg: LockPackage, pinned: Set<string>): string | null {
  if (pkg.inBundle) {
    return `${key}: dependência bundled com script de instalação (o npm não a aprova por lista)`;
  }
  const id = registryIdentity(pkg);
  if (!id) {
    return `${key}: script de instalação fora do registro do npm (${pkg.resolved ?? 'sem resolved'})`;
  }
  const [name, version] = [id.slice(0, id.lastIndexOf('@')), id.slice(id.lastIndexOf('@') + 1)];
  if ((pkg.name !== undefined && pkg.name !== name) || pkg.version !== version) {
    return `${key}: name/version (${pkg.name ?? lockName(key)}@${pkg.version}) divergem do resolved (${id})`;
  }
  return pinned.has(id) ? null : `${key}: ${id} fora do allowScripts`;
}

/**
 * Confere o lockfile contra o `allowScripts` do `package.json` raiz, a fonte da verdade dos
 * scripts de instalação (#759, ADR 016). Reprova, sem exceção:
 * - todo script de instalação do lockfile cuja identidade do registro não está na lista, com
 *   `name`/`version` divergentes do `resolved`, fora do registro do npm ou bundled;
 * - entrada da lista fora do formato `nome@versão` exata com `true` (`false`, a negação do npm,
 *   é aceito e nunca aprova).
 * Avisa (não reprova) a entrada da lista que não está mais no lockfile, para ela não apodrecer.
 * Pacote novo ou mudado (chave, `resolved`, `integrity` ou script diferente da base) entra em
 * `added`: dependência nova é decisão humana (roteiro "Autoridade").
 */
export function checkLockfile(
  before: Lockfile | null,
  after: Lockfile,
  allowScripts: Record<string, unknown>
): LockfileCheck {
  const old = new Map(
    Object.entries(before?.packages ?? {}).map(([key, pkg]) => [key, signature(pkg)])
  );
  const { pinned, invalid } = allowList(allowScripts);
  const added = new Set<string>();
  const unapproved = new Set<string>();
  const used = new Set<string>();
  for (const [key, pkg] of Object.entries(after.packages ?? {})) {
    if (key === '') {
      continue;
    }
    if (old.get(key) !== signature(pkg)) {
      added.add(entryId(key, pkg));
    }
    if (!pkg.hasInstallScript) {
      continue;
    }
    const problem = scriptProblem(key, pkg, pinned);
    if (problem) {
      unapproved.add(problem);
    } else {
      used.add(registryIdentity(pkg) as string);
    }
  }
  const warnings = [...pinned]
    .filter((entry) => !used.has(entry))
    .sort()
    .map(
      (id) => `allowScripts: ${id} não está no lockfile com script de instalação; tire a entrada`
    );
  return {
    added: [...added].sort(),
    unapprovedScripts: [...unapproved].sort(),
    invalidAllowScripts: invalid.sort(),
    warnings,
  };
}

// --- npm audit --------------------------------------------------------------------------------

/** Aviso de origem no `via` do `npm audit` (o resto do `via` são nomes de pacotes). */
interface AuditAdvisory {
  source?: number;
  url?: string;
}

interface AuditVulnerability {
  name: string;
  severity: 'info' | 'low' | 'moderate' | 'high' | 'critical';
  isDirect?: boolean;
  effects?: string[];
  via?: (string | AuditAdvisory)[];
}

export interface AuditReport {
  auditReportVersion?: number;
  metadata?: { vulnerabilities?: Record<string, number> };
  vulnerabilities?: Record<string, AuditVulnerability>;
}

/**
 * O relatório tem o formato do `npm audit --json` de hoje (versão 2, com a contagem em
 * `metadata.vulnerabilities`). Qualquer outra coisa (`{}`, formato antigo, erro) não é "limpo":
 * quem chama falha fechado.
 */
export function isAuditReport(report: unknown): report is AuditReport {
  if (!report || typeof report !== 'object') {
    return false;
  }
  const r = report as AuditReport;
  return (
    r.auditReportVersion === 2 &&
    typeof r.metadata?.vulnerabilities === 'object' &&
    r.metadata.vulnerabilities !== null &&
    typeof r.vulnerabilities === 'object' &&
    r.vulnerabilities !== null
  );
}

/**
 * Devs da cadeia de build do que vai para produção: `astro build` (site e admin, sobre o `vite`) e
 * `wrangler deploy` / `wrangler pages deploy` (bundle com esbuild). Vulnerabilidade alta que chega
 * a eles falha.
 */
export const BUILD_TOOLS = ['astro', 'vite', 'wrangler', 'sass', 'sharp', 'ffmpeg-static'] as const;

/**
 * Runtime local: o `miniflare` simula o Worker na máquina. O que chega ao `wrangler` só passando
 * por ele vira aviso. No gabi ele também entra na árvore de produção pelo `@cloudflare/vite-plugin`
 * do `@astrojs/cloudflare`: aí quem pega é o audit de produção, sem perdão.
 */
export const DEV_RUNTIME = ['miniflare'] as const;

const GRAVE = new Set(['high', 'critical']);

/**
 * Diretas que dependem do pacote vulnerável (subindo pelos `effects`), separando as que só se
 * alcança passando por um runtime local (`DEV_RUNTIME`).
 */
function reach(
  name: string,
  all: Record<string, AuditVulnerability>,
  runtime: readonly string[]
): { build: Set<string>; viaRuntime: Set<string> } {
  const build = new Set<string>();
  const viaRuntime = new Set<string>();
  const walk = (start: string, behindRuntime: boolean) => {
    const seen = new Set<string>();
    const queue = [start];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      if (seen.has(current)) {
        continue;
      }
      seen.add(current);
      if (!behindRuntime && runtime.includes(current)) {
        walk(current, true);
        continue;
      }
      const vuln = all[current];
      const effects = vuln?.effects ?? [];
      if (!vuln || vuln.isDirect || effects.length === 0) {
        (behindRuntime ? viaRuntime : build).add(current);
      }
      queue.push(...effects);
    }
  };
  walk(name, runtime.includes(name));
  return { build, viaRuntime };
}

/** Identificador de aviso do GitHub (alfabeto do GHSA). */
const GHSA = /^GHSA(?:-[23456789cfghjmpqrvwx]{4}){3}$/;

/** Os avisos do `npm audit` apontam para o banco de avisos do GitHub; outro host não conta. */
const ADVISORY_URL = 'https://github.com/advisories/';

/**
 * Avisos de origem (GHSA) de uma vulnerabilidade, seguindo o `via` do `npm audit` até os avisos.
 * `null` quando algum caminho termina sem aviso identificável: quem chama não aceita exceção
 * (falha fechada).
 */
export function rootAdvisories(
  name: string,
  vulns: Record<string, AuditVulnerability>
): Set<string> | null {
  const roots = new Set<string>();
  const seen = new Set<string>([name]);
  const queue = [name];
  while (queue.length > 0) {
    const via = vulns[queue.shift() as string]?.via ?? [];
    const ids = via.filter((item) => typeof item !== 'string').map(advisoryId);
    if (via.length === 0 || ids.includes(null)) {
      return null;
    }
    for (const id of ids) {
      roots.add(id as string);
    }
    const fresh = via.filter((item): item is string => typeof item === 'string' && !seen.has(item));
    for (const next of fresh) {
      seen.add(next);
    }
    queue.push(...fresh);
  }
  return roots.size > 0 ? roots : null;
}

/** O GHSA de um aviso do `via`, só com a URL do banco de avisos do GitHub (`null`: não é). */
function advisoryId(item: string | AuditAdvisory): string | null {
  const url = (typeof item === 'string' ? null : item?.url) ?? '';
  const id = url.slice(ADVISORY_URL.length);
  return url.startsWith(ADVISORY_URL) && GHSA.test(id) ? id : null;
}

/** Todos os avisos de origem estão na lista de exceções ativas (`null`: não está). */
function excepted(
  name: string,
  vulns: Record<string, AuditVulnerability>,
  exceptions: ReadonlySet<string>
): string[] | null {
  if (exceptions.size === 0) {
    return null;
  }
  const roots = rootAdvisories(name, vulns);
  if (!roots || ![...roots].every((ghsa) => exceptions.has(ghsa))) {
    return null;
  }
  return [...roots].sort();
}

/** Vulnerabilidade grave: falha, ou aviso quando a exceção cobre todos os avisos de origem. */
function grave(
  label: string,
  ghsa: string[] | null,
  out: { failures: string[]; warnings: string[] }
): void {
  if (ghsa) {
    out.warnings.push(`${label}, exceção ${ghsa.join(', ')})`);
  } else {
    out.failures.push(`${label})`);
  }
}

/**
 * `npm audit --audit-level=high`: falha com vulnerabilidade alta ou crítica numa dependência de
 * produção (relatório com `--omit=dev`) ou numa de dev que chega a uma ferramenta do build sem
 * passar só pelo runtime local. As demais altas viram aviso no relatório. Uma vulnerabilidade
 * cujos avisos de origem estão **todos** em `exceptions` (ativas, `auditExceptions`) também vira
 * aviso, com o GHSA (ADR 016, Atualização de 17/11/2026, #501).
 */
export function evaluateAudit(
  production: AuditReport,
  full: AuditReport,
  buildTools: readonly string[] = BUILD_TOOLS,
  runtime: readonly string[] = DEV_RUNTIME,
  exceptions: ReadonlySet<string> = new Set()
): { failures: string[]; warnings: string[] } {
  const prod = production.vulnerabilities ?? {};
  const all = full.vulnerabilities ?? {};
  const out = { failures: [] as string[], warnings: [] as string[] };
  for (const vuln of Object.values(prod)) {
    if (GRAVE.has(vuln.severity)) {
      const label = `${vuln.name} (${vuln.severity}, produção`;
      grave(label, excepted(vuln.name, prod, exceptions), out);
    }
  }
  for (const vuln of Object.values(all)) {
    if (!GRAVE.has(vuln.severity) || prod[vuln.name]) {
      continue;
    }
    const { build, viaRuntime } = reach(vuln.name, all, runtime);
    const directs = [...new Set([...build, ...viaRuntime])].sort();
    if ([...build].some((direct) => buildTools.includes(direct))) {
      const label = `${vuln.name} (${vuln.severity}, dev do build, via ${directs.join(', ')}`;
      grave(label, excepted(vuln.name, all, exceptions), out);
    } else {
      const local = viaRuntime.size > 0 ? `, só pelo runtime local ${runtime.join(', ')}` : '';
      out.warnings.push(`${vuln.name} (${vuln.severity}, dev, via ${directs.join(', ')}${local})`);
    }
  }
  return { failures: out.failures.sort(), warnings: out.warnings.sort() };
}

// --- Exceções do npm audit (ADR 016, Atualização de 17/11/2026, #501) ------------------------

/** Validade máxima de uma exceção, em dias a partir de hoje. */
export const MAX_EXCEPTION_DAYS = 14;

/** Dias antes do vencimento em que o `agent:checks` avisa (`expiringSoon`). */
export const EXCEPTION_WARNING_DAYS = 3;

export interface AuditException {
  advisory: string;
  until: string;
  issue: number;
  reason: string;
}

export interface AuditExceptionsResult {
  /** GHSA aceitos hoje. */
  active: string[];
  /** Vencidos: o aviso volta a reprovar. */
  expired: AuditException[];
  /** Vencem em até `EXCEPTION_WARNING_DAYS` dias: hora de rodar a issue de reavaliação. */
  expiringSoon: AuditException[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDay(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value ? null : time;
}

/** Valida uma entrada (erro: inválida ou repetida, falha fechada). */
function parseException(entry: unknown, seen: Set<string>): AuditException & { end: number } {
  const { advisory, until, issue, reason } = (entry ?? {}) as Partial<AuditException>;
  const end = typeof until === 'string' ? parseDay(until) : null;
  const valid =
    typeof advisory === 'string' &&
    GHSA.test(advisory) &&
    !seen.has(advisory) &&
    end !== null &&
    Number.isInteger(issue) &&
    (issue as number) > 0 &&
    typeof reason === 'string' &&
    reason.trim() !== '';
  if (!valid) {
    throw new Error(`${AUDIT_EXCEPTIONS}: exceção inválida ou repetida: ${JSON.stringify(entry)}`);
  }
  seen.add(advisory as string);
  return {
    advisory: advisory as string,
    until: until as string,
    issue: issue as number,
    reason: reason as string,
    end: end as number,
  };
}

/**
 * Lê o `docs/security/audit-exceptions.json` (`null`: arquivo ausente, nenhuma exceção). Formato
 * `{ "exceptions": [{ advisory, until, issue, reason }] }`, com `advisory` um GHSA, `until` uma
 * data `AAAA-MM-DD` (inclusive, UTC) até `MAX_EXCEPTION_DAYS` dias depois de `today`, `issue` o
 * número da issue de reavaliação e `reason` não vazio. Qualquer outra coisa é erro: quem chama
 * falha fechado.
 */
export function auditExceptions(raw: unknown, today: string): AuditExceptionsResult {
  const result: AuditExceptionsResult = { active: [], expired: [], expiringSoon: [] };
  if (raw === null) {
    return result;
  }
  const now = parseDay(today);
  if (now === null) {
    throw new Error(`data de hoje inválida: ${today}`);
  }
  const list = (raw as { exceptions?: unknown })?.exceptions;
  if (!Array.isArray(list)) {
    throw new Error(`${AUDIT_EXCEPTIONS}: esperado { "exceptions": [...] }`);
  }
  const seen = new Set<string>();
  for (const entry of list) {
    const { end, ...exception } = parseException(entry, seen);
    if (end < now) {
      result.expired.push(exception);
    } else if (end - now > MAX_EXCEPTION_DAYS * DAY_MS) {
      throw new Error(
        `${AUDIT_EXCEPTIONS}: ${exception.advisory} vale até ${exception.until}, mais de ${MAX_EXCEPTION_DAYS} dias depois de ${today}`
      );
    } else {
      result.active.push(exception.advisory);
      if (end - now <= EXCEPTION_WARNING_DAYS * DAY_MS) {
        result.expiringSoon.push(exception);
      }
    }
  }
  result.active.sort();
  return result;
}

// --- Veredito ---------------------------------------------------------------------------------

export interface ChecksResult {
  secrets: SecretFinding[];
  lockfile: Pick<LockfileCheck, 'unapprovedScripts' | 'invalidAllowScripts'> | null;
  npmAudit: { failures: string[]; warnings: string[] };
}

/**
 * `agent:checks` passa só sem segredo, sem script de instalação fora do `allowScripts`, sem entrada
 * da lista fora do formato fixado e sem falha no audit. Os avisos do lockfile não reprovam.
 */
export function verdict({ secrets, lockfile, npmAudit }: ChecksResult): boolean {
  return (
    secrets.length === 0 &&
    (lockfile === null ||
      (lockfile.unapprovedScripts.length === 0 && lockfile.invalidAllowScripts.length === 0)) &&
    npmAudit.failures.length === 0
  );
}
