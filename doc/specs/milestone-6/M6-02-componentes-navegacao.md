# Tech Spec M6-02: Revisão dos Componentes de Navegação

## Objetivo

Revisar `NavMenu.astro`, `NavDrawer.astro` e `ReturnButton.astro` contra o
mockup. Método da auditoria em [M6-01](./M6-01-layout-e-seo.md).

## Referências

- Mockup: `Menu Flutuante/04-demonstracao-menu-ativo-about-me.jpg`,
  `Menu Flutuante/09-demonstracao-menu-ativo-branding.jpg`,
  `Contato/14-contato-dark-mode.jpg`,
  `Trabalho de Destaque/11-destaque-case-leticila-piercer-scroll-infinito.jpg`
- Capturas: `_atual/01b-home-menu-ativo.png`, `_atual/04-demonstracao-menu-ativo-about-me.png`,
  `_atual/09-demonstracao-menu-ativo-branding.png`, `_atual/14-contato-dark-mode-menu-ativo.png`
- [M4-01: Componentes globais](../milestone-4/M4-01-global-components.md)
- [M5-03: Acessibilidade](../milestone-5/M5-03-accessibility.md)

---

## O que já está certo

**O menu é uma barra horizontal, e o código acerta isso.** O `NavDrawer` usa
`flex-direction: row` e abre os cinco rótulos numa fileira à direita da flor,
exatamente como as pranchas mostram.

Quem está errado é a documentação: o `description.md` descrevia o componente
como *"trigger para abrir o modal/drawer contendo os links das rotas"*, o que
sugere um painel sobreposto que nunca existiu no desenho. O dossiê foi corrigido
nesta auditoria. O nome `NavDrawer` ficou como está — renomear tem custo e
nenhum ganho funcional —, mas ele designa uma barra, não uma gaveta.

---

## Divergências

### Os rótulos se sobrepõem

É a falha mais visível da captura. "Trabalhos Selecionados" é renderizado como
duas linhas com deslocamento negativo (`translateX(-25px)`, `margin-top: -15px`)
dentro de um item de flex de largura automática. O deslocamento tira o texto da
caixa que o flex reservou, e o resultado invade "Branding" à esquerda e
"Contato" à direita. No mockup as duas linhas ficam contidas e há folga entre os
cinco rótulos.

O mesmo defeito aparece no rodapé da Home, que repete a construção.

### A flor não muda de estado com o fundo

O mockup tem três variantes:

- **preenchida de rosa**, com "MENU" preto — nas rotas de fundo claro (Branding, Trabalhos, Archive)
- **só contorno preto**, sem preenchimento — no About Me (fundo rosa) e no Showcase
- **contorno rosa/claro** — no Contato (fundo preto)

Hoje `flor-menu.svg` é um arquivo único, sempre preenchido de rosa. A classe
`.nav-trigger--light` existe no SCSS mas, até a execução da M6-01, nunca era
aplicada, porque o `data-bgColor` no `body` que a acionaria nunca foi
implementado. Era o item **7.16** do hub, com evidência visual: na captura do
Contato a flor rosa clara sobre preto destoa do desenho.

**Atualização de 03/08/2026:** a M6-01 implementou o `data-bg-color` no
`body` e a sincronização em `NavMenu.astro` (ver
[Estado Final da M6-01](./M6-01-layout-e-seo.md#estado-final-03082026)) —
o bloqueio de infraestrutura do item 7.16 está resolvido. **O que falta é
diferente do que a infra desbloqueou**: a classe `.nav-trigger--light` só
aplica `filter: brightness(2)` sobre a mesma arte preenchida, um interruptor
binário claro/escuro. As três variantes que o mockup pede — preenchida,
contorno preto, contorno rosa/claro — exigem arte nova (SVGs ou variantes de
`fill`/`stroke`), não só o sensor de fundo. Esse trabalho de asset segue
pendente nesta spec.

### A flor tem tamanho fixo

`.nav-trigger__icon` é `120px × 120px` em qualquer rota. No Showcase o mockup usa
uma flor visivelmente menor, proporcional ao cabeçalho discreto daquela tela.

### O contorno dos rótulos não acompanha o fundo

Os rótulos do menu têm halo rosa fixo (`#FDC5F6`, o default do `DynamicTitle`).
No mockup o halo do About Me é claro/esbranquiçado sobre o rosa da página, e
rosa nas demais. Ver [M6-03](./M6-03-componentes-globais.md).

### O botão de retorno não é o do mockup

| | Mockup | Código |
| :--- | :--- | :--- |
| Símbolo | triângulo cheio apontando à esquerda | seta `←` |
| Texto | `VOLTAR`, caixa alta | `voltar`, minúscula via `text-transform` |
| Onde aparece | só no Showcase | em toda rota que não é a Home |

---

## Acessibilidade

Itens já levantados na auditoria de 02/08/2026 e ainda abertos, agora
confirmados nas capturas:

- **7.12** — a barra fechada continua no fluxo de foco: é escondida por
  `opacity` e `pointer-events`, então os cinco links seguem alcançáveis por
  `Tab` com o menu fechado.
- **7.13** — `prefers-reduced-motion` não alcança o GSAP. A regra CSS global não
  afeta o tween que abre e fecha a barra.

---

## Checklist de revisão

- [x] Corrigir a sobreposição de "Trabalhos Selecionados" sobre os rótulos vizinhos, no menu e no rodapé da Home — removido o `transform: translateX(-25px)` (mantido só o `margin-top` de kerning vertical, que não escapa da caixa do flex); `align-items: center` já centraliza horizontalmente sem precisar do deslocamento
- [ ] Produzir as variantes da flor (preenchida, contorno preto, contorno claro) e ligá-las ao fundo da rota — **bloqueado por asset**, ver nota abaixo
- [x] Tornar o tamanho da flor variável, com a versão reduzida no Showcase — classe `.nav-trigger--compact` (72px, contra 120px default), sincronizada por rota como as demais
- [x] Fazer a cor do halo dos rótulos acompanhar o fundo da página — resolvido para o caso concreto descrito nesta spec (halo claro do menu sobre o About rosa); as cinco cores do rodapé da Home continuam na M6-03
- [x] Trocar a seta pelo triângulo cheio e o texto para caixa alta no `ReturnButton` — triângulo via CSS border-trick, `text-transform: uppercase` (o HTML permanece em minúscula, é só apresentação)
- [x] Restringir o `ReturnButton` ao Showcase — implementado na M6-01 (ver [Estado Final](./M6-01-layout-e-seo.md#estado-final-03082026)), `updateVisibility()` agora testa `pathname.startsWith('/showcase')`
- [x] Tirar a barra fechada do fluxo de foco — `inert` ou `visibility: hidden` (item 7.12) — atributo `inert` alternado em `openDrawer`/`closeDrawer`, presente por padrão no HTML estático
- [x] Respeitar `prefers-reduced-motion` na animação GSAP da barra (item 7.13) — `duration: 0` quando `matchMedia('(prefers-reduced-motion: reduce)').matches`

## Estado Final (03/08/2026)

7 dos 8 itens implementados e cobertos por E2E
(`tests/e2e/m6-02-navigation.spec.ts`). O item pendente — as três variantes
de arte da flor — está bloqueado por asset, não por decisão ou esforço de
código: `flor-menu.svg` é uma única exportação vetorizada (VTracer) com
dezenas de `<path>` em gradiente de rosa mais uma camada de texto em preto,
não uma forma simples redesenhável por `fill`/`stroke` via CSS. Produzir
"contorno preto" e "contorno rosa/claro" fiéis ao mockup exige arte nova da
Gabi, não uma variação de estilo sobre o arquivo atual.

O que a M6-01 desbloqueou (o sensor `data-bg-color` + `.nav-trigger--light`)
continua sendo só o interruptor binário claro/escuro que já existia no CSS —
ver a atualização na seção "A flor não muda de estado com o fundo" acima.

## Decisões que dependem da Gabi

- **A flor some da Home?** Ver [M6-01](./M6-01-layout-e-seo.md).
- **Qual o gesto de saída nas telas internas** se o botão de retorno for
  restrito ao Showcase.
- **As três variantes de arte da flor** (preenchida, contorno preto, contorno
  rosa/claro) — precisa de exportação nova do Illustrator; CSS sozinho não
  produz isso a partir do SVG vetorizado atual.
