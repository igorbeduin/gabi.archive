import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isolatedGitEnv } from '../test-support/repo-files.ts';
import { brokenLinks, liveDocs, repoBrokenLinks } from './doc-links.ts';

// Links relativos dos docs vivos (#280): o repositório não tem link quebrado, e a guarda
// acusa um link quebrado de exemplo (como o antigo caminho do dossiê, fora do repositório).

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

describe('links relativos dos docs vivos', () => {
  it('todo link relativo de AGENTS.md, CONTEXT.md, PROJECT_HUB.md e docs/ existe no repositório', () => {
    assert.deepEqual(repoBrokenLinks(ROOT), []);
  });

  it('confere os docs novos ainda não rastreados e aceita link para arquivo novo (#754)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'doc-links-754-'));
    try {
      const env = isolatedGitEnv();
      execFileSync('git', ['init', '-q'], { cwd: dir, env, stdio: 'ignore' });
      mkdirSync(join(dir, 'docs'));
      writeFileSync(join(dir, 'docs/novo.md'), '[novo](./outro.md) e [sumiu](./sumiu.md)\n');
      writeFileSync(join(dir, 'docs/outro.md'), '# outro\n');
      assert.deepEqual(repoBrokenLinks(dir, env), [
        { file: 'docs/novo.md', line: 1, target: './sumiu.md' },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('confere só os docs vivos: docs/history/ e docs/specs/ ficam de fora', () => {
    const tracked = [
      'AGENTS.md',
      'CONTEXT.md',
      'PROJECT_HUB.md',
      'README.md',
      'docs/agents/issue-tracker.md',
      'docs/history/milestones-archive.md',
      'docs/specs/milestone-2/M2-02.md',
      'docs/deploy/notas.txt',
    ];
    assert.deepEqual(liveDocs(tracked), [
      'AGENTS.md',
      'CONTEXT.md',
      'PROJECT_HUB.md',
      'docs/agents/issue-tracker.md',
    ]);
  });

  it('acusa link para fora do repositório ou para arquivo que não existe', () => {
    const tracked = ['AGENTS.md', 'docs/agents/domain.md', 'docs/agents/issue-tracker.md'];
    const docs = new Map([
      [
        'docs/agents/domain.md',
        [
          'Ver [regras](./issue-tracker.md#fontes-externas) e [o índice](../../AGENTS.md).',
          'A pasta [agents](../agents/) e a raiz [/](/AGENTS.md).',
          'Externo [site](https://example.com), [mail](mailto:a@b.c) e [âncora](#topo).',
          'O [dossiê](../../../Projects/gabi.archive/description.md) fica fora do git.',
          'Some [aqui](./sumiu.md "título").',
          '[ref]: ../nada.md',
          'Em código não conta: `[x](./nao-existe.md)`.',
          '```md',
          '[y](./tambem-nao.md)',
          '```',
          '~~~~',
          '```',
          '[z](./dentro-do-til.md)',
          '~~~~',
          'Nota de rodapé [^1] fora da conferência.',
          '[^1]: uma nota, não um caminho',
          'Depois do bloco [w](./fora-do-bloco.md).',
        ].join('\n'),
      ],
    ]);
    assert.deepEqual(brokenLinks(docs, tracked), [
      {
        file: 'docs/agents/domain.md',
        line: 4,
        target: '../../../Projects/gabi.archive/description.md',
      },
      { file: 'docs/agents/domain.md', line: 5, target: './sumiu.md' },
      { file: 'docs/agents/domain.md', line: 6, target: '../nada.md' },
      { file: 'docs/agents/domain.md', line: 17, target: './fora-do-bloco.md' },
    ]);
  });
});
