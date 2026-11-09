import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { citesPath, staleReferences } from './stale-refs.ts';

// Referências ao que o diff tirou (#284): num repositório de mentira, o caminho apagado ou
// renomeado que um `.md` ainda cita aparece na lista, e some dela depois da correção.

const roots: string[] = [];
after(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function write(root: string, path: string, text: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

/** Repositório com um commit de base; devolve a raiz e o sha da base. */
function repo(files: Record<string, string>): { root: string; base: string } {
  const root = mkdtempSync(join(tmpdir(), 'stale-refs-'));
  roots.push(root);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'teste@example.com');
  git(root, 'config', 'user.name', 'teste');
  git(root, 'config', 'commit.gpgsign', 'false');
  for (const [path, text] of Object.entries(files)) {
    write(root, path, text);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  return { root, base: git(root, 'rev-parse', 'HEAD') };
}

const commitAll = (root: string) => {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'mudança');
};

describe('agent:stale-refs (#284)', () => {
  it('acusa o .md que cita um caminho apagado e passa depois da correção', () => {
    const { root, base } = repo({
      'scripts/old.mjs': 'export const x = 1;\n',
      'docs/guia.md': '# Guia\n\nRode `scripts/old.mjs` antes.\n',
      'docs/history/antigo.md': 'Antes havia `scripts/old.mjs`.\n',
      'docs/specs/m1/spec.md': 'Usa scripts/old.mjs.\n',
    });
    git(root, 'rm', '-q', 'scripts/old.mjs');
    commitAll(root);

    const before = staleReferences(base, root);
    assert.deepEqual(before.removed, ['scripts/old.mjs']);
    assert.deepEqual(
      before.references.map(({ ref, file, line }) => ({ ref, file, line })),
      [{ ref: 'scripts/old.mjs', file: 'docs/guia.md', line: 3 }]
    );

    write(root, 'docs/guia.md', '# Guia\n\nNada a rodar antes.\n');
    commitAll(root);
    assert.deepEqual(staleReferences(base, root).references, []);
  });

  it('renome: acusa o nome antigo, não o novo', () => {
    const { root, base } = repo({
      'scripts/agent/velho.ts': 'export const nome = "um texto qualquer e longo";\n',
      'AGENTS.md': 'Veja `scripts/agent/velho.ts`.\n',
    });
    git(root, 'mv', 'scripts/agent/velho.ts', 'scripts/agent/novo.ts');
    commitAll(root);

    const { removed, references } = staleReferences(base, root);
    assert.deepEqual(removed, ['scripts/agent/velho.ts']);
    assert.deepEqual(
      references.map((r) => r.file),
      ['AGENTS.md']
    );
  });

  it('pasta que sumiu inteira também é procurada, e cada linha sai uma vez', () => {
    const { root, base } = repo({
      'apps/web/src/velho/A.astro': '---\n---\n',
      'README.md':
        'Os componentes ficam em `apps/web/src/velho/`.\nVer apps/web/src/velho/A.astro.\n',
    });
    git(root, 'rm', '-q', '-r', 'apps/web/src/velho');
    commitAll(root);

    const { references } = staleReferences(base, root);
    assert.deepEqual(
      references.map(({ ref, line }) => ({ ref, line })),
      [
        { ref: 'apps/web/src/velho/', line: 1 },
        { ref: 'apps/web/src/velho/A.astro', line: 2 },
      ]
    );
  });

  it('olha também o que ainda não foi commitado (lote local, --base HEAD)', () => {
    const { root, base } = repo({
      'docs/a.md': 'texto\n',
      'docs/b.md': 'Link: [a](docs/a.md)\n',
    });
    unlinkSync(join(root, 'docs/a.md'));
    write(root, 'docs/c.md', 'Novo doc citando docs/a.md\n');

    const { removed, references } = staleReferences(base, root);
    assert.deepEqual(removed, ['docs/a.md']);
    assert.deepEqual(
      references.map((r) => r.file),
      ['docs/b.md', 'docs/c.md']
    );
  });

  it('sem nada apagado nem renomeado, a lista é vazia', () => {
    const { root, base } = repo({ 'docs/a.md': 'cita docs/a.md\n' });
    write(root, 'docs/a.md', 'mudou\n');
    assert.deepEqual(staleReferences(base, root), { removed: [], references: [] });
  });
});

describe('citesPath', () => {
  it('casa o caminho inteiro, não um pedaço de outro nome', () => {
    assert.ok(citesPath('veja `docs/a.md`', 'docs/a.md'));
    assert.ok(citesPath('[a](./docs/a.md)', 'docs/a.md'));
    assert.ok(citesPath('em docs/a.md.', 'docs/a.md'));
    assert.ok(!citesPath('veja docs/a.mdx', 'docs/a.md'));
    assert.ok(!citesPath('veja my-docs/a.md', 'docs/a.md'));
    assert.ok(!citesPath('veja apps/web/README.md', 'README.md'));
    assert.ok(citesPath('[r](../README.md)', 'README.md'));
    assert.ok(citesPath('em `apps/x/`Foo', 'apps/x/'));
  });
});
