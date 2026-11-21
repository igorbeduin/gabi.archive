import { describe, expect, it } from 'vitest';
import {
  aggregateRuns,
  benchmarkWarning,
  FORM_FACTORS,
  median,
  NOTES_MARKER,
  preservedNotes,
  publicUrl,
  ROUTES,
  RUNS_PER_ROUTE,
  runDetails,
  safeBaseUrl,
  summarizeRun,
  toMarkdown,
} from '../../scripts/lighthouse-report.mjs';

// Agregação do `npm run audit:lighthouse` (#551): mediana das execuções e tabela do baseline.

/** Um LHR mínimo com só o que o resumo lê. */
function lhr({
  perf,
  lcp,
  tbt,
  bytes,
  benchmarkIndex = 1500,
}: {
  perf: number;
  lcp: number;
  tbt: number;
  bytes: number;
  benchmarkIndex?: number;
}) {
  return {
    finalDisplayedUrl: 'http://localhost:4321/',
    environment: { benchmarkIndex },
    categories: {
      performance: { score: perf / 100, auditRefs: [] },
      accessibility: { score: 1, auditRefs: [] },
      'best-practices': { score: 0.96, auditRefs: [] },
      seo: { score: 1, auditRefs: [] },
    },
    audits: {
      'first-contentful-paint': { numericValue: 1200 },
      'largest-contentful-paint': { numericValue: lcp },
      'total-blocking-time': { numericValue: tbt },
      'cumulative-layout-shift': { numericValue: 0 },
      'total-byte-weight': { numericValue: bytes },
      metrics: { details: { items: [{ observedLoad: 500 }] } },
      'network-requests': {
        details: {
          items: [
            { resourceType: 'Document', networkEndTime: 30, transferSize: 60_000 },
            { resourceType: 'Script', networkEndTime: 300, transferSize: 10_240 },
            { resourceType: 'Script', networkEndTime: 900, transferSize: 70_000 },
          ],
        },
      },
      'network-dependency-tree-insight': {
        details: {
          items: [
            {
              type: 'list-section',
              value: {
                type: 'network-tree',
                chains: {
                  doc: {
                    navStartToEndTime: 30,
                    children: {
                      a: { navStartToEndTime: 300, children: { b: { navStartToEndTime: 610 } } },
                      c: { navStartToEndTime: 280, children: {} },
                    },
                  },
                },
              },
            },
          ],
        },
      },
    },
  };
}

describe('median', () => {
  it('pega o do meio numa lista ímpar, fora de ordem', () => {
    expect(median([5, 1, 3])).toBe(3);
  });

  it('faz a média dos dois do meio numa lista par', () => {
    expect(median([4, 1, 3, 10])).toBe(3.5);
  });

  it('ignora valores ausentes e devolve null sem nenhum número', () => {
    expect(median([null, 7, undefined, Number.NaN])).toBe(7);
    expect(median([null, undefined])).toBeNull();
    expect(median([])).toBeNull();
  });
});

describe('summarizeRun', () => {
  it('lê notas, métricas, JS antes do load e a árvore de dependências', () => {
    const run = summarizeRun(lhr({ perf: 81, lcp: 4600, tbt: 90, bytes: 1_700_000 }));
    expect(run.scores).toEqual({
      performance: 81,
      accessibility: 100,
      bestPractices: 96,
      seo: 100,
    });
    expect(run.metrics.lcp).toBe(4600);
    expect(run.metrics.totalBytes).toBe(1_700_000);
    expect(run.benchmarkIndex).toBe(1500);
    // Só o script que terminou antes do `load` (500 ms) conta.
    expect(run.metrics.jsRequests).toBe(2);
    expect(run.metrics.jsRequestsBeforeLoad).toBe(1);
    expect(run.metrics.jsBytesBeforeLoad).toBe(10_240);
    expect(run.dependencyTree).toEqual({ nodes: 4, depth: 3, longestMs: 610 });
  });
});

describe('aggregateRuns', () => {
  // Cada coluna tem a mediana numa execução diferente: Performance e TBT na 3ª, LCP, peso e
  // benchmarkIndex na 1ª. Copiar a execução representativa daria LCP 5200, peso 1,8 MB e 1400.
  const runs = [
    summarizeRun(lhr({ perf: 70, lcp: 4600, tbt: 300, bytes: 1_700_000, benchmarkIndex: 1500 })),
    summarizeRun(lhr({ perf: 90, lcp: 2100, tbt: 20, bytes: 1_600_000, benchmarkIndex: 1600 })),
    summarizeRun(lhr({ perf: 81, lcp: 5200, tbt: 90, bytes: 1_800_000, benchmarkIndex: 1400 })),
  ];

  it('dá a mediana de cada coluna, independente das outras', () => {
    const agg = aggregateRuns(runs);
    expect(agg.scores.performance).toBe(81);
    expect(agg.metrics.tbt).toBe(90);
    expect(agg.metrics.lcp).toBe(4600);
    expect(agg.metrics.totalBytes).toBe(1_700_000);
    expect(agg.benchmarkIndex).toBe(1500);
  });

  it('a execução representativa é a do Performance mediano', () => {
    expect(aggregateRuns(runs).representative).toBe(2);
  });
});

describe('URLs no relatório', () => {
  it('a base perde usuário, senha, query e fragmento', () => {
    expect(safeBaseUrl('http://user:segredo@localhost:4331/?token=x#a')).toBe(
      'http://localhost:4331'
    );
    expect(safeBaseUrl('https://beta.exemplo.dev/sub/')).toBe('https://beta.exemplo.dev/sub');
    expect(safeBaseUrl('não é url')).toBe('(URL inválida)');
  });

  it('pedidos guardam só o caminho (mesma origem) ou host e caminho, nunca a query', () => {
    const base = 'http://user:segredo@localhost:4331';
    expect(publicUrl('http://localhost:4331/_astro/gsap.js?v=1', base)).toBe('/_astro/gsap.js');
    expect(publicUrl('https://pub-x.r2.dev/a/b.webp?sig=abc', base)).toBe('pub-x.r2.dev/a/b.webp');
    expect(publicUrl('Unattributable', base)).toBe('Unattributable');
    expect(publicUrl(null, base)).toBeNull();
  });

  it('o resumo e os detalhes de uma execução não levam host, credencial nem query', () => {
    const base = 'http://user:segredo@localhost:4321';
    const report = lhr({ perf: 81, lcp: 4600, tbt: 90, bytes: 1_700_000 });
    report.finalDisplayedUrl = 'http://localhost:4321/?k=1';
    Object.assign(report.audits, {
      'bootup-time': {
        details: {
          items: [{ url: 'http://localhost:4321/_astro/a.js?x=1', total: 5, scripting: 1 }],
        },
      },
      'total-byte-weight': {
        numericValue: 1_700_000,
        details: { items: [{ url: 'https://pub-x.r2.dev/m.webp?sig=2', totalBytes: 9 }] },
      },
    });
    const text = JSON.stringify([summarizeRun(report, base), runDetails(report, base)]);
    expect(summarizeRun(report, base).finalUrl).toBe('/');
    expect(text).not.toMatch(/localhost|segredo|user|\?/);
    expect(text).toContain('pub-x.r2.dev/m.webp');
  });

  it('o markdown mostra a base sem credenciais e o commit desconhecido de servidor externo', () => {
    const md = toMarkdown({
      generatedAt: '2026-11-21T00:00:00.000Z',
      commit: null,
      baseUrl: 'http://user:segredo@localhost:4331/?t=1',
      runsPerRoute: 3,
      benchmarkIndex: { min: 1500, median: 1500, max: 1500 },
      results: [],
    });
    expect(md).toContain('Base: `http://localhost:4331`.');
    expect(md).not.toContain('segredo');
    expect(md).toContain('commit desconhecido');
  });
});

describe('benchmarkWarning', () => {
  it('avisa abaixo de 1000 e fica quieto a partir dele', () => {
    expect(benchmarkWarning(312)).toMatch(/312 está abaixo de 1000/);
    expect(benchmarkWarning(1000)).toBeNull();
    expect(benchmarkWarning(2021.5)).toBeNull();
    expect(benchmarkWarning(null)).toMatch(/não informado/);
  });
});

describe('cobertura do script', () => {
  it('mede celular e desktop, 3 vezes, nas 9 rotas da #551', () => {
    expect(FORM_FACTORS).toEqual(['mobile', 'desktop']);
    expect(RUNS_PER_ROUTE).toBe(3);
    expect(ROUTES.map((r) => r.path)).toEqual([
      '/',
      '/en',
      '/about',
      '/trabalhos',
      '/branding',
      '/colagens',
      '/archive',
      '/contato',
      expect.stringMatching(/^\/showcase\/[a-z0-9-]+$/),
    ]);
  });
});

describe('toMarkdown', () => {
  function report(benchmarkIndex: number) {
    const runs = [
      summarizeRun(lhr({ perf: 70, lcp: 5200, tbt: 300, bytes: 1_800_000, benchmarkIndex })),
      summarizeRun(lhr({ perf: 90, lcp: 2100, tbt: 20, bytes: 1_600_000, benchmarkIndex })),
      summarizeRun(lhr({ perf: 81, lcp: 4600, tbt: 90, bytes: 1_700_000, benchmarkIndex })),
    ];
    const row = (formFactor: string) => ({
      route: '/',
      name: 'home',
      formFactor,
      median: aggregateRuns(runs),
      runs,
      details: {
        bootup: [{ url: 'http://localhost:4321/_astro/gsap.js', totalMs: 410, scriptingMs: 73 }],
        mainThread: [],
        bytes: [{ url: 'http://localhost:4321/images/flores.webp', bytes: 1_085_309 }],
        failing: [],
      },
    });
    return {
      generatedAt: '2026-11-21T00:00:00.000Z',
      commit: 'abc1234',
      lighthouseVersion: '13.4.1',
      baseUrl: 'http://localhost:4321',
      runsPerRoute: 3,
      blockedUrlPatterns: ['*r2.dev*'],
      benchmarkIndex: { min: benchmarkIndex, median: benchmarkIndex, max: benchmarkIndex },
      results: [row('mobile'), row('desktop')],
    };
  }

  it('monta uma linha por rota e formato com as medianas', () => {
    const md = toMarkdown(report(1500));
    expect(md).toContain('## Celular');
    expect(md).toContain('## Desktop');
    expect(md).toContain('| Rota | Perf | a11y | BP | SEO | FCP | LCP | TBT | CLS | Peso total |');
    expect(
      md.match(
        /^\| `\/` \| 81 \| 100 \| 96 \| 100 \| 1,2 s \| 4,6 s \| 90 ms \| 0,000 \| 1660 KiB \|$/gm
      )
    ).toHaveLength(2);
    expect(md).toContain('10 KiB | 1 / 2 | 4 / 3 / 610 ms |');
    expect(md).toContain('`/images/flores.webp`: 1060 KiB');
    expect(md).toContain('`*r2.dev*`');
    expect(md).toContain('commit `abc1234`');
    expect(md).not.toContain('Aviso:');
  });

  it('avisa no topo quando o benchmarkIndex fica abaixo de 1000', () => {
    expect(toMarkdown(report(312))).toContain(
      '> **Aviso:** benchmarkIndex 312 está abaixo de 1000'
    );
  });

  it('preserva as notas escritas à mão depois da marca', () => {
    const previous = `# velho\n\n| tabela velha |\n\n${NOTES_MARKER}\n\n## Notas\n\nTexto à mão.\n`;
    const notes = preservedNotes(previous);
    expect(notes.startsWith(NOTES_MARKER)).toBe(true);
    const md = toMarkdown(report(1500), notes);
    expect(md).toContain('Texto à mão.');
    expect(md).not.toContain('tabela velha');
    expect(preservedNotes('sem marca')).toBe('');
  });
});
