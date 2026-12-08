// Checagens de qualidade, desempenho e arquitetura de toda execução (#176, irmã da trama#140), irmãs
// das de segurança (`security.ts`, #175): regras puras aqui, I/O em `quality-checks.ts`. Locais e sem serviço
// externo. A linha de base (`quality-baseline.json`) é a medição de hoje: o código novo não piora.
// Sintaxe apagável só (roda direto no Node 24, sem build).
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface SourceFile {
  path: string;
  text: string;
}

export interface ArchitectureFinding {
  path: string;
  line: number;
  rule: string;
}

/**
 * Regras de dependência entre pacotes (#176). `packages/catalog/src/` roda no Worker do site, nas
 * Functions do admin e nos CLIs: sem `node:`, `cloudflare:`, DOM, nem import dos apps ou dos CLIs
 * (`packages/catalog/scripts/`, com `node:` e escrita no R2). O site é só leitura do banco: não
 * importa o admin, os CLIs nem a parte de escrita do catálogo (`@gabi/catalog/ingest`, pelo nome
 * ou pelo caminho). O admin não importa o site nem os CLIs. O alvo de um import
 * relativo é resolvido a partir do arquivo (`../../admin/x.ts` de uma subpasta também conta).
 */
export const ARCHITECTURE_RULES: {
  name: string;
  applies: (path: string) => boolean;
  /** `spec` como escrito; `target` resolvido no repositório (`null` para pacote ou `node:`). */
  forbidden: (spec: string, target: string | null) => boolean;
}[] = [
  {
    name: 'packages/catalog/src sem node:, cloudflare:, apps nem scripts',
    applies: (path) => path.startsWith('packages/catalog/src/'),
    forbidden: (spec, target) =>
      /^(node:|cloudflare:)/.test(spec) ||
      /^(apps|packages\/catalog\/scripts)\//.test(target ?? ''),
  },
  {
    name: 'apps/web sem admin, CLIs do catálogo nem @gabi/catalog/ingest',
    applies: (path) => path.startsWith('apps/web/'),
    forbidden: (spec, target) =>
      /^@gabi\/(admin|catalog\/ingest)(\/|$)/.test(spec) ||
      /^(apps\/admin|packages\/catalog\/(src\/ingest|scripts))\//.test(target ?? ''),
  },
  {
    name: 'apps/admin sem web nem CLIs do catálogo',
    applies: (path) => path.startsWith('apps/admin/'),
    forbidden: (spec, target) =>
      /^@gabi\/web(\/|$)/.test(spec) ||
      /^(apps\/web|packages\/catalog\/scripts)\//.test(target ?? ''),
  },
];

// Alarme rápido: o catálogo roda também fora do navegador (Worker, Functions, CLIs).
const DOM_GLOBAL =
  /(?<![.\w])(?:document|window|location|localStorage|sessionStorage|navigator)\s*[.[]/;
/** `… from '…'` (também em import de várias linhas), `import('…')` e `import '…'`. */
const IMPORTS =
  /\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"`]([^'"`]+)['"`]|\bimport\s*['"]([^'"]+)['"]/gm;

/** O alvo de um import relativo, como caminho do repositório; pacote e `node:` dão `null`. */
export function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) {
    return null;
  }
  const parts = from.split('/').slice(0, -1);
  for (const part of spec.split('/')) {
    if (part === '..') {
      parts.pop();
    } else if (part !== '.') {
      parts.push(part);
    }
  }
  return parts.join('/');
}

/** Os imports de um arquivo, com a linha. */
function importsOf(text: string): { spec: string; line: number }[] {
  return [...text.matchAll(IMPORTS)].map((match) => ({
    spec: (match[1] ?? match[2] ?? match[3]) as string,
    line: text.slice(0, match.index).split('\n').length,
  }));
}

/** Linha de código (não comentário) de `packages/catalog/src/` que usa um global do navegador. */
function usesDom(path: string, line: string): boolean {
  return (
    path.startsWith('packages/catalog/src/') &&
    !/^\s*(\/\/|\/?\*)/.test(line) &&
    DOM_GLOBAL.test(line)
  );
}

/** Imports proibidos e DOM em `packages/catalog/src/`, com o arquivo e a linha. */
export function checkArchitecture(files: readonly SourceFile[]): ArchitectureFinding[] {
  const findings: ArchitectureFinding[] = [];
  for (const file of files) {
    const rules = ARCHITECTURE_RULES.filter((rule) => rule.applies(file.path));
    for (const { spec, line } of importsOf(file.text)) {
      const target = resolveImport(file.path, spec);
      const broken = rules.filter((rule) => rule.forbidden(spec, target));
      findings.push(...broken.map((rule) => ({ path: file.path, line, rule: rule.name })));
    }
    file.text.split('\n').forEach((text, index) => {
      if (usesDom(file.path, text)) {
        findings.push({ path: file.path, line: index + 1, rule: 'packages/catalog/src sem DOM' });
      }
    });
  }
  return findings.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}

/** Bytes de JS e de CSS de um diretório de build. */
export interface BundleSizes {
  jsBytes: number;
  cssBytes: number;
}

/**
 * Builds medidos (#176): o que o visitante baixa (`apps/web/dist/client`), o Worker do site
 * (`apps/web/dist/server`, só JS: conta para o limite de tamanho do Worker) e o admin
 * (`apps/admin/dist`).
 */
export const BUNDLE_DIRS: { dir: string; css: boolean }[] = [
  { dir: 'apps/web/dist/client', css: true },
  { dir: 'apps/web/dist/server', css: false },
  { dir: 'apps/admin/dist', css: true },
];

export interface Baseline {
  /** Bytes de JS e de CSS de cada build de `BUNDLE_DIRS`, medidos (#176, 29/10/2026). */
  bundle: Record<string, BundleSizes>;
  /** Funções acima do teto de complexidade do Biome, por arquivo, na medição. */
  complexity: Record<string, number>;
}

/** Margem padrão do orçamento de bundle sobre a medição. */
export const BUNDLE_MARGIN = 0.15;

/**
 * Margem por build, quando difere da padrão. Decisão do dono na #784 (08/12/2026): o admin fica
 * atrás do Access e não pesa no Lighthouse, e o site segue com 15%, que protege o Lighthouse 100 e
 * a carga da Home. Os 130% do admin dobram o teto anterior (1,15 × 2 = 2,3 × a medição, #784): a
 * linha de base fica como está para não disparar `baselineRaised` antes da publicação. Se a linha
 * de base do admin for remedida, a margem do admin volta a 1.0, para o teto seguir em 2 × a
 * medição (adendo na #784).
 */
export const BUNDLE_MARGIN_BY_DIR: Readonly<Record<string, number>> = Object.freeze({
  'apps/admin/dist': 1.3,
});

/** Margem do orçamento de um build: a da pasta ou a padrão. */
export function bundleMargin(dir: string): number {
  const own = Object.hasOwn(BUNDLE_MARGIN_BY_DIR, dir) ? BUNDLE_MARGIN_BY_DIR[dir] : undefined;
  return own ?? BUNDLE_MARGIN;
}

export interface BundleResult {
  dir: string;
  ok: boolean;
  jsBytes: number;
  cssBytes: number;
  jsBudget: number;
  cssBudget: number;
  /** Diferença para a linha de base (o relatório a cita). */
  jsDelta: number;
  cssDelta: number;
}

/**
 * Tamanho de cada build contra o orçamento (medição + `bundleMargin` da pasta). Build sem linha de
 * base falha: quem põe um build novo na linha de base é o dono.
 */
export function checkBundle(
  sizes: Record<string, BundleSizes>,
  baseline: Baseline
): BundleResult[] {
  return Object.entries(sizes).map(([dir, size]) => {
    const base = baseline.bundle[dir];
    const margin = 1 + bundleMargin(dir);
    const jsBudget = base ? Math.round(base.jsBytes * margin) : 0;
    const cssBudget = base ? Math.round(base.cssBytes * margin) : 0;
    return {
      dir,
      ok: base !== undefined && size.jsBytes <= jsBudget && size.cssBytes <= cssBudget,
      ...size,
      jsBudget,
      cssBudget,
      jsDelta: size.jsBytes - (base?.jsBytes ?? 0),
      cssDelta: size.cssBytes - (base?.cssBytes ?? 0),
    };
  });
}

export interface ComplexityFinding {
  path: string;
  count: number;
  baseline: number;
}

/**
 * Catraca de complexidade: nenhum arquivo ganha função acima do teto do Biome
 * (`noExcessiveCognitiveComplexity`, 15) além da linha de base. Arquivo novo tem linha de base 0.
 * Baixar é livre (e a linha de base pode descer junto, no mesmo PR).
 */
export function checkComplexity(
  counts: Record<string, number>,
  baseline: Baseline
): ComplexityFinding[] {
  return Object.entries(counts)
    .filter(([path, count]) => count > (baseline.complexity[path] ?? 0))
    .map(([path, count]) => ({ path, count, baseline: baseline.complexity[path] ?? 0 }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Linha de base velha: arquivo que baixou de complexidade (ou sumiu) sem a linha de base descer
 * junto. Falha, para a catraca não "esquecer" a melhoria e deixar o próximo PR voltar ao número antigo.
 */
export function staleBaseline(counts: Record<string, number>, baseline: Baseline): string[] {
  return Object.entries(baseline.complexity)
    .filter(([path, base]) => (counts[path] ?? 0) < base)
    .map(([path, base]) => `${path}: ${counts[path] ?? 0} < ${base}`)
    .sort();
}

/**
 * A linha de base só desce sem o dono (#176): um número que sobe, um arquivo ou build novo, um build
 * que some, ou a complexidade que desce num arquivo que o diff não mudou (a queda veio da medição:
 * pasta tirada da varredura, configuração do Biome) vêm de um PR que afrouxou o próprio limite.
 * `before` ausente (primeira vez): nada. `changed`: os caminhos que o diff mudou desde a base.
 */
export function baselineRaised(
  before: Baseline | null,
  after: Baseline,
  changed: ReadonlySet<string> = new Set()
): string[] {
  if (!before) {
    return [];
  }
  return [...raisedBundle(before, after), ...raisedComplexity(before, after, changed)].sort();
}

/** Build que cresce, build novo e build que some da linha de base. */
function raisedBundle(before: Baseline, after: Baseline): string[] {
  const raised = Object.entries(after.bundle).flatMap(([dir, size]) =>
    (['jsBytes', 'cssBytes'] as const)
      .filter((key) => size[key] > (before.bundle[dir]?.[key] ?? 0))
      .map((key) => `bundle.${dir}.${key}`)
  );
  const removed = Object.keys(before.bundle)
    .filter((dir) => !(dir in after.bundle))
    .map((dir) => `bundle.${dir} (removido)`);
  return [...raised, ...removed];
}

/** Arquivo que sobe ou entra na complexidade, e o que desce sem o diff mudar o arquivo. */
function raisedComplexity(
  before: Baseline,
  after: Baseline,
  changed: ReadonlySet<string>
): string[] {
  const raised = Object.entries(after.complexity)
    .filter(([path, count]) => count > (before.complexity[path] ?? 0))
    .map(([path]) => `complexity.${path}`);
  const measured = Object.entries(before.complexity)
    .filter(([path, count]) => (after.complexity[path] ?? 0) < count && !changed.has(path))
    .map(([path]) => `complexity.${path} (desceu sem mudar o arquivo)`);
  return [...raised, ...measured];
}

/** Peso de um `biome-ignore-all`/`-start`: estoura qualquer linha de base (é proibido). */
const BLANKET = 1000;
// A regra, o grupo `lint/complexity` inteiro ou o `lint` inteiro (também `-all` e `-start`).
const SUPPRESSION =
  /biome-ignore(?:-all|-start)?\s+lint(?:\/complexity(?:\/noExcessiveCognitiveComplexity)?)?(?=[\s:(]|$)/gm;

/** `biome-ignore` da regra de complexidade por arquivo: cada um conta como uma função acima do teto. */
export function suppressedComplexity(files: readonly SourceFile[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const file of files) {
    // `-all` e `-start` suprimem várias funções de uma vez: valem como proibidas (estouram a catraca).
    const found = [...file.text.matchAll(SUPPRESSION)].reduce(
      (total, match) => total + (/biome-ignore-(?:all|start)/.test(match[0]) ? BLANKET : 1),
      0
    );
    if (found > 0) {
      counts[file.path] = found;
    }
  }
  return counts;
}

/** Soma contagens por arquivo. */
export function addCounts(...all: Record<string, number>[]): Record<string, number> {
  const total: Record<string, number> = {};
  for (const counts of all) {
    for (const [path, n] of Object.entries(counts)) {
      total[path] = (total[path] ?? 0) + n;
    }
  }
  return total;
}

/** Conta as funções acima do teto por arquivo, do JSON do `biome lint --reporter=json`. */
export function complexityCounts(report: unknown): Record<string, number> {
  const parsed = report as {
    diagnostics?: unknown;
    summary?: { diagnosticsNotPrinted?: unknown; changed?: unknown; unchanged?: unknown };
  } | null;
  const diagnostics = parsed?.diagnostics;
  if (!Array.isArray(diagnostics)) {
    throw new Error('biome sem relatório válido: falha fechada');
  }
  const summary = parsed?.summary;
  if ((summary?.diagnosticsNotPrinted ?? 0) !== 0) {
    throw new Error('biome cortou o relatório (diagnosticsNotPrinted): falha fechada');
  }
  if (Number(summary?.changed ?? 0) + Number(summary?.unchanged ?? 0) === 0) {
    throw new Error('biome não examinou nenhum arquivo: falha fechada');
  }
  const counts: Record<string, number> = {};
  for (const item of diagnostics as { category?: string; location?: { path?: unknown } }[]) {
    const path = item.location?.path;
    if (
      item.category === 'lint/complexity/noExcessiveCognitiveComplexity' &&
      typeof path === 'string'
    ) {
      counts[path] = (counts[path] ?? 0) + 1;
    }
  }
  return counts;
}

export interface QualityResult {
  architecture: ArchitectureFinding[];
  bundle: BundleResult[];
  complexity: ComplexityFinding[];
  /** O que a linha de base subiu em relação à base do diff: decisão do dono. */
  baselineRaised: string[];
  /** Arquivos que baixaram sem a linha de base descer junto. */
  staleBaseline: string[];
  /** Falha do `build-storybook` do web (#185): nem o CI nem o `npm test` o rodam. */
  storybook: string[];
}

export function qualityVerdict(result: QualityResult): boolean {
  return (
    result.architecture.length === 0 &&
    result.bundle.length > 0 &&
    result.bundle.every((build) => build.ok) &&
    result.complexity.length === 0 &&
    result.baselineRaised.length === 0 &&
    result.staleBaseline.length === 0 &&
    result.storybook.length === 0
  );
}

/**
 * JS (`.js`, `.mjs`) e CSS de um diretório de build, recursivo; sem JS, falha fechada. Sem CSS só
 * vale com `css: false` (o Worker do site não tem CSS).
 */
export function bundleSizes(dir: string, { css = true } = {}): BundleSizes {
  const walk = (path: string): string[] =>
    readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? walk(join(path, entry.name)) : [join(path, entry.name)]
    );
  let files: string[];
  try {
    files = walk(dir).filter((path) => /\.(m?js|css)$/.test(path));
  } catch {
    throw new Error(
      `sem ${dir}: rode \`npm run build:web\` e \`npm run build:admin\` antes (falha fechada)`
    );
  }
  const sum = (pattern: RegExp) =>
    files
      .filter((path) => pattern.test(path))
      .reduce((total, path) => total + statSync(path).size, 0);
  const sizes = { jsBytes: sum(/\.m?js$/), cssBytes: sum(/\.css$/) };
  if (sizes.jsBytes === 0 || (css && sizes.cssBytes === 0)) {
    throw new Error(`${dir} sem JS ou sem CSS: build incompleto (falha fechada)`);
  }
  return sizes;
}
