import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { expect } from './expect.mjs';
import {
  addCounts,
  type Baseline,
  BUNDLE_DIRS,
  BUNDLE_MARGIN,
  baselineRaised,
  bundleMargin,
  bundleSizes,
  checkArchitecture,
  checkBundle,
  checkComplexity,
  complexityCounts,
  qualityVerdict,
  resolveImport,
  staleBaseline,
  suppressedComplexity,
} from './quality.ts';
import { biomeComplexity, repoSources, SOURCE_DIRS } from './quality-scan.ts';

// Checagens de qualidade, desempenho e arquitetura (#176, irmã da trama#140): cada uma falha no
// caso ruim.

const ROOT = join(import.meta.dirname, '..', '..');
/** Montado em partes: senão este arquivo de teste conta como supressão na própria varredura. */
const IGNORE = ['biome', 'ignore'].join('-');
const WEB = 'apps/web/dist/client';
const baseline: Baseline = {
  bundle: { [WEB]: { jsBytes: 1000, cssBytes: 100 } },
  complexity: { 'apps/admin/src/lib/music-board.ts': 2 },
};
const one = (jsBytes: number, cssBytes: number) =>
  checkBundle({ [WEB]: { jsBytes, cssBytes } }, baseline)[0];

describe('checkArchitecture', () => {
  it('acusa cada dependência proibida entre pacotes, com arquivo e linha', () => {
    const findings = checkArchitecture([
      {
        path: 'packages/catalog/src/a.ts',
        text: "import { x } from '../../../apps/web/src/lib/i18n.ts';\nimport 'node:fs';",
      },
      { path: 'packages/catalog/src/b.ts', text: "export { y } from 'cloudflare:workers';" },
      { path: 'packages/catalog/src/c.ts', text: "import { r } from '../scripts/lib/r2.ts';" },
      { path: 'apps/web/src/d.ts', text: "import { plan } from '@gabi/catalog/ingest';" },
      {
        path: 'apps/web/src/pages/e.astro',
        text: "---\nimport { b } from '../../../admin/src/lib/music-board.ts';\n---",
      },
      { path: 'apps/admin/functions/f.ts', text: "import { s } from '../../web/src/lib/seo.ts';" },
    ]);
    expect(findings.map((f) => `${f.path}:${f.line}`)).toEqual([
      'apps/admin/functions/f.ts:1',
      'apps/web/src/d.ts:1',
      'apps/web/src/pages/e.astro:2',
      'packages/catalog/src/a.ts:1',
      'packages/catalog/src/a.ts:2',
      'packages/catalog/src/b.ts:1',
      'packages/catalog/src/c.ts:1',
    ]);
  });

  it('DOM no catálogo é acusado; comentário e o que é permitido passam', () => {
    expect(
      checkArchitecture([
        { path: 'packages/catalog/src/x.ts', text: 'const w = window.innerWidth;' },
      ])
    ).toEqual([
      { path: 'packages/catalog/src/x.ts', line: 1, rule: 'packages/catalog/src sem DOM' },
    ]);
    expect(
      checkArchitecture([
        {
          path: 'packages/catalog/src/x.ts',
          text: "// usa document.title no site\nimport { a } from './schemas.ts';",
        },
        {
          path: 'apps/web/src/y.ts',
          text: "import { c } from '@gabi/catalog/fetch';\nconst d = document.body;",
        },
        { path: 'apps/admin/functions/z.ts', text: "import { p } from '@gabi/catalog/ingest';" },
        { path: 'packages/catalog/scripts/w.ts', text: "import { readFileSync } from 'node:fs';" },
      ])
    ).toEqual([]);
  });

  it('o site e o admin não importam os CLIs nem um ao outro, pelo nome ou pelo caminho', () => {
    const findings = checkArchitecture([
      { path: 'apps/web/src/a.ts', text: "import { b } from '@gabi/admin/src/lib/x.ts';" },
      {
        path: 'apps/web/src/b.ts',
        text: "import { p } from '../../../packages/catalog/src/ingest/plan-archive.ts';",
      },
      {
        path: 'apps/web/src/c.ts',
        text: "import { r } from '../../../packages/catalog/scripts/lib/r2.ts';",
      },
      { path: 'apps/admin/src/d.ts', text: "import { s } from '@gabi/web/src/lib/seo.ts';" },
      {
        path: 'apps/admin/functions/e.ts',
        text: "import { r } from '../../../packages/catalog/scripts/lib/r2.ts';",
      },
    ]);
    expect(findings.map((f) => f.path)).toEqual([
      'apps/admin/functions/e.ts',
      'apps/admin/src/d.ts',
      'apps/web/src/a.ts',
      'apps/web/src/b.ts',
      'apps/web/src/c.ts',
    ]);
  });
});

describe('o repositório de hoje (a mesma varredura do agent:quality)', () => {
  const sources = repoSources(ROOT);

  it('passa nas regras de dependência', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(checkArchitecture(sources)).toEqual([]);
  });

  it('a complexidade do Biome e as supressões batem com a linha de base, sem subir nem ficar velha', () => {
    const real = JSON.parse(
      readFileSync(join(ROOT, 'scripts/agent/quality-baseline.json'), 'utf8')
    ) as Baseline;
    const counts = addCounts(biomeComplexity(ROOT), suppressedComplexity(sources));
    expect(checkComplexity(counts, real)).toEqual([]);
    expect(staleBaseline(counts, real)).toEqual([]);
  });

  it('a varredura pula links simbólicos e pastas geradas', () => {
    const root = mkdtempSync(join(tmpdir(), 'gabi-scan-'));
    const outside = mkdtempSync(join(tmpdir(), 'gabi-fora-'));
    try {
      for (const dir of SOURCE_DIRS) {
        mkdirSync(join(root, dir), { recursive: true });
      }
      mkdirSync(join(root, 'scripts', 'node_modules'), { recursive: true });
      for (const file of ['apps/web/astro.config.mjs', 'apps/admin/astro.config.mjs']) {
        writeFileSync(join(root, file), '');
      }
      writeFileSync(join(outside, 'segredo.ts'), 'x');
      writeFileSync(join(root, 'scripts', 'a.ts'), 'export {};');
      writeFileSync(join(root, 'scripts', 'node_modules', 'b.ts'), 'export {};');
      symlinkSync(join(outside, 'segredo.ts'), join(root, 'scripts', 'link.ts'));
      expect(repoSources(root).map((f) => f.path)).toEqual([
        'apps/admin/astro.config.mjs',
        'apps/web/astro.config.mjs',
        'scripts/a.ts',
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('checkBundle', () => {
  it('passa até a medição + 15% e falha acima', () => {
    expect(one(1150, 115)).toMatchObject({ dir: WEB, ok: true, jsBudget: 1150, cssBudget: 115 });
    expect(one(1151, 100).ok).toBe(false);
    expect(one(100, 116).ok).toBe(false);
  });

  it('margem por pasta (#784): o orçamento do admin é 2,3 × a medição; o do site, 1,15 ×', () => {
    const measured = { jsBytes: 1000, cssBytes: 100 };
    const dirs = BUNDLE_DIRS.map((b) => b.dir);
    const results = checkBundle(
      Object.fromEntries(dirs.map((dir) => [dir, { jsBytes: 2300, cssBytes: 230 }])),
      { ...baseline, bundle: Object.fromEntries(dirs.map((dir) => [dir, measured])) }
    );
    const budget = (dir: string) => results.find((r) => r.dir === dir);
    expect(budget('apps/admin/dist')).toMatchObject({ ok: true, jsBudget: 2300, cssBudget: 230 });
    for (const dir of ['apps/web/dist/client', 'apps/web/dist/server']) {
      expect(budget(dir)).toMatchObject({ ok: false, jsBudget: 1150, cssBudget: 115 });
    }
    const [over] = checkBundle(
      { 'apps/admin/dist': { jsBytes: 2301, cssBytes: 230 } },
      { ...baseline, bundle: { 'apps/admin/dist': measured } }
    );
    expect(over?.ok).toBe(false);
    // Pasta sem margem própria e nome herdado de Object.prototype caem na padrão.
    expect(bundleMargin('apps/x/dist')).toBe(BUNDLE_MARGIN);
    expect(bundleMargin('constructor')).toBe(BUNDLE_MARGIN);
  });

  it('build sem linha de base falha: quem o põe na linha de base é o dono', () => {
    const [novo] = checkBundle({ 'apps/novo/dist': { jsBytes: 1, cssBytes: 1 } }, baseline);
    expect(novo?.ok).toBe(false);
  });

  it('a linha de base gravada tem os três builds e a complexidade', () => {
    const real = JSON.parse(
      readFileSync(join(ROOT, 'scripts/agent/quality-baseline.json'), 'utf8')
    ) as Baseline;
    expect(Object.keys(real.bundle).sort()).toEqual(BUNDLE_DIRS.map((b) => b.dir).sort());
    for (const { dir, css } of BUNDLE_DIRS) {
      expect(real.bundle[dir]?.jsBytes ?? 0).toBeGreaterThan(0);
      if (css) {
        expect(real.bundle[dir]?.cssBytes ?? 0).toBeGreaterThan(0);
      }
    }
    expect(Object.keys(real.complexity).length).toBeGreaterThan(0);
  });
});

describe('checkComplexity (catraca)', () => {
  it('arquivo que ganha função complexa além da linha de base falha; arquivo novo tem base 0; baixar passa', () => {
    const music = 'apps/admin/src/lib/music-board.ts';
    expect(checkComplexity({ [music]: 2 }, baseline)).toEqual([]);
    expect(checkComplexity({ [music]: 1 }, baseline)).toEqual([]);
    expect(checkComplexity({ [music]: 3, 'apps/web/src/novo.ts': 1 }, baseline)).toEqual([
      { path: music, count: 3, baseline: 2 },
      { path: 'apps/web/src/novo.ts', count: 1, baseline: 0 },
    ]);
  });

  it('conta pelo relatório do Biome; relatório inválido falha fechado', () => {
    const rule = 'lint/complexity/noExcessiveCognitiveComplexity';
    expect(
      complexityCounts({
        diagnostics: [
          { category: rule, location: { path: 'a.ts' } },
          { category: rule, location: { path: 'a.ts' } },
          { category: 'lint/style/x', location: { path: 'b.ts' } },
        ],
        summary: { unchanged: 3 },
      })
    ).toEqual({ 'a.ts': 2 });
    expect(() => complexityCounts(null)).toThrow(/falha fechada/);
    expect(() => complexityCounts({ summary: {} })).toThrow(/falha fechada/);
  });
});

describe('qualityVerdict', () => {
  it('ok só sem achado nenhum, e com algum build medido', () => {
    const clean = {
      architecture: [],
      bundle: checkBundle({ [WEB]: { jsBytes: 1, cssBytes: 1 } }, baseline),
      complexity: [],
      baselineRaised: [],
      staleBaseline: [],
      storybook: [],
    };
    expect(qualityVerdict(clean)).toBe(true);
    // O `build-storybook` que falha reprova (#185).
    expect(qualityVerdict({ ...clean, storybook: ['build-storybook falhou: …'] })).toBe(false);
    expect(qualityVerdict({ ...clean, bundle: [] })).toBe(false);
    expect(qualityVerdict({ ...clean, bundle: [one(2000, 1)] })).toBe(false);
    expect(qualityVerdict({ ...clean, baselineRaised: [`bundle.${WEB}.jsBytes`] })).toBe(false);
    expect(qualityVerdict({ ...clean, staleBaseline: ['a.ts: 0 < 1'] })).toBe(false);
    expect(qualityVerdict({ ...clean, architecture: [{ path: 'a', line: 1, rule: 'r' }] })).toBe(
      false
    );
    expect(qualityVerdict({ ...clean, complexity: [{ path: 'a', count: 1, baseline: 0 }] })).toBe(
      false
    );
  });
});

describe('checkArchitecture: o formato que o formatador gera', () => {
  it('import em várias linhas, dinâmico, dois na mesma linha e subpasta: todos acusados', () => {
    const cat = 'packages/catalog/src';
    const findings = checkArchitecture([
      { path: `${cat}/a.ts`, text: "import {\n  a,\n  b,\n} from '../scripts/lib/r2.ts';" },
      { path: `${cat}/b.ts`, text: "const m = await import('node:fs');" },
      {
        path: `${cat}/c.ts`,
        text: "import { x } from './schemas.ts'; import { y } from '../../../apps/web/src/x.ts';",
      },
      { path: `${cat}/sub/d.ts`, text: "import { z } from '../../scripts/check.ts';" },
      {
        path: `${cat}/e.ts`,
        text: "const a = 1; import 'cloudflare:workers';\nconst m = import(`../scripts/x.ts`);",
      },
    ]);
    expect(findings.map((f) => `${f.path}:${f.line}`)).toEqual([
      `${cat}/a.ts:4`,
      `${cat}/b.ts:1`,
      `${cat}/c.ts:1`,
      `${cat}/e.ts:1`,
      `${cat}/e.ts:2`,
      `${cat}/sub/d.ts:1`,
    ]);
    expect(resolveImport(`${cat}/sub/d.ts`, '../../scripts/check.ts')).toBe(
      'packages/catalog/scripts/check.ts'
    );
    expect(resolveImport('apps/web/src/x.ts', '@gabi/catalog')).toBeNull();
  });

  it('DOM: comentário de bloco, propriedade e texto que só parece não contam; location e colchete contam', () => {
    const scan = (text: string) =>
      checkArchitecture([{ path: 'packages/catalog/src/x.ts', text }]).length;
    expect(scan('/* window.foo */')).toBe(0);
    expect(scan('const s = opts.window.size;')).toBe(0);
    expect(scan('const a = location.href;')).toBe(1);
    expect(scan("const b = document['title'];")).toBe(1);
  });
});

describe('linha de base: só desce sem o dono, e desce junto', () => {
  it('subir número, acrescentar arquivo ou build é acusado; baixar não', () => {
    const before: Baseline = {
      bundle: { [WEB]: { jsBytes: 10, cssBytes: 5 } },
      complexity: { 'a.ts': 2 },
    };
    expect(baselineRaised(null, before)).toEqual([]);
    expect(
      baselineRaised(
        before,
        { bundle: { [WEB]: { jsBytes: 9, cssBytes: 5 } }, complexity: { 'a.ts': 1 } },
        new Set(['a.ts'])
      )
    ).toEqual([]);
    expect(
      baselineRaised(before, {
        bundle: {
          [WEB]: { jsBytes: 11, cssBytes: 5 },
          'apps/novo/dist': { jsBytes: 1, cssBytes: 0 },
        },
        complexity: { 'a.ts': 3, 'b.ts': 1 },
      })
    ).toEqual([
      'bundle.apps/novo/dist.jsBytes',
      `bundle.${WEB}.jsBytes`,
      'complexity.a.ts',
      'complexity.b.ts',
    ]);
  });

  it('build que some e complexidade que desce sem o diff mudar o arquivo também são acusados', () => {
    const before: Baseline = {
      bundle: {
        [WEB]: { jsBytes: 10, cssBytes: 5 },
        'apps/admin/dist': { jsBytes: 4, cssBytes: 1 },
      },
      complexity: { 'a.ts': 2, 'b.ts': 1 },
    };
    const after: Baseline = {
      bundle: { [WEB]: { jsBytes: 10, cssBytes: 5 } },
      complexity: { 'a.ts': 1 },
    };
    expect(baselineRaised(before, after, new Set(['a.ts']))).toEqual([
      'bundle.apps/admin/dist (removido)',
      'complexity.b.ts (desceu sem mudar o arquivo)',
    ]);
    // Com os dois arquivos no diff, descer é livre.
    expect(
      baselineRaised(before, { ...after, bundle: before.bundle }, new Set(['a.ts', 'b.ts']))
    ).toEqual([]);
  });

  it('arquivo que baixou ou sumiu sem a linha de base descer: velha', () => {
    const music = 'apps/admin/src/lib/music-board.ts';
    expect(staleBaseline({ [music]: 1 }, baseline)).toEqual([`${music}: 1 < 2`]);
    expect(staleBaseline({}, baseline)).toEqual([`${music}: 0 < 2`]);
    expect(staleBaseline({ [music]: 2 }, baseline)).toEqual([]);
  });

  it('biome-ignore da regra de complexidade conta como função acima do teto', () => {
    expect(
      suppressedComplexity([
        {
          path: 'a.ts',
          text: `// ${IGNORE} lint/complexity/noExcessiveCognitiveComplexity: grande\nfunction f() {}`,
        },
        { path: 'b.ts', text: `// ${IGNORE} lint/style/useBlockStatements: x` },
      ])
    ).toEqual({ 'a.ts': 1 });
    expect(
      suppressedComplexity([
        { path: 'c.ts', text: `// ${IGNORE} lint/complexity: grupo todo` },
        {
          path: 'd.ts',
          text: `// ${IGNORE} lint: tudo\n/* ${IGNORE}-all lint/complexity: arquivo */`,
        },
        {
          path: 'e.ts',
          text: `// ${IGNORE}-start lint/complexity/noExcessiveCognitiveComplexity: bloco`,
        },
        { path: 'f.ts', text: `// ${IGNORE} lint/correctness/noUnused: outra regra` },
      ])
    ).toEqual({ 'c.ts': 1, 'd.ts': 1001, 'e.ts': 1000 });
  });
});

describe('falha fechada', () => {
  it('relatório do Biome cortado ou sem nenhum arquivo examinado', () => {
    expect(() =>
      complexityCounts({ diagnostics: [], summary: { diagnosticsNotPrinted: 3, unchanged: 5 } })
    ).toThrow(/cortou/);
    expect(() =>
      complexityCounts({ diagnostics: [], summary: { changed: 0, unchanged: 0 } })
    ).toThrow(/nenhum arquivo/);
  });

  it('bundle: diretório ausente, sem JS ou sem CSS falha; o Worker sem CSS passa; mede subpastas', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gabi-bundle-'));
    try {
      expect(() => bundleSizes(join(dir, 'nao-existe'))).toThrow(/rode `npm run build:web`/);
      mkdirSync(join(dir, 'assets', 'sub'), { recursive: true });
      expect(() => bundleSizes(dir)).toThrow(/build incompleto/);
      writeFileSync(join(dir, 'assets', 'a.js'), 'x'.repeat(10));
      expect(() => bundleSizes(dir)).toThrow(/build incompleto/);
      expect(bundleSizes(dir, { css: false })).toEqual({ jsBytes: 10, cssBytes: 0 });
      writeFileSync(join(dir, 'assets', 'sub', 'b.mjs'), 'x'.repeat(5));
      writeFileSync(join(dir, 'assets', 'c.css'), 'x'.repeat(3));
      expect(bundleSizes(dir)).toEqual({ jsBytes: 15, cssBytes: 3 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('bundle traz a diferença para a linha de base', () => {
    expect(one(1100, 90)).toMatchObject({ jsDelta: 100, cssDelta: -10 });
  });
});
