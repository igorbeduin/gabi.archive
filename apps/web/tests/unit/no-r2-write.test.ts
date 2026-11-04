import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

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
 * desestruturação (`{ R2_BUCKET: media }`) e o que é tipado como bucket (`b: R2Bucket`).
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
  const typed = new RegExp(
    `(?<![\\w$])([\\w$]+)\\s*(?:\\?\\s*)?:\\s*(?:${BUCKET_TYPES.join('|')})\\b`,
    'g'
  );
  for (const m of source.matchAll(typed)) {
    handles.add(m[1]);
  }
  return [...handles];
}

/**
 * Linhas (a partir de 1) com uma escrita no R2: um método de escrita chamado sobre um bucket. A
 * busca é no texto inteiro, então a chamada pode quebrar a linha; a linha acusada é a do bucket.
 * Aceita `env['R2_BUCKET']`, `bucket!.put` e o cast `(env.R2_BUCKET as R2Bucket).put`. Limites
 * conhecidos: comentário conta como código (acusa a mais); e a varredura é por arquivo, então um
 * bucket passado a uma função sem tipo de bucket (aqui ou noutro pacote) não é seguido.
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
    `${target}!?(?:\\s+(?:as|satisfies)\\s[^();\\n]*\\))?\\s*(?:\\)\\s*)?(?:!\\s*)?(?:\\?\\.|\\.)\\s*(?:${WRITE_METHODS.join('|')})\\s*\\(`,
    'g'
  );
  const lineOf = (index: number) => source.slice(0, index).split('\n').length;
  const lines = [...source.matchAll(call), ...source.matchAll(R2_ONLY)].map((m) => lineOf(m.index));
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

  it('não acusa leitura, Analytics Engine nem coleções em memória', () => {
    expect(r2Writes('const bucket = env.R2_BUCKET;\nawait bucket.get(key);')).toEqual([]);
    expect(r2Writes('env.GABI_RUM?.writeDataPoint({ blobs, doubles });')).toEqual([]);
    expect(r2Writes('dataset.writeDataPoint(point);')).toEqual([]);
    expect(r2Writes('boundCleanups.delete(item);\ncache.delete(src);')).toEqual([]);
    expect(r2Writes('url.searchParams.delete("debug");')).toEqual([]);
    expect(r2Writes('headers.put(name, value);')).toEqual([]);
    expect(r2Writes('const x = env.R2_BUCKET as Foo\nheaders.put(a, b);')).toEqual([]);
  });

  it('termina rápido mesmo com muitos espaços depois de um cast', () => {
    // A busca linear leva cerca de 1 ms com essas entradas; uma regex quadrática passa de segundos
    // (a `typed` antiga levava uns 7 s) e as versões antigas da `call` não terminam. O teto fica
    // centenas de vezes acima do linear, para não reprovar com a máquina carregada (#255).
    const spaces = 20_000;
    const started = performance.now();
    r2Writes(`env.R2_BUCKET as${' '.repeat(spaces)}x`);
    r2Writes(`env.R2_BUCKET${' '.repeat(spaces)}x`);
    r2Writes(`env.R2_BUCKET!${'\n'.repeat(spaces)}x`);
    r2Writes(`bucket?${' '.repeat(spaces)}x`);
    expect(performance.now() - started).toBeLessThan(1000);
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
