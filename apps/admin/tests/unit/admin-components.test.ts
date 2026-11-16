import { describe, expect, it } from 'vitest';
import { dialogHeadMarkup, dialogNavMarkup, dialogOrderMarkup } from '../../src/lib/admin-dialog';
import { dataTableMarkup } from '../../src/lib/data-table';

describe('dataTableMarkup (#379)', () => {
  const columns = [
    { label: 'Seleção', className: 'data-table__check', hiddenLabel: true },
    { label: 'Nº', className: 'data-table__num' },
    { label: 'Peça' },
  ];

  it('monta legenda e cabeçalho com scope, classe e rótulo só para leitor de tela', () => {
    const html = dataTableMarkup({ caption: 'Peças', columns, rows: '<tr></tr>', emptyLabel: '' });
    expect(html).toContain('<caption class="visually-hidden">Peças</caption>');
    expect(html).toContain(
      '<th scope="col" class="data-table__check"><span class="visually-hidden">Seleção</span></th>'
    );
    expect(html).toContain('<th scope="col" class="data-table__num">Nº</th>');
    expect(html).toContain('<th scope="col">Peça</th>');
    expect(html).toContain('<tbody><tr></tr></tbody>');
  });

  it('sem linhas, uma célula de "vazio" ocupa todas as colunas', () => {
    const html = dataTableMarkup({ caption: 'x', columns, rows: '', emptyLabel: 'Nada aqui.' });
    expect(html).toContain('<td colspan="3" class="data-table__empty">Nada aqui.</td>');
  });

  it('escapa legenda, rótulos e o texto de vazio', () => {
    const html = dataTableMarkup({
      caption: '<b>c</b>',
      columns: [{ label: '"><img>' }],
      rows: '',
      emptyLabel: '<i>v</i>',
    });
    expect(html).not.toMatch(/<b>|<img>|<i>/);
    expect(html).toContain('&lt;b&gt;c&lt;/b&gt;');
    expect(html).toContain('&quot;&gt;&lt;img&gt;');
  });
});

describe('cabeçalho e rodapé do AdminDialog (#379)', () => {
  it('o título leva o id do labelledby e o X fecha o modal', () => {
    const html = dialogHeadMarkup('t-1', 'Título');
    expect(html).toContain('<h2 id="t-1" data-dialog-title>Título</h2>');
    expect(html).toMatch(/<button[^>]*data-dialog-close aria-label="Fechar">×<\/button>/);
  });

  it('escapa o título (vem do banco)', () => {
    expect(dialogHeadMarkup('t', '<script>x</script>')).toContain('&lt;script&gt;x&lt;/script&gt;');
  });

  it('o rodapé traz os botões do quadro e o "Concluir", que fecha', () => {
    const html = dialogNavMarkup('<button>Próxima</button>');
    expect(html).toContain('<button>Próxima</button>');
    expect(html).toMatch(/<button[^>]*data-dialog-close>Concluir<\/button>/);
  });

  it('a linha de ordem traz a posição, ↑ ↓ e o Apagar do quadro (#411)', () => {
    const html = dialogOrderMarkup('Posição 2 de 3', 'Apagar peça');
    expect(html).toContain('<span data-position>Posição 2 de 3</span>');
    expect(html).toContain('data-action="move-up" aria-label="Mover para cima"');
    expect(html).toContain('data-action="move-down" aria-label="Mover para baixo"');
    expect(html).toMatch(/data-action="delete">Apagar peça<\/button>/);
  });
});
