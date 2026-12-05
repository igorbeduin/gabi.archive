import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { growthRatio, LINEAR_RATIO_MAX } from '../../../../scripts/test-support/linear-time.ts';

// Invariante 2 da #182 (#233): o site é só leitura no R2. Nenhum código em `apps/web/src/` grava
// ou apaga objeto num binding do bucket; quem escreve é só o admin, atrás do Access (ADR 010).

const webRoot = resolve(import.meta.dirname, '../..');
const srcDir = join(webRoot, 'src');

/** Arquivos (relativos a `apps/web/`) que podem escrever no R2. Começa vazia: abrir uma exceção é decisão do dono. */
const ALLOWED: string[] = [];

/** Métodos de escrita de um bucket do R2. */
const WRITE_METHODS = ['put', 'delete', 'createMultipartUpload', 'resumeMultipartUpload'];
/** Tipos que marcam uma variável como bucket do R2. */
const BUCKET_TYPES = ['R2Bucket', 'DbBucket'];
/** Trecho de regex que casa qualquer um dos `BUCKET_TYPES`. */
const BUCKET_TYPE = `(?:${BUCKET_TYPES.join('|')})`;
/** Cast com `as`/`satisfies` para um tipo de bucket (`as R2Bucket`, `satisfies DbBucket`, #253). */
const AS_CAST = `\\b(?:as|satisfies)\\s+${BUCKET_TYPE}\\b`;
/**
 * Cast com `<>` para um tipo de bucket (`<R2Bucket>x`, #316). O `<` não vem colado num nome, para
 * não confundir com um argumento genérico (`new Set<R2Bucket>()`, `Promise<R2Bucket>`).
 */
const ANGLE_CAST = `(?<![\\w$])<\\s*${BUCKET_TYPE}\\s*>`;
/** Cast para um tipo de bucket, de qualquer nome e nas duas formas. */
const BUCKET_CAST = `(?:${AS_CAST}|${ANGLE_CAST})`;
/**
 * Chamada de um método de escrita, por ponto (`.put(`, `?.put(`) ou entre colchetes
 * (`['put'](`, `?.['put'](`, #316).
 */
const WRITE_CALL = `(?:(?:\\?\\.|\\.)\\s*(?:${WRITE_METHODS.join('|')})|(?:\\?\\.\\s*)?\\[\\s*['"\`](?:${WRITE_METHODS.join('|')})['"\`]\\s*\\])\\s*\\(`;
/** Só existem na API do R2: qualquer chamada conta, seja qual for o objeto. */
const R2_ONLY = /\b(?:createMultipartUpload|resumeMultipartUpload)\s*\(/g;

/** Nomes dos bindings de R2 do Worker do site, de todos os ambientes do `wrangler.jsonc`. */
const bucketBindings = [
  ...readFileSync(join(webRoot, 'wrangler.jsonc'), 'utf8').matchAll(
    /"r2_buckets"\s*:\s*\[([\s\S]*?)\]/g
  ),
].flatMap((block) => [...block[1].matchAll(/"binding"\s*:\s*"(\w+)"/g)].map((m) => m[1]));

const escapeName = (name: string) => name.replace(/[$]/g, '\\$');

/**
 * Nomes que, no trecho, apontam para um bucket: o próprio binding (`env.R2_BUCKET`), a variável
 * que recebe uma expressão com ele (`const bucket = env.R2_BUCKET`), o apelido de uma
 * desestruturação (`{ R2_BUCKET: media }`), o que é tipado como bucket (`b: R2Bucket`) e a
 * variável que recebe um cast para bucket (`const b = x as R2Bucket`, #253).
 */
function bucketHandles(source: string, bindings: string[] = bucketBindings): string[] {
  const handles = new Set(bindings);
  const binding = bindings.map(escapeName).join('|');
  if (binding) {
    const assigned = new RegExp(
      `\\b(?:const|let|var)\\s+([\\w$]+)\\s*=[^;\\n]*\\b(?:${binding})\\b`,
      'g'
    );
    for (const m of source.matchAll(assigned)) {
      handles.add(m[1]);
    }
    const renamed = new RegExp(`\\b(?:${binding})\\s*:\\s*([\\w$]+)`, 'g');
    for (const m of source.matchAll(renamed)) {
      handles.add(m[1]);
    }
  }
  // Começa no início do nome e tem um só `\\s*` antes do `?`, para a busca ficar linear numa
  // sequência longa de espaços (#255).
  const typed = new RegExp(`(?<![\\w$])([\\w$]+)\\s*(?:\\?\\s*)?:\\s*${BUCKET_TYPE}\\b`, 'g');
  for (const m of source.matchAll(typed)) {
    handles.add(m[1]);
  }
  // Atribuição, com ou sem declaração (`let b;\nb = x as R2Bucket`, #316), de um cast para bucket.
  // O cast pode abrir a linha seguinte, depois de `= (` ou `=` (`const b = (\n  x as R2Bucket\n)`,
  // como o Biome formata uma linha longa). Os trechos de espaço não se sobrepõem, para a busca
  // ficar linear numa sequência longa de espaços. Tudo depois do nome fica num lookahead: o match
  // consome só o nome, para uma linha que termina em `=` (comentário, atributo) não engolir a
  // declaração da linha seguinte.
  const cast = new RegExp(
    `(?<![\\w$.])([\\w$]+)(?=\\s*=(?![=>])(?:[^\\S\\n]*(?:\\([^\\S\\n]*)?\\n)?[^;\\n]*${BUCKET_CAST})`,
    'g'
  );
  for (const m of source.matchAll(cast)) {
    handles.add(m[1]);
  }
  return [...handles];
}

/**
 * Linhas (a partir de 1) com uma escrita no R2: um método de escrita chamado sobre um bucket. A
 * busca é no texto inteiro, então a chamada pode quebrar a linha; a linha acusada é a do bucket.
 * Aceita `env['R2_BUCKET']`, `bucket!.put`, o cast `(env.R2_BUCKET as R2Bucket).put`, o cast de
 * um nome qualquer para bucket (`(x as R2Bucket).put`, #253; `(x as R2Bucket | undefined)?.put` e
 * `(<R2Bucket>x).put`, #316; `(<R2Bucket>(x)).put`, `(<R2Bucket>f(x)).put` e
 * `((x as R2Bucket)).put`, #440; a linha acusada é a do cast) e o método entre colchetes
 * (`bucket['put'](`, #316).
 * Limites conhecidos:
 * - comentário conta como código (acusa a mais);
 * - a variável que recebe uma expressão em que aparece um cast para bucket conta como bucket,
 *   mesmo quando o cast não é o valor dela (`const b = foo(x as R2Bucket);\nb.delete(k)`, ou
 *   `const m = x as R2Bucket[];\nm.delete(k)`): acusa a mais, de propósito (#316);
 * - formas vizinhas das cobertas não são seguidas (#316): atribuição composta (`b ??= x as
 *   R2Bucket`), propriedade (`this.b = x as R2Bucket;\nthis.b.put`), declaração múltipla
 *   (`const a = 1, b = x as R2Bucket`), tipo anotado antes do cast (`const b: Foo = x as R2Bucket`),
 *   união antes do tipo, com genérico ou entre parênteses (`as undefined | R2Bucket`,
 *   `as (R2Bucket | undefined)`), linha em branco entre o `=` e o cast e método entre colchetes
 *   vindo de uma variável (`bucket[PUT](`);
 * - no cast com `<>` seguido da escrita, parênteses dentro de parênteses depois do tipo
 *   (`(<R2Bucket>((x))).put`, `(<R2Bucket>f(g(x))).put`) e a quebra de linha entre o cast e o `)`
 *   que o fecha (`(\n  <R2Bucket>(x)\n).put`) não são seguidos (#440). Sem parênteses em volta
 *   (`<R2Bucket>x.put(k)`), o cast é do resultado da chamada, não de `x`, e não conta;
 * - a varredura é por arquivo, então um bucket passado a uma função sem tipo de bucket (aqui ou
 *   noutro pacote) não é seguido;
 * - no cast de um bucket para outro tipo (`(env.R2_BUCKET as Foo).put`), a quebra depois do `as`
 *   com linha em branco, espaço no fim da linha ou CRLF (`as\n\nFoo`) não é seguida. O Biome não
 *   formata código assim.
 */
function r2Writes(source: string, bindings: string[] = bucketBindings): number[] {
  const handles = bucketHandles(source, bindings).map(escapeName).join('|');
  const bracket = bindings.map(escapeName).join('|');
  const target = bracket
    ? `(?:(?<![\\w$])(?:${handles})|\\[\\s*['"\`](?:${bracket})['"\`]\\s*\\])`
    : `(?<![\\w$])(?:${handles})`;
  // Alvo, `!` opcional, cast (`as`/`satisfies`) que fecha o parêntese na mesma linha, `)` opcional,
  // `?.` ou `.` e o método. Cada trecho de espaços tem um só quantificador, para a busca ficar
  // linear numa sequência longa de espaços (o teste de tempo abaixo cobre os dois pontos).
  const call = new RegExp(
    `${target}!?(?:\\s+(?:as|satisfies)\\s[^();\\n]*\\))?\\s*(?:\\)\\s*)?(?:!\\s*)?${WRITE_CALL}`,
    'g'
  );
  // Trecho da linha depois de um cast com `<>`, sem parênteses e sem outro cast com `<>`. Num
  // trecho com vários casts, só o último segue até a escrita, e a linha acusada é a mesma (salvo
  // quebra de linha dentro do primeiro `<>`: a escrita continua acusada, na linha seguinte); sem o
  // lookahead, cada cast varria o resto da linha e a busca ficava quadrática numa linha com muitos
  // casts (#440).
  const angleSegment = `(?:(?!${ANGLE_CAST})[^();\\n])*`;
  // Cast de um nome qualquer para bucket, fechado e seguido da escrita: `(x as R2Bucket).put(`,
  // `(x as R2Bucket | undefined)?.put(` (união depois do tipo, #316), `(<R2Bucket>x).put(` e, depois
  // do `<>`, grupos de parênteses sem outro dentro (`(<R2Bucket>(x)).put(`, `(<R2Bucket>f(x)).put(`,
  // #440). Parênteses a mais em volta do cast também contam (`((x as R2Bucket)).put(`, #440). Os
  // trechos fora e dentro dos grupos não aceitam `(` nem `)`, então não se sobrepõem, e cada `)` a
  // mais vem depois dos seus espaços: a busca fica linear.
  const castCall = new RegExp(
    `(?:${AS_CAST}(?:\\s*\\|\\s*[\\w$]+(?:\\[\\])?)*\\s*|${ANGLE_CAST}${angleSegment}(?:\\([^();\\n]*\\)${angleSegment})*)\\)(?:\\s*\\))*\\s*(?:!\\s*)?${WRITE_CALL}`,
    'g'
  );
  const lineOf = (index: number) => source.slice(0, index).split('\n').length;
  const lines = [call, castCall, R2_ONLY]
    .flatMap((regex) => [...source.matchAll(regex)])
    .map((m) => lineOf(m.index));
  return [...new Set(lines)].sort((a, b) => a - b);
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const files = walk(srcDir).filter((path) => /\.(?:[cm]?[jt]sx?|astro)$/.test(path));

describe('nenhuma escrita no R2 no código do site (#233)', () => {
  it('lê os bindings de R2 do wrangler.jsonc', () => {
    expect(bucketBindings).toContain('R2_BUCKET');
  });

  it('acusa a escrita num bucket, por qualquer caminho', () => {
    expect(r2Writes('await env.R2_BUCKET.put(key, body);')).toEqual([1]);
    expect(r2Writes('env.R2_BUCKET?.delete(key)')).toEqual([1]);
    expect(r2Writes('const bucket = env.R2_BUCKET;\nawait bucket.delete(key);')).toEqual([2]);
    expect(r2Writes('const { R2_BUCKET: media } = env;\nmedia.put(k, v);')).toEqual([2]);
    expect(r2Writes('function save(b: R2Bucket) {\n  return b.put(k, v);\n}')).toEqual([2]);
    expect(r2Writes('const store: DbBucket = x;\nstore . delete (k);')).toEqual([2]);
    expect(r2Writes('function save(b?: R2Bucket) {\n  return b.put(k, v);\n}')).toEqual([2]);
    expect(r2Writes('await anything.createMultipartUpload(key);')).toEqual([1]);
    expect(r2Writes('obj.resumeMultipartUpload(key, id);')).toEqual([1]);
    expect(r2Writes('await env.R2_BUCKET!.put(k, v);')).toEqual([1]);
    expect(r2Writes('await (env.R2_BUCKET as R2Bucket).put(k, v);')).toEqual([1]);
    expect(r2Writes('(env.R2_BUCKET as unknown as R2Bucket).delete(k);')).toEqual([1]);
    expect(r2Writes("env['R2_BUCKET'].put(k, v);")).toEqual([1]);
    expect(r2Writes('(env.R2_BUCKET satisfies R2Bucket).put(k, v);')).toEqual([1]);
    expect(r2Writes('await env.R2_BUCKET\n  ?.delete(k);')).toEqual([1]);
  });

  it('acusa a escrita por cast de um nome qualquer para bucket (#253)', () => {
    expect(r2Writes('await (x as R2Bucket).put(k, v);')).toEqual([1]);
    expect(r2Writes('(x as unknown as DbBucket)?.delete(k);')).toEqual([1]);
    expect(r2Writes('(x satisfies R2Bucket).put(k, v);')).toEqual([1]);
    expect(r2Writes('(ctx.store as R2Bucket)!\n  .delete(k);')).toEqual([1]);
    expect(r2Writes('const b = x as R2Bucket;\nawait b.put(k, v);')).toEqual([2]);
    expect(r2Writes('let store = x satisfies DbBucket;\nstore.delete(k);')).toEqual([2]);
    expect(r2Writes('const b = (x as unknown) as R2Bucket;\nb?.put(k, v);')).toEqual([2]);
  });

  it('acusa as formas de cast e de chamada que escapavam (#316)', () => {
    expect(r2Writes('(x as R2Bucket | undefined)?.put(k, v);')).toEqual([1]);
    expect(r2Writes('(x as DbBucket | null)!.delete(k);')).toEqual([1]);
    expect(r2Writes('const b = (\n  x as R2Bucket\n);\nb.put(k, v);')).toEqual([4]);
    expect(r2Writes('const b =\n  x as R2Bucket;\nb.put(k, v);')).toEqual([3]);
    expect(r2Writes('let b;\nb = x as R2Bucket;\nb.put(k, v);')).toEqual([3]);
    expect(r2Writes('(<R2Bucket>x).put(k, v);')).toEqual([1]);
    expect(r2Writes('const b = <DbBucket>x;\nb.delete(k);')).toEqual([2]);
    expect(r2Writes('(x as R2Bucket)["put"](k, v);')).toEqual([1]);
    expect(r2Writes("env.R2_BUCKET?.['delete'](k);")).toEqual([1]);
    expect(r2Writes('// a =\nconst b = x as R2Bucket;\nb.put(k, v);')).toEqual([3]);
    expect(r2Writes('<div data-x=(\nconst b = x as R2Bucket;\nb.put(k, v);')).toEqual([3]);
    expect(r2Writes('const b = env.R2_BUCKET;\nb[`put`](k, v);')).toEqual([2]);
  });

  it('acusa o cast com `<>` de uma expressão com parênteses (#440)', () => {
    expect(r2Writes('(<R2Bucket>(x)).put(k, v);')).toEqual([1]);
    expect(r2Writes('(<DbBucket> (x as unknown))?.delete(k);')).toEqual([1]);
    expect(r2Writes('(<R2Bucket>getBucket(env)).put(k, v);')).toEqual([1]);
    expect(r2Writes('(<R2Bucket>ctx.get(a).b(c))!\n  .delete(k);')).toEqual([1]);
    expect(r2Writes("(<R2Bucket>(x))['put'](k, v);")).toEqual([1]);
    expect(r2Writes('const b = <R2Bucket>(x);\nb.put(k, v);')).toEqual([2]);
    expect(r2Writes('(<R2Bucket>(a) <R2Bucket>(b)).put(k, v);')).toEqual([1]);
  });

  it('acusa o cast com parênteses a mais em volta (#440)', () => {
    expect(r2Writes('((x as R2Bucket)).put(k, v);')).toEqual([1]);
    expect(r2Writes('(((x as DbBucket)))!\n  .delete(k);')).toEqual([1]);
    expect(r2Writes('((<R2Bucket>x)).put(k, v);')).toEqual([1]);
    expect(r2Writes('( (<R2Bucket>(x)) )?.put(k, v);')).toEqual([1]);
  });

  it('acusa a mais, de propósito, o cast que não é o valor da variável (#316)', () => {
    expect(r2Writes('const b = foo(x as R2Bucket);\nb.delete(k);')).toEqual([2]);
    expect(r2Writes('const m = x as R2Bucket[];\nm.delete(k);')).toEqual([2]);
  });

  it('não acusa leitura, Analytics Engine nem coleções em memória', () => {
    expect(r2Writes('const bucket = env.R2_BUCKET;\nawait bucket.get(key);')).toEqual([]);
    expect(r2Writes('env.GABI_RUM?.writeDataPoint({ blobs, doubles });')).toEqual([]);
    expect(r2Writes('dataset.writeDataPoint(point);')).toEqual([]);
    expect(r2Writes('boundCleanups.delete(item);\ncache.delete(src);')).toEqual([]);
    expect(r2Writes('url.searchParams.delete("debug");')).toEqual([]);
    expect(r2Writes('headers.put(name, value);')).toEqual([]);
    expect(r2Writes('const x = env.R2_BUCKET as Foo\nheaders.put(a, b);')).toEqual([]);
    expect(r2Writes('(x as Headers).delete(name);')).toEqual([]);
    expect(r2Writes('const b = x as R2Bucket;\nawait b.get(k);')).toEqual([]);
    expect(r2Writes('const m = x as Map<string, R2Bucket>;\nm.delete(k);')).toEqual([]);
    expect(r2Writes('if (b == x as R2Bucket) {\n  b.delete(k);\n}')).toEqual([]);
    expect(r2Writes('this.b = x as R2Bucket;\nb.put(k, v);')).toEqual([]);
    expect(r2Writes('const s = new Set<R2Bucket>();\ns.delete(b);')).toEqual([]);
    expect(r2Writes('new Set<R2Bucket>(list).delete(b);')).toEqual([]);
    expect(r2Writes('const f = (): Promise<R2Bucket> => g();\nf.delete(k);')).toEqual([]);
    expect(r2Writes('const b = (\n  x as Headers\n);\nb.delete(k);')).toEqual([]);
  });

  it('termina rápido mesmo com muitos espaços depois de um cast', () => {
    // A busca linear leva poucos ms com 10 mil espaços; uma regex quadrática passa de segundos com
    // 20 mil (a `typed` antiga levava uns 7 s; a `castCall` sem o lookahead do `angleSegment`, uns
    // 48 s com as linhas de muitos casts, #440) e as versões antigas da `call` não terminam. A
    // prova compara tamanhos, e não um teto em ms, que reprova com a máquina carregada (#255,
    // #746): dez vezes mais espaços não custam mais que dez entradas menores.
    const sources = (spaces: number) => [
      `env.R2_BUCKET as${' '.repeat(spaces)}x`,
      `env.R2_BUCKET${' '.repeat(spaces)}x`,
      `env.R2_BUCKET!${'\n'.repeat(spaces)}x`,
      `bucket?${' '.repeat(spaces)}x`,
      `(x as${' '.repeat(spaces)}x`,
      `(x as R2Bucket${' '.repeat(spaces)}x`,
      `const b = x as${' '.repeat(spaces)}x`,
      `b =${' '.repeat(spaces)}(${' '.repeat(spaces)}x`,
      `b = (${' '.repeat(spaces)}\n${' '.repeat(spaces)}x`,
      `(x as R2Bucket |${' '.repeat(spaces)}x`,
      `(x as R2Bucket${' | y'.repeat(spaces)}x`,
      `(<R2Bucket>${' '.repeat(spaces)}x`,
      `(<R2Bucket>(${' '.repeat(spaces)}x`,
      `(<R2Bucket>${'( )'.repeat(spaces)}x`,
      `(${'<R2Bucket>'.repeat(spaces)}x`,
      `(${'<R2Bucket>()'.repeat(spaces)}x`,
      `(${' <R2Bucket>(a)'.repeat(spaces)}x`,
      `(<R2Bucket>(${'<R2Bucket>'.repeat(spaces)}x`,
      `(${'<R2Bucket>(<R2Bucket>)'.repeat(spaces)}x`,
      `(<R2Bucket>x${') '.repeat(spaces)}x`,
      `(x as R2Bucket${' )'.repeat(spaces)}x`,
      `env.R2_BUCKET?.${' '.repeat(spaces)}[${' '.repeat(spaces)}x`,
    ];
    const ratio = growthRatio((spaces) => {
      const inputs = sources(spaces);
      return () => {
        for (const source of inputs) {
          r2Writes(source);
        }
      };
    }, 1000);
    expect(ratio).toBeLessThan(LINEAR_RATIO_MAX);
  });

  it('nenhum arquivo de apps/web/src/ escreve no R2', () => {
    const found = files.flatMap((path) => {
      const name = relative(webRoot, path);
      if (ALLOWED.includes(name)) {
        return [];
      }
      return r2Writes(readFileSync(path, 'utf8')).map((line) => `${name}:${line}`);
    });
    expect(found).toEqual([]);
    // Guarda do próprio teste: a varredura passa pelo middleware e acha o bucket dele.
    const middleware = files.find((path) => relative(webRoot, path) === 'src/middleware.ts');
    expect(middleware).toBeDefined();
    expect(bucketHandles(readFileSync(middleware as string, 'utf8'))).toContain('bucket');
    // Hoje são uns 300 arquivos: bem menos que isso indica que a varredura perdeu o `src/`.
    expect(files.length).toBeGreaterThan(50);
  });

  it('as exceções apontam para arquivos que existem', () => {
    for (const name of ALLOWED) {
      expect(files.map((path) => relative(webRoot, path))).toContain(name);
    }
  });
});
