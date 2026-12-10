import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  findShowcaseOrphans,
  parseKeyListing,
  printableLine,
  showcaseSlugFromLine,
} from '../scripts/list-showcase-orphans.ts';

/**
 * #590, item 6 — lista (só leitura) os cases em `catalogs/showcase/` que nenhuma listagem usa.
 * Dados falsos: nada aqui fala com o R2.
 */
const SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../scripts/list-showcase-orphans.ts'
);

function listing(category: 'branding' | 'trabalhos', slugs: string[]) {
  return {
    version: 1,
    catalog: 'directory',
    category,
    order: slugs,
    items: Object.fromEntries(
      slugs.map((slug) => [
        slug,
        { id: slug, slug, title: slug, category, hover: { key: `hover/${slug}.jpg` } },
      ])
    ),
  };
}

const BRANDING = listing('branding', ['langart', 'estudio-aurora']);
const TRABALHOS = listing('trabalhos', ['a-leste']);

describe('chaves da listagem do bucket', () => {
  it('aceita a chave inteira, só o nome e a última coluna do `aws s3 ls`', () => {
    expect(showcaseSlugFromLine('catalogs/showcase/langart.json')).toBe('langart');
    expect(showcaseSlugFromLine('langart-velho.json')).toBe('langart-velho');
    expect(showcaseSlugFromLine('2026-11-01 10:00:00   1234 velho.json')).toBe('velho');
  });

  it('não confunde outros documentos do banco com cases', () => {
    expect(showcaseSlugFromLine('catalogs/site.json')).toBeNull();
    expect(showcaseSlugFromLine('catalogs/db.json')).toBeNull();
    expect(showcaseSlugFromLine('catalogs/branding.manifest.json')).toBeNull();
    expect(showcaseSlugFromLine('showcase/langart/hover.jpg')).toBeNull();
    expect(showcaseSlugFromLine('catalogs/showcase/Ruim_Slug.json')).toBeNull();
    // Só `catalogs/showcase/` ou nome solto: outro prefixo não é chave de case.
    expect(showcaseSlugFromLine('showcase/langart.json')).toBeNull();
    expect(showcaseSlugFromLine('outro/catalogs/showcase/langart.json')).toBeNull();
    expect(showcaseSlugFromLine('archive/showcase/langart.json')).toBeNull();
  });

  it('tira caracteres de controle da linha ecoada', () => {
    expect(printableLine('a\u001b[31mb\rc')).toBe('a?[31mb?c');
  });

  it('separa as linhas ignoradas e tira repetidas', () => {
    expect(parseKeyListing('catalogs/showcase/a.json\n\ncatalogs/site.json\na.json\n')).toEqual({
      slugs: ['a'],
      ignored: ['catalogs/site.json'],
    });
  });
});

describe('findShowcaseOrphans', () => {
  it('lista só os cases que nem Branding nem Trabalhos usam', () => {
    expect(
      findShowcaseOrphans(['langart', 'langart-velho', 'a-leste', 'antigo'], [BRANDING, TRABALHOS])
    ).toEqual(['catalogs/showcase/antigo.json', 'catalogs/showcase/langart-velho.json']);
  });

  it('manifesto fora do formato para a listagem (não chuta órfãos)', () => {
    expect(() => findShowcaseOrphans(['langart'], [BRANDING, { order: 'x' }])).toThrow();
  });
});

describe('CLI', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function run(args: string[], input?: string) {
    return spawnSync(process.execPath, ['--experimental-strip-types', SCRIPT, ...args], {
      encoding: 'utf8',
      input,
      // Sem rede: um fetch qualquer do script falharia aqui.
      env: { ...process.env, GABI_R2_COPY_DIR: '/caminho/que/nao/existe' },
    });
  }

  function manifestsDir(withTrabalhos = true) {
    const dir = mkdtempSync(path.join(tmpdir(), 'orfaos-'));
    dirs.push(dir);
    writeFileSync(path.join(dir, 'branding.manifest.json'), JSON.stringify(BRANDING));
    if (withTrabalhos) {
      writeFileSync(path.join(dir, 'trabalhos.manifest.json'), JSON.stringify(TRABALHOS));
    }
    return dir;
  }

  it('lê a listagem da entrada padrão e imprime só os órfãos', () => {
    const result = run(
      [`--manifests=${manifestsDir()}`],
      'catalogs/showcase/langart.json\ncatalogs/showcase/velho.json\ncatalogs/db.json\n'
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('catalogs/showcase/velho.json\n');
    expect(result.stderr).toContain('1 órfão(s) entre 2 case(s) listados. Nada foi apagado.');
    expect(result.stderr).toContain(
      'ignorada (não é catalogs/showcase/<slug>.json): catalogs/db.json'
    );
  });

  it('lê a listagem de --keys e avisa a data da cópia do db:pull', () => {
    const dir = manifestsDir();
    writeFileSync(
      path.join(dir, '.r2-copy.json'),
      JSON.stringify({ source: 'r2', pulledAt: '2026-12-09T10:00:00Z', complete: true })
    );
    const keys = path.join(dir, 'chaves.txt');
    writeFileSync(keys, 'a-leste.json\nsumido.json\n');
    const result = run([`--keys=${keys}`, `--manifests=${dir}`]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('catalogs/showcase/sumido.json\n');
    expect(result.stderr).toContain('cópia do db:pull de 2026-12-09T10:00:00Z');
  });

  it('sem um dos manifestos, para sem listar nada', () => {
    const result = run([`--manifests=${manifestsDir(false)}`], 'catalogs/showcase/a-leste.json\n');
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('trabalhos.manifest.json');
  });
});
