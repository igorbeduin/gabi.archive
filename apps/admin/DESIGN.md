# Design do admin — "Mesa de luz"

Base visual do painel de mídia (`apps/admin`), escolhida pelo dono em 12/11/2026: a direção 01 "Mesa de luz", misturada com a 02 "Planilha" (#378). O quadro novo do Acervo é a #379 e os Guias, a #380.

## Modo

**Contido.** É um painel de trabalho, não uma vitrine: fundo claro e neutro, uma folha branca para o que se edita, nenhuma animação além do toast. A marca aparece em poucos pontos, e cada um tem um papel. O site público (`apps/web`) tem a própria linguagem; o admin só lê os tokens dele.

## Tokens

Ficam em `src/styles/_admin-tokens.scss`. Onde o site já tem a cor, o token do admin aponta para `packages/styles/_variables.scss`, que o admin **nunca** altera.

| Token | Valor | Papel |
| :--- | :--- | :--- |
| `$admin-bg` | `#f2f2f2` (`$color-bg-light`) | Fundo da página e do menu |
| `$admin-sheet` | `#ffffff` | Folha: ficha, cards, campos, seções, toast |
| `$admin-selection` | `#fdeef4` | Fundo do card marcado para ação em lote e da barra de seleção do Acervo |
| `$admin-row-selected` | `#fbe7ef` | Linha aberta no modal ou marcada na Tabela do Acervo (#379) |
| `$admin-backdrop` | `#1a1a1a` a 45% | Fundo atrás do modal da peça (#379) |
| `$admin-text` | `#1a1a1a` (`$color-text-dark`) | Texto |
| `$admin-text-muted` | `#5f5f5a` | Texto secundário, rótulos dos grupos do menu |
| `$admin-text-pink` | `#a3134d` | Texto rosa: avisos, links, "Apagar", "Ver site" |
| `$admin-text-ok` | `#1f7a3a` | Estado bom ("R2 conectado") |
| `$admin-border-field` | `#8a8a85` | Borda de campo e botão (>= 3:1 contra o branco) |
| `$admin-divider` / `$admin-divider-soft` | `#c9c9c3` / `#e2e2de` | Divisórias |
| `$admin-accent` | `#e8528a` (`$color-accent`) | Rosa da marca (ver regra abaixo) |
| `$admin-on-accent` | `#1a1a1a` | Texto sobre o rosa da marca (Salvar, 4,98:1, #372) |
| `$admin-focus` | `#1a1a1a` | Contorno de 2px do `:focus-visible` |
| `$admin-target` | `44px` | Altura mínima de botões, campos e itens do menu |

Fonte: Aptos (`$font-body`), regular 400 e bold 700. Títulos também em Aptos bold. O site usa a Archivo Narrow (#351); o admin fica na Aptos, com os tokens de família em `src/styles/_typography.scss` e os arquivos em `fonts/`.

## Escala de espaço

Múltiplos de 4px: `$admin-space-1` a `$admin-space-6` = 4, 8, 12, 16, 24 e 32px. Raio padrão `$admin-radius` (6px).

## Regras

- **Rosa da marca só em seleção, item ativo e Salvar.** `$admin-accent` é o quadradinho de 8 × 8 px do item ativo do menu, a borda do card selecionado e o fundo do botão Salvar. Nunca é cor de texto.
- **Texto rosa é sempre `#a3134d`** (`$admin-text-pink`, >= 7:1 sobre o branco).
- Nenhum par texto/fundo abaixo de 4,5:1. O teste `tests/unit/admin-contrast.test.ts` mede cada `color` das folhas do admin contra o fundo em que ela pode cair e reprova cor literal (hex, `rgb`) fora do arquivo de tokens.
- Item ativo do menu: bold, o quadradinho rosa e `aria-current="page"`, sem fundo colorido.
- Link que abre em nova aba leva o ícone SVG inline de seta diagonal (nunca o caractere ↗, que alguns sistemas desenham como emoji) e diz isso ao leitor de tela.
- Sem biblioteca de componentes, framework CSS, outra fonte ou pacote de ícones.

## Menu

Três grupos, com rótulo de 12px em `$admin-text-muted`:

- **Conteúdo:** Acervo, Colagens, Branding, Trabalhos, Música
- **Página:** Sobre e contato
- **Manutenção:** Limpeza, Métricas (escondido até a URL chegar, #162)

"Ver site" fica no pé do menu.

## Acervo (#379)

Uma vista só, a **Tabela** (a Grade saiu, decisão do dono de 12/11/2026): caixa de seleção, Nº, Peça (miniatura 36 × 48, título e id), Data e Cliente, dentro de uma caixa com rolagem horizontal própria. Acima dela, os filtros do que falta (Todas, Sem data, Sem cliente, Sem inglês), com a contagem do catálogo carregado, e a barra de seleção em lote, que só aparece com alguma linha marcada. No pé, a barra fixa com o R2 e as alterações não salvas.

Clicar numa linha abre a peça num **modal** (`<dialog>` com `showModal()`): no alto, Posição, ↑ ↓ e Apagar; depois a prévia e os campos; embaixo, Anterior, Próxima e Concluir. Fecha com Esc, com o X ou clicando fora, e o foco volta para a linha. O toast do Acervo é um popover, para ficar acima do modal. Lógica pura em `src/lib/archive-table.ts`.

**Modal e tabela são componentes do admin**, para as outras telas usarem o mesmo padrão (comentário do dono de 13/11 na #379):

- `@ui/AdminDialog/AdminDialog.astro` (o `<dialog>`, com `aria-modal` e `aria-labelledby`; conteúdo pelo slot) + `@lib/admin-dialog` (`bindAdminDialog` abre e fecha, no X, no Concluir, no Esc e no clique no fundo, e avisa o quadro para devolver o foco; `dialogHeadMarkup` e `dialogNavMarkup` montam o cabeçalho e o rodapé).
- `@ui/DataTable/DataTable.astro` (a caixa com rolagem horizontal, focável) + `@lib/data-table` (`dataTableMarkup`: `<caption>`, `<th scope="col">` e a linha de vazio). As classes `data-table__row`, `__check`, `__num`, `__missing` e `__none` valem para qualquer tabela; o que é só do Acervo (miniatura, título e id) fica em `archive-table__*`.
