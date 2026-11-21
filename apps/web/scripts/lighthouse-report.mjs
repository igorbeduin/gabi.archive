// Agregação do baseline do Lighthouse (#551): resumo de cada execução, mediana das execuções de
// cada rota e a tabela do `docs/performance/lighthouse-baseline.md`. Funções puras, sem Chrome nem
// rede; o CLI que mede é o `lighthouse-baseline.js`, e o `lighthouse-report.test.ts` cobre isto.

/** Rotas medidas: as páginas do menu, a Home em inglês e um case. */
export const ROUTES = [
  { path: '/', name: 'home' },
  { path: '/en', name: 'home-en' },
  { path: '/about', name: 'about' },
  { path: '/trabalhos', name: 'trabalhos' },
  { path: '/branding', name: 'branding' },
  { path: '/colagens', name: 'colagens' },
  { path: '/archive', name: 'archive' },
  { path: '/contato', name: 'contato' },
  { path: '/showcase/leticia-piercer', name: 'case' },
];

export const FORM_FACTORS = ['mobile', 'desktop'];

export const RUNS_PER_ROUTE = 3;

/**
 * Abaixo disto a máquina está lenta ou carregada, e o Lighthouse avisa que o TBT e o LCP saem
 * inflados (o perfil de 18/11/2026 rodou com 312).
 */
export const MIN_BENCHMARK_INDEX = 1000;

/** Quantos itens dos maiores custos (CPU e bytes) cada rota guarda no JSON. */
export const TOP_COSTS = 5;

/**
 * A base que vai para o JSON e o markdown: sem usuário, senha, query nem fragmento (o
 * `LIGHTHOUSE_URL` pode trazer credenciais, e o relatório é versionado).
 */
export function safeBaseUrl(base) {
  try {
    const url = new URL(base);
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.href.replace(/\/+$/, '');
  } catch {
    return '(URL inválida)';
  }
}

/**
 * Uma URL de pedido como o relatório guarda: só o caminho quando é da mesma origem da base; de
 * outra origem, host e caminho. Nunca a query nem credenciais. O que não é URL (ex.:
 * `Unattributable`) passa igual.
 */
export function publicUrl(url, base) {
  if (url == null) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  let origin = null;
  try {
    origin = new URL(base).origin;
  } catch {
    // sem base válida, tudo é de outra origem
  }
  return parsed.origin === origin ? parsed.pathname : `${parsed.host}${parsed.pathname}`;
}

/** Mediana dos números da lista; ignora `null`/`undefined`/NaN; `null` se não sobrar nenhum. */
export function median(values) {
  const nums = values
    .filter((v) => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (nums.length === 0) {
    return null;
  }
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

function scorePct(category) {
  if (!category || category.score == null) {
    return null;
  }
  return Math.round(category.score * 100);
}

function numeric(audits, id) {
  const value = audits[id]?.numericValue;
  return typeof value === 'number' ? value : null;
}

function items(audits, id) {
  const list = audits[id]?.details?.items;
  return Array.isArray(list) ? list : [];
}

/** Nós, profundidade e fim da cadeia mais longa do `network-dependency-tree-insight`. */
export function dependencyTreeSummary(audits) {
  const sections = items(audits, 'network-dependency-tree-insight');
  const tree = sections.find((s) => s?.value?.type === 'network-tree')?.value;
  if (!tree?.chains) {
    return null;
  }
  let nodes = 0;
  let depth = 0;
  let longestMs = 0;
  const walk = (chains, level) => {
    for (const node of Object.values(chains)) {
      nodes += 1;
      depth = Math.max(depth, level);
      longestMs = Math.max(longestMs, node.navStartToEndTime ?? 0);
      if (node.children) {
        walk(node.children, level + 1);
      }
    }
  };
  walk(tree.chains, 1);
  return { nodes, depth, longestMs };
}

/**
 * JS transferido antes do evento `load` (aproximado: os tempos do `network-requests` contam do
 * primeiro pedido, e o `load` do `metrics` conta do início da navegação). É onde aparece o ganho
 * da #550, que o `network-dependency-tree` não mostra (ele conta os `import()` depois do `load`).
 */
function scriptsBeforeLoad(audits) {
  const load = items(audits, 'metrics')[0]?.observedLoad;
  const scripts = items(audits, 'network-requests').filter((r) => r.resourceType === 'Script');
  const before = typeof load === 'number' ? scripts.filter((r) => r.networkEndTime <= load) : [];
  return {
    jsRequests: scripts.length,
    jsRequestsBeforeLoad: before.length,
    jsBytesBeforeLoad: before.reduce((sum, r) => sum + (r.transferSize ?? 0), 0),
  };
}

/** Números de uma execução (um LHR), no formato que a mediana e a tabela usam. */
export function summarizeRun(lhr, base) {
  const audits = lhr.audits ?? {};
  return {
    finalUrl: publicUrl(lhr.finalDisplayedUrl ?? null, base),
    benchmarkIndex: lhr.environment?.benchmarkIndex ?? null,
    scores: {
      performance: scorePct(lhr.categories?.performance),
      accessibility: scorePct(lhr.categories?.accessibility),
      bestPractices: scorePct(lhr.categories?.['best-practices']),
      seo: scorePct(lhr.categories?.seo),
    },
    metrics: {
      fcp: numeric(audits, 'first-contentful-paint'),
      lcp: numeric(audits, 'largest-contentful-paint'),
      tbt: numeric(audits, 'total-blocking-time'),
      cls: numeric(audits, 'cumulative-layout-shift'),
      speedIndex: numeric(audits, 'speed-index'),
      ttfb: numeric(audits, 'server-response-time'),
      totalBytes: numeric(audits, 'total-byte-weight'),
      bootupMs: numeric(audits, 'bootup-time'),
      mainThreadMs: numeric(audits, 'mainthread-work-breakdown'),
      ...scriptsBeforeLoad(audits),
    },
    dependencyTree: dependencyTreeSummary(audits),
  };
}

/** Custos detalhados de uma execução: maiores scripts (CPU), maiores arquivos e auditorias reprovadas. */
export function runDetails(lhr, base, limit = TOP_COSTS) {
  const audits = lhr.audits ?? {};
  const failing = [];
  for (const [categoryId, category] of Object.entries(lhr.categories ?? {})) {
    for (const ref of category.auditRefs ?? []) {
      const audit = audits[ref.id];
      if (ref.weight > 0 && audit?.score != null && audit.score < 0.9) {
        failing.push({
          category: categoryId,
          id: ref.id,
          score: audit.score,
          display: audit.displayValue ?? null,
        });
      }
    }
  }
  return {
    bootup: items(audits, 'bootup-time')
      .slice(0, limit)
      .map((i) => ({ url: publicUrl(i.url, base), totalMs: i.total, scriptingMs: i.scripting })),
    mainThread: items(audits, 'mainthread-work-breakdown')
      .slice(0, limit)
      .map((i) => ({ group: i.groupLabel ?? i.group, ms: i.duration })),
    bytes: items(audits, 'total-byte-weight')
      .slice(0, limit)
      .map((i) => ({ url: publicUrl(i.url, base), bytes: i.totalBytes })),
    failing,
  };
}

function medianOf(runs, pick) {
  const values = runs.map(pick);
  return median(values);
}

/**
 * Mediana de cada número, coluna a coluna, sobre as execuções de uma rota. `representative` é o
 * índice da execução cujo Performance fica na mediana (a de onde saem os detalhes).
 */
export function aggregateRuns(runs) {
  const keysOf = (pick) => Object.keys(pick(runs[0] ?? {}) ?? {});
  const scores = Object.fromEntries(
    keysOf((r) => r.scores).map((k) => [k, medianOf(runs, (r) => r.scores?.[k])])
  );
  const metrics = Object.fromEntries(
    keysOf((r) => r.metrics).map((k) => [k, medianOf(runs, (r) => r.metrics?.[k])])
  );
  const trees = runs.map((r) => r.dependencyTree).filter(Boolean);
  const dependencyTree = trees.length
    ? {
        nodes: median(trees.map((t) => t.nodes)),
        depth: median(trees.map((t) => t.depth)),
        longestMs: median(trees.map((t) => t.longestMs)),
      }
    : null;
  let representative = 0;
  let best = Number.POSITIVE_INFINITY;
  runs.forEach((r, i) => {
    const distance = Math.abs((r.scores?.performance ?? 0) - (scores.performance ?? 0));
    if (distance < best) {
      best = distance;
      representative = i;
    }
  });
  return {
    scores,
    metrics,
    dependencyTree,
    benchmarkIndex: medianOf(runs, (r) => r.benchmarkIndex),
    representative,
  };
}

/** Aviso do `benchmarkIndex`, ou `null` quando a máquina está na faixa normal. */
export function benchmarkWarning(index) {
  if (typeof index !== 'number') {
    return 'benchmarkIndex não informado pelo Lighthouse: não dá para saber se a máquina estava carregada.';
  }
  if (index < MIN_BENCHMARK_INDEX) {
    return `benchmarkIndex ${Math.round(index)} está abaixo de ${MIN_BENCHMARK_INDEX}: máquina lenta ou carregada, TBT e LCP saem inflados. Meça de novo com a máquina livre.`;
  }
  return null;
}

const decimal = (value, digits) => value.toFixed(digits).replace('.', ',');

/** Milissegundos no formato da tabela: `90 ms` até 1 s, `2,6 s` depois. */
export function formatMs(ms) {
  if (ms == null) {
    return '—';
  }
  return ms < 1000 ? `${Math.round(ms)} ms` : `${decimal(ms / 1000, 1)} s`;
}

export function formatKiB(bytes) {
  return bytes == null ? '—' : `${Math.round(bytes / 1024)} KiB`;
}

function formatCls(cls) {
  return cls == null ? '—' : decimal(cls, 3);
}

function cell(value) {
  return value == null ? '—' : String(value);
}

function rounded(value) {
  return value == null ? '—' : String(Math.round(value));
}

function shortUrl(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

/** Marca do markdown: o que vem depois dela é escrito à mão e o script preserva. */
export const NOTES_MARKER = '<!-- notas: o audit:lighthouse preserva daqui para baixo -->';

/** O trecho escrito à mão (a partir da marca) de um markdown anterior, ou `''`. */
export function preservedNotes(previous) {
  const at = previous?.indexOf(NOTES_MARKER) ?? -1;
  return at === -1 ? '' : previous.slice(at);
}

function routeTable(report, formFactor) {
  const lines = [
    '| Rota | Perf | a11y | BP | SEO | FCP | LCP | TBT | CLS | Peso total |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const row of report.results.filter((r) => r.formFactor === formFactor)) {
    const { scores, metrics } = row.median;
    lines.push(
      `| \`${row.route}\` | ${cell(scores.performance)} | ${cell(scores.accessibility)} | ${cell(scores.bestPractices)} | ${cell(scores.seo)} | ${formatMs(metrics.fcp)} | ${formatMs(metrics.lcp)} | ${formatMs(metrics.tbt)} | ${formatCls(metrics.cls)} | ${formatKiB(metrics.totalBytes)} |`
    );
  }
  return lines;
}

function scriptTable(report, formFactor) {
  const lines = [
    '| Rota | TTFB | JS antes do `load` | Pedidos de JS (antes do `load` / total) | Árvore de dependências (nós / profundidade / fim) |',
    '| :--- | ---: | ---: | ---: | ---: |',
  ];
  for (const row of report.results.filter((r) => r.formFactor === formFactor)) {
    const { metrics, dependencyTree: tree } = row.median;
    const treeCell = tree ? `${tree.nodes} / ${tree.depth} / ${formatMs(tree.longestMs)}` : '—';
    lines.push(
      `| \`${row.route}\` | ${formatMs(metrics.ttfb)} | ${formatKiB(metrics.jsBytesBeforeLoad)} | ${cell(metrics.jsRequestsBeforeLoad)} / ${cell(metrics.jsRequests)} | ${treeCell} |`
    );
  }
  return lines;
}

function costLines(row) {
  if (!row?.details) {
    return [];
  }
  return [
    `CPU (\`bootup-time\`, execução representativa ${row.median.representative + 1}):`,
    '',
    ...row.details.bootup.map(
      (i, n) =>
        `${n + 1}. \`${shortUrl(i.url)}\`: ${formatMs(i.totalMs)} (script ${formatMs(i.scriptingMs)})`
    ),
    '',
    'Bytes (`total-byte-weight`):',
    '',
    ...row.details.bytes.map((i, n) => `${n + 1}. \`${shortUrl(i.url)}\`: ${formatKiB(i.bytes)}`),
  ];
}

function commitText(report) {
  if (report.commit) {
    return `commit \`${report.commit}\``;
  }
  return 'commit desconhecido (servidor externo sem `LIGHTHOUSE_COMMIT`: o build servido pode não ser o HEAD)';
}

/** O markdown do baseline: método, aviso da máquina, tabelas por formato e custos da Home. */
export function toMarkdown(report, notes = '') {
  const warning = benchmarkWarning(report.benchmarkIndex?.min ?? null);
  const blocked = report.blockedUrlPatterns?.length
    ? `Pedidos bloqueados: ${report.blockedUrlPatterns.map((p) => `\`${p}\``).join(', ')}.`
    : 'Nenhum pedido bloqueado.';
  const lines = [
    '# Baseline do Lighthouse',
    '',
    `Gerado em ${report.generatedAt} por \`npm run audit:lighthouse -w @gabi/web\`, ${commitText(report)}, Lighthouse ${report.lighthouseVersion ?? '?'}.`,
    '',
    `Base: \`${safeBaseUrl(report.baseUrl)}\`. ${report.runsPerRoute} execuções por rota e formato; cada número é a mediana das execuções, coluna a coluna. ${blocked}`,
    '',
    `\`benchmarkIndex\` do Lighthouse: mínimo ${rounded(report.benchmarkIndex?.min)}, mediana ${rounded(report.benchmarkIndex?.median)}, máximo ${rounded(report.benchmarkIndex?.max)}.`,
    '',
  ];
  if (warning) {
    lines.push(`> **Aviso:** ${warning}`, '');
  }
  lines.push(
    'Meta M5-02: Performance ≥ 90, LCP < 2,5 s, CLS < 0,1, INP < 200 ms; SEO 100. O INP só existe em campo (RUM); no laboratório o TBT é o indicador.',
    ''
  );
  for (const formFactor of FORM_FACTORS) {
    if (!report.results.some((r) => r.formFactor === formFactor)) {
      continue;
    }
    lines.push(
      `## ${formFactor === 'mobile' ? 'Celular' : 'Desktop'}`,
      '',
      ...routeTable(report, formFactor),
      '',
      ...scriptTable(report, formFactor),
      ''
    );
  }
  const home = report.results.find((r) => r.route === '/' && r.formFactor === 'mobile');
  if (home?.details) {
    lines.push('## Home no celular: maiores custos', '', ...costLines(home), '');
  }
  lines.push(
    'JSON completo ao lado: `docs/performance/lighthouse-baseline.json` (todas as execuções, a mediana e os detalhes da execução representativa).',
    ''
  );
  if (notes) {
    lines.push(notes.trimEnd(), '');
  }
  return lines.join('\n');
}
