# Tech Spec M6-01: Revisão de Layout e SEO

## Objetivo

Revisar `Layout.astro` e `SeoHead.astro` contra o mockup do Illustrator, e
estabelecer o **método de auditoria visual** que as demais specs da Milestone 6
(M6-02 a M6-06) reutilizam.

Esta spec e as cinco seguintes não são de implementação: elas registram, item a
item, **o que difere entre o desenho aprovado e o que o navegador entrega hoje**.
A implementação é a execução da Milestone 6, não a escrita destas specs.

## Método da auditoria (vale para M6-01 a M6-06)

O mockup sozinho não fecha a comparação: é preciso ver o que o navegador
realmente pinta. O ciclo usado foi:

1. `npm run build`
2. `BASELINE_DIR=<destino> npx playwright test capture-baseline`
3. Comparação par a par entre `assets/portfolio/` (mockup) e `_atual/` (captura)
4. Ajuste da lista e nova volta

O spec de captura é [`tests/e2e/capture-baseline.spec.ts`](../../../tests/e2e/capture-baseline.spec.ts).
Ele roda em **1024x576**, a mesma proporção das pranchas do Illustrator, e
reproduz os estados que o mockup documenta: menu aberto, hover nos diretórios e
tooltip do Acervo. Sem `BASELINE_DIR` as imagens caem em `test-results/baseline/`.

Foram três voltas, e as duas últimas justificaram o método: acharam defeitos que
a leitura estática do código não tinha achado.

- **Volta 1** — o borrão de carregamento cobria todas as imagens do site
  ([M6-03](./M6-03-componentes-globais.md)).
- **Volta 2** — a primeira correção do borrão não bastou, porque uma animação
  CSS vencia a declaração de opacidade na cascata (mesma spec).
- **Volta 3** — o Showcase não rolava: a rota inteira era inalcançável abaixo da
  tela de título ([M6-04](./M6-04-estruturas-exibicao.md)).

Nenhum dos três seria visível numa revisão de código linha a linha.

## Referências

- Mockup: as 14 pranchas em `~/Projects/gabi.archive/assets/portfolio/`
- Capturas: `~/Projects/gabi.archive/assets/portfolio/_atual/`
- [ADR 002: Arquitetura de componentes](../../architecture/002-component-architecture.md)
- [M2-03: Layout e viewport lock](../milestone-2/M2-03-layout-viewport-lock.md)
- [M5-01: SEO estrutural](../milestone-5/M5-01-seo-structural.md)

---

## Premissa desta auditoria

**O mockup é a fonte da verdade.** Onde o `description.md` ou o `PROJECT_HUB.md`
contradizem as pranchas, a documentação é que está errada e foi corrigida junto.
Isso vale para os dois casos de inversão registrados na
[M6-02](./M6-02-componentes-navegacao.md) e na [M6-06](./M6-06-paginas-portfolio.md).

---

## Divergências

### O fundo claro é mais quente que o do mockup

`$color-bg-light: #f5f5f0` puxa para o creme. As pranchas usam um cinza-branco
neutro, perto de `#f2f2f0`. A diferença é pequena isolada e fica evidente ao
comparar as capturas lado a lado com o mockup.

### Falta o fundo rosa do About Me

A prancha `03-about-me-institucional.jpg` tem **fundo rosa**, não off-white. O
`Layout.astro` só oferece `bgColor: 'light' | 'dark'`, e não há token de rosa de
fundo — `$color-accent` é o rosa forte da marca, usado na flor, não uma cor de
página. É preciso um terceiro valor.

### O botão de retorno aparece onde o mockup não tem

`Layout.astro` renderiza o `ReturnButton` em toda rota que não é a Home, e o
componente só se esconde em `/`. No mockup ele aparece **exclusivamente no
Showcase** (prancha `11-destaque-case-leticila-piercer-scroll-infinito.jpg`).
Nas pranchas de About Me, Archive, Branding, Trabalhos e Contato não há nada no
canto superior direito.

### O menu flutuante aparece na Home, e não deveria

Mesma origem: o `NavMenu` está no `Layout.astro`, então vale para todas as rotas.
As duas pranchas de Home não têm a flor — a navegação ali é feita pelos cinco
rótulos coloridos do rodapé. Ver [M6-05](./M6-05-paginas-estaticas.md).

### SEO: sem divergência visual, mas com pendência aberta

O `SeoHead.astro` não tem contraparte no mockup. A auditoria não encontrou
problema na estrutura das tags; permanece de pé o item **7.5** do hub, em que
`site: 'https://gabi.archive'` aponta para um TLD que não existe, o que
inviabiliza URL canônica, `og:url` e `og:image` absolutas em produção.

---

## Checklist de revisão

- [x] Aferir `$color-bg-light` contra a prancha e decidir entre manter o creme ou neutralizar — amostrado por pixel na prancha `01-home-boas-vindas.jpg` (`#f2f2f2`/`#f3f3f3`, neutro); `$color-bg-light` passou de `#f5f5f0` para `#f2f2f2`
- [x] Criar token de fundo rosa e um terceiro valor de `bgColor` no `Layout.astro` — `$color-bg-pink` (`#ffc6f8`, amostrado da prancha `03-about-me-institucional.jpg`) e `bgColor="pink"` aplicado em `about.astro`
- [x] Restringir o `ReturnButton` à rota de Showcase — `updateVisibility()` agora testa `pathname.startsWith('/showcase')` em vez de `!== '/'`
- [x] Suprimir o `NavMenu` na Home — nova classe `.nav-menu-wrapper--hidden`, sincronizada em `astro:page-load` no mesmo padrão do `ReturnButton`, fechando o drawer se estiver aberto ao chegar na Home
- [x] Implementar o `data-bgColor` no `body` que a M4-01 previa, para a flor e o menu saberem em que fundo estão (ver item 7.16 e a [M6-02](./M6-02-componentes-navegacao.md)) — implementado como `data-bg-color` (kebab-case; HTML normaliza atributos para minúsculas, então `data-bgColor` nunca produziria o `dataset.bgColor` esperado). `NavMenu` lê esse atributo e aplica `.nav-trigger--light` quando o fundo é `dark`
- [x] Confirmar que a viewport travada (`100vw` × `100dvh`, `overflow: hidden`) continua valendo depois das mudanças acima — os três blocos `&.bg-*` só declaram `background-color`/`color`, a regra de `body` permanece intocada
- [ ] Resolver o domínio de produção (item 7.5) antes de qualquer publicação — **adiado 11/08/2026** para a [fila de fechamento](../../history/milestones-archive.md#fila-de-fechamento-última-hora) do arquivo histórico; fora do escopo de código até lá. Congelado 12/09/2026 — não é backlog.

## Estado Final (03/08/2026)

6 dos 7 itens implementados e cobertos por E2E (`tests/e2e/layout-bg-color.spec.ts`,
`tests/e2e/nav-menu.spec.ts`). O item do domínio de produção permanece aberto
por depender de decisão externa (item 7.5 do hub).

Um bug real surgiu na implementação e foi corrigido antes do commit: o token
e o CSS do fundo rosa foram criados, mas `about.astro` não chegou a declarar
`bgColor="pink"` — a página continuava renderizando com o `bgColor` padrão
(`'light'`). `lint`, `typecheck` e `build` passaram limpos nesse estado
intermediário; só um teste que observasse a classe/cor efetivamente
renderizada (e não apenas a existência do token) capturou o problema.

A suíte `capture-baseline.spec.ts` precisou de ajuste: o teste `home: estado
inicial e menu aberto` pressupunha a flor clicável na Home, comportamento que
esta spec removeu deliberadamente. Renomeado para `home: estado inicial`, sem
a etapa de menu — nenhuma prancha do mockup mostra esse estado.

## Decisões que dependem da Gabi

- **A flor deve mesmo sumir da Home?** O mockup não a mostra, mas isso deixa a
  Home dependente dos rótulos do rodapé, que hoje nem links são.
- **O botão de retorno some das telas internas?** Sem ele, sair de `/about` ou
  `/archive` depende inteiramente do menu flutuante.
