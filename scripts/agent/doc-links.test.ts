import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { brokenLinks, liveDocs, repoBrokenLinks } from './doc-links.ts';

// Links relativos dos docs vivos (#280): o repositório não tem link quebrado, e a guarda
// acusa um link quebrado de exemplo (como o antigo caminho do dossiê, fora do repositório).

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

describe('links relativos dos docs vivos', () => {
  it('todo link relativo de AGENTS.md, CONTEXT.md, PROJECT_HUB.md e docs/ existe no repositório', () => {
    assert.deepEqual(repoBrokenLinks(ROOT), []);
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
