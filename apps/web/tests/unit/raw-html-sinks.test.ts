import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Invariante 5 da #182 (#235): o conteúdo do banco nunca vira HTML.
 *
 * Os pontos em que uma string vira HTML (`set:html`, `innerHTML`, `outerHTML`,
 * `insertAdjacentHTML`, `document.write`, `createContextualFragment`, `srcdoc`) só
 * aparecem nos arquivos de `ALLOWED`, com a contagem exata de cada um e o motivo pelo
 * qual o valor é constante ou escapado. Um uso novo, num arquivo novo ou num da lista,
 * reprova até alguém acrescentá-lo aqui, com o motivo, onde o review o enxerga.
 */

const SINKS = {
  'set:html': /\bset:html\s*=/g,
  innerHTML: /\binnerHTML\b/g,
  outerHTML: /\bouterHTML\b/g,
  insertAdjacentHTML: /\binsertAdjacentHTML\b/g,
  'document.write': /\bdocument\.write(?:ln)?\b/g,
  createContextualFragment: /\bcreateContextualFragment\b/g,
  srcdoc: /\bsrcdoc\b/gi,
  setHTMLUnsafe: /\bsetHTMLUnsafe\b/g,
  parseHTMLUnsafe: /\bparseHTMLUnsafe\b/g,
  parseFromString: /\bparseFromString\b/g,
} as const;

type Sink = keyof typeof SINKS;
type SinkCounts = Partial<Record<Sink, number>>;
type Allowed = Record<string, { sinks: SinkCounts; reason: string }>;
type Source = { path: string; text: string };

const ADMIN_ESCAPED =
  'Painel atrás do Access (ADR 008). Todo texto do banco ou do usuário interpolado no HTML passa por `escapeHtml` (`apps/admin/src/lib/board-ui.ts`, que escapa também as aspas simples), sempre em atributo com aspas duplas (conferido abaixo, #458); o resto é marcação fixa, índice de laço ou número validado pelo schema zod do catálogo (`width`/`height`). O teste confere o import do `escapeHtml`, não cada interpolação: a contagem exata é o que obriga um review a cada uso novo.';

/** Caminhos relativos à raiz do repositório. */
const ALLOWED: Allowed = {
  'apps/web/src/components/ui/SeoHead/SeoHead.astro': {
    sinks: { 'set:html': 1 },
    reason:
      'JSON-LD: o valor é sempre `jsonLdSafe(<nome>)` (`apps/web/src/lib/json-ld.ts`), `JSON.stringify` com `<`, `>`, `&`, U+2028 e U+2029 escapados como `\\uXXXX` (#183); a forma da chamada é conferida abaixo.',
  },
  'apps/admin/src/lib/archive-board.ts': { sinks: { innerHTML: 6 }, reason: ADMIN_ESCAPED },
  'apps/admin/src/lib/colagens-board.ts': { sinks: { innerHTML: 4 }, reason: ADMIN_ESCAPED },
  'apps/admin/src/lib/directory-board.ts': { sinks: { innerHTML: 4 }, reason: ADMIN_ESCAPED },
  'apps/admin/src/lib/media-cleanup.ts': { sinks: { innerHTML: 1 }, reason: ADMIN_ESCAPED },
  'apps/admin/src/lib/music-board.ts': { sinks: { innerHTML: 4 }, reason: ADMIN_ESCAPED },
  'apps/admin/src/lib/site-board.ts': { sinks: { innerHTML: 3 }, reason: ADMIN_ESCAPED },
  // Parse da linha aberta no `refreshRow` (#593, ADR 016, Atualização de 22/11/2026): o markup é o
  // da linha da tabela, que o quadro monta com o mesmo `*RowMarkup` (escapado) da tabela inteira.
  'apps/admin/src/lib/table-board.ts': { sinks: { innerHTML: 1 }, reason: ADMIN_ESCAPED },
};

/** Helper comum dos quadros em tabela: o sink dele só parseia a linha que o quadro manda (#593). */
const TABLE_BOARD = 'apps/admin/src/lib/table-board.ts';

const ROOT = join(import.meta.dirname, '../../../..');
// `packages/catalog/src` entra porque o barrel dele roda no browser do site e do admin.
const SCANNED_DIRS = [
  'apps/web/src',
  'apps/admin/src',
  'apps/admin/functions',
  'packages/catalog/src',
];
const CODE = /\.(astro|[cm]?[jt]sx?)$/;

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

function countSinks(text: string): SinkCounts {
  const counts: SinkCounts = {};
  for (const [sink, pattern] of Object.entries(SINKS) as [Sink, RegExp][]) {
    const n = text.match(pattern)?.length ?? 0;
    if (n > 0) {
      counts[sink] = n;
    }
  }
  return counts;
}

/** Arquivos cuja contagem difere da lista (inclusive os que saíram da lista ou do disco). */
function sinkViolations(sources: Source[], allowed: Allowed): string[] {
  const found = new Map(sources.map(({ path, text }) => [path, countSinks(text)]));
  const paths = new Set([...found.keys(), ...Object.keys(allowed)]);
  const violations: string[] = [];
  for (const path of [...paths].sort()) {
    const actual = found.get(path) ?? {};
    const expected = allowed[path]?.sinks ?? {};
    if (JSON.stringify(sortKeys(actual)) !== JSON.stringify(sortKeys(expected))) {
      violations.push(
        `${path}: achado ${JSON.stringify(actual)}, lista ${JSON.stringify(expected)}`
      );
    }
  }
  return violations;
}

/**
 * Atributo com valor interpolado fora de aspas duplas (#458): entre aspas simples
 * (`title='${x}'`, também `\'` dentro do template e com a aspa numa linha e o `${` na outra) ou
 * sem aspas (`title=${x}`, `data-id=row-${x}`), com ou sem espaço ou quebra de linha em volta
 * do `=`. O `escapeHtml` cobre os dois tipos de aspas, mas sem aspas nenhum escape segura (um
 * espaço já abre outro atributo); a regra do admin é atributo sempre entre aspas duplas.
 *
 * O nome do atributo vem logo depois de espaço, crase (começo de um template, inclusive
 * aninhado), aspa (`title="x"onclick=${y}`), `}` (`<td${a}title=${x}>`) ou `/`
 * (`<input/title=${x}>`); o lookbehind deixa o índice no nome, e a linha relatada é a do
 * atributo. Ficam de fora a query de URL (`?key=${k}&a=${b}`, depois de `?`/`&`) e o seletor
 * (`[data-x='${v}']`, depois de `[`). Atributo montado por concatenação de strings
 * (`'title=' + x`) fica fora do alcance de qualquer regex: aí vale o review.
 */
const LOOSE_ATTRIBUTE = /(?<=[\s`"'}/])[\w:-]+\s*=\s*(?:\\?'[^']*|[^\s"'<>`=\\]*)\$\{/g;

/** `caminho:linha` de cada atributo interpolado fora de aspas duplas. */
function looseAttributes(sources: Source[]): string[] {
  return sources.flatMap(({ path, text }) =>
    [...text.matchAll(LOOSE_ATTRIBUTE)].map(
      (match) => `${path}:${text.slice(0, match.index).split('\n').length}`
    )
  );
}

/** Corpo (entre as chaves) da primeira função que começa em `signature`; `null` se não houver. */
function functionBody(text: string, signature: RegExp): string | null {
  const match = signature.exec(text);
  const open = match ? text.indexOf('{', match.index + match[0].length) : -1;
  if (open < 0) {
    return null;
  }
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    depth += text[i] === '{' ? 1 : text[i] === '}' ? -1 : 0;
    if (depth === 0) {
      return text.slice(open + 1, i);
    }
  }
  return null;
}

const REFRESH_ROW =
  /export function refreshRow\(\s*list: HTMLElement,\s*id: string,\s*rowMarkup: string \| null\s*\)/;
/** Escrita no `rowMarkup` (`=`, `+=`, `??=`…, mas não `==`/`===`) ou declaração de outro com o nome. */
const ROW_MARKUP_WRITE =
  /\browMarkup\s*(?:[-+*/%&|^?<>]{1,3})?=(?!=)|\b(?:let|var|const)\s+rowMarkup\b/;

/**
 * O sink do `table-board.ts` (#593): o único `innerHTML` do arquivo é `template.innerHTML =
 * rowMarkup;` dentro do corpo do `refreshRow`, e o `rowMarkup` (o parâmetro, markup da linha que o
 * quadro monta com o `*RowMarkup` escapado) nunca é reatribuído no arquivo.
 */
function refreshRowSinkProblems(text: string): string[] {
  const body = functionBody(text, REFRESH_ROW);
  if (body === null) {
    return ['sem a assinatura do refreshRow'];
  }
  const problems: string[] = [];
  const sinks = text.match(/^.*\binnerHTML\b.*$/gm)?.map((line) => line.trim()) ?? [];
  const inBody = body.match(/^.*\binnerHTML\b.*$/gm)?.map((line) => line.trim()) ?? [];
  if (
    sinks.length !== 1 ||
    inBody.length !== 1 ||
    inBody[0] !== 'template.innerHTML = rowMarkup;'
  ) {
    problems.push('innerHTML fora do corpo do refreshRow');
  }
  if (ROW_MARKUP_WRITE.test(text)) {
    problems.push('rowMarkup reatribuído');
  }
  return problems;
}

const sortKeys = (counts: SinkCounts) =>
  Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));

const sources: Source[] = SCANNED_DIRS.flatMap((dir) => filesUnder(join(ROOT, dir)))
  .filter((path) => CODE.test(path))
  .map((path) => ({ path: relative(ROOT, path), text: readFileSync(path, 'utf8') }));

describe('HTML cru só na lista explícita (invariante 5, #235)', () => {
  it('varre o site e o admin', () => {
    expect(sources.some(({ path }) => path.startsWith('apps/web/src/'))).toBe(true);
    expect(sources.some(({ path }) => path.startsWith('apps/admin/src/'))).toBe(true);
  });

  it('cada uso bate com a lista, arquivo por arquivo e na contagem', () => {
    expect(sinkViolations(sources, ALLOWED)).toEqual([]);
  });

  it('todo arquivo da lista diz o motivo', () => {
    for (const [path, { reason }] of Object.entries(ALLOWED)) {
      expect(reason.trim().length, path).toBeGreaterThan(20);
    }
  });

  // Lista e fontes de exemplo: o resultado não depende do que há hoje no repositório.
  const seo = 'apps/web/src/components/ui/SeoHead/SeoHead.astro';
  const sample: Allowed = { [seo]: { sinks: { 'set:html': 1 }, reason: 'exemplo' } };
  const seoSource = { path: seo, text: '<script set:html={jsonLdSafe(jsonLd)} />' };

  it('um set:html novo fora da lista reprova', () => {
    const extra = { path: 'apps/web/src/pages/novo.astro', text: '<div set:html={doc.title} />' };
    expect(sinkViolations([seoSource], sample)).toEqual([]);
    expect(sinkViolations([seoSource, extra], sample)).toEqual([
      `${extra.path}: achado {"set:html":1}, lista {}`,
    ]);
  });

  it('um uso a mais num arquivo da lista reprova, e um arquivo da lista que sumiu também', () => {
    const patched = { ...seoSource, text: `${seoSource.text}\n<p set:html={x} />` };
    expect(sinkViolations([patched], sample)).toEqual([
      `${seo}: achado {"set:html":2}, lista {"set:html":1}`,
    ]);
    expect(sinkViolations([], sample)).toEqual([`${seo}: achado {}, lista {"set:html":1}`]);
  });

  it('cada sink conta, inclusive innerHTML num script de componente', () => {
    expect(
      countSinks(
        `el.innerHTML = a; el.outerHTML = b; el.insertAdjacentHTML('beforeend', c);
         document.write(d); range.createContextualFragment(e); <iframe srcdoc={f} />
         el.setHTMLUnsafe(g); Document.parseHTMLUnsafe(h); new DOMParser().parseFromString(i, 'text/html');`
      )
    ).toEqual({
      innerHTML: 1,
      outerHTML: 1,
      insertAdjacentHTML: 1,
      'document.write': 1,
      createContextualFragment: 1,
      srcdoc: 1,
      setHTMLUnsafe: 1,
      parseHTMLUnsafe: 1,
      parseFromString: 1,
    });
  });

  it('no site, todo set:html é exatamente uma chamada jsonLdSafe(<nome>), sem nada em volta', () => {
    let count = 0;
    for (const { path, text } of sources.filter(({ path }) => path.startsWith('apps/web/'))) {
      for (const match of text.matchAll(SINKS['set:html'])) {
        count += 1;
        expect(text.slice(match.index), path).toMatch(
          /^set:html\s*=\s*\{\s*jsonLdSafe\(\s*\w+\s*\)\s*\}/
        );
      }
    }
    expect(count).toBeGreaterThan(0);
  });

  it('o jsonLdSafe do SeoHead é o de lib/json-ld, não um homônimo local', () => {
    const seoText = sources.find((source) => source.path === seo)?.text ?? '';
    expect(seoText).toMatch(/import\s*\{\s*jsonLdSafe\s*\}\s*from\s*'[^']*lib\/json-ld'/);
    expect(seoText).not.toMatch(/(?:function|const|let|var)\s+jsonLdSafe\b/);
  });

  it('no admin, atributo interpolado só entre aspas duplas, em todo arquivo (#458)', () => {
    // Todo o `apps/admin/src`, não só a lista: os helpers de markup (`data-table.ts`,
    // `admin-dialog.ts`, `board-ui.ts`…) não têm sink, mas montam o HTML que os quadros injetam.
    expect(
      looseAttributes(sources.filter(({ path }) => path.startsWith('apps/admin/src/')))
    ).toEqual([]);
  });

  it('atributo entre aspas simples ou sem aspas reprova; aspas duplas, query e seletor não', () => {
    // `${` montado em partes: o Biome (`noTemplateCurlyInString`) acusa `${...}` em string comum.
    const open = ['$', '{'].join('');
    const path = 'apps/admin/src/lib/novo-board.ts';
    const sample = (text: string) => looseAttributes([{ path, text }]);
    const rejected = [
      `\`<td title='${open}escapeHtml(x)}'>\``,
      `\`<td title='Peça ${open}escapeHtml(x)}'>\``,
      `\`<td data-id=${open}id}>\``,
      `\`<td data-id=row-${open}x}>\``,
      `\`<td title = ${open}x}>\``,
      `\`<td title = '${open}x}'>\``,
      `\`<td ${open}c ? \`title=${open}x}\` : ''}>\``,
      `\`<td title=\\'${open}x}\\'>\``,
      `\`<td title="x"onclick=${open}y}>\``,
      `\`<td title=\n${open}x}>\``,
      `\`<td${open}a}title=${open}x}>\``,
      `\`<input/title=${open}x}>\``,
    ];
    for (const text of rejected) {
      expect(sample(`const a = 1;\n${text}`), text).toEqual([`${path}:2`]);
    }
    // A aspa numa linha e o `${` na outra: a linha relatada é a do atributo.
    expect(sample(`const a = 1;\n\`<td title='\n${open}x}'>\``)).toEqual([`${path}:2`]);
    const accepted = [
      `\`<td title="${open}escapeHtml(x)}" data-id="${open}id}">\``,
      `\`<a href="/api/media?key=${open}k}&a=${open}b}">\``,
      `fetch(\`/api/media?key=${open}encodeURIComponent(k)}&a=${open}b}\`)`,
      `\`<input aria-label="Selecionar ${open}escapeHtml(t)}" />\``,
      `root.querySelector(\`[data-x='${open}CSS.escape(v)}']\`)`,
      `const a =\n  \`${open}x}\``,
      `\`${open}origin}/showcase/${open}slug}\``,
    ];
    for (const text of accepted) {
      expect(sample(text), text).toEqual([]);
    }
  });

  it('no admin, todo arquivo da lista importa o escapeHtml do board-ui', () => {
    // Menos o `table-board.ts`, que não interpola nada: a forma do sink dele é conferida abaixo.
    const admin = Object.keys(ALLOWED).filter(
      (p) => p.startsWith('apps/admin/') && p !== TABLE_BOARD
    );
    for (const path of admin) {
      const text = sources.find((source) => source.path === path)?.text ?? '';
      expect(text, path).toMatch(
        /import\s*\{[^}]*\bescapeHtml\b[^}]*\}\s*from\s*'(?:@lib|\.)\/board-ui'/
      );
    }
  });

  it('no table-board, o único innerHTML fica no refreshRow e parseia o rowMarkup intacto (#593)', () => {
    const text = sources.find((source) => source.path === TABLE_BOARD)?.text ?? '';
    expect(refreshRowSinkProblems(text)).toEqual([]);
  });

  it('o innerHTML fora do refreshRow ou com o rowMarkup reatribuído reprova (#593)', () => {
    const sig =
      'export function refreshRow(list: HTMLElement, id: string, rowMarkup: string | null)';
    const ok = `${sig}: boolean {\n  const t = document.createElement('template');\n  template.innerHTML = rowMarkup;\n  return true;\n}`;
    expect(refreshRowSinkProblems(ok)).toEqual([]);
    const moved = `${sig}: boolean {\n  return true;\n}\nfunction other(rowMarkup: string) {\n  template.innerHTML = rowMarkup;\n}`;
    expect(refreshRowSinkProblems(moved)).toEqual(['innerHTML fora do corpo do refreshRow']);
    for (const write of ['rowMarkup = x;', 'rowMarkup += x;', 'rowMarkup ??= x;']) {
      expect(
        refreshRowSinkProblems(ok.replace('  return true;', `  ${write}\n  return true;`))
      ).toEqual(['rowMarkup reatribuído']);
    }
    expect(refreshRowSinkProblems(`let rowMarkup = x;\n${ok}`)).toEqual(['rowMarkup reatribuído']);
    expect(
      refreshRowSinkProblems(ok.replace(sig, 'export function refreshRow(rowMarkup: string)'))
    ).toEqual(['sem a assinatura do refreshRow']);
  });
});
