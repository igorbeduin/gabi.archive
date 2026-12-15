# Home performance instrumentation

Toggleable marks for diagnosing Home load / main-thread cost.

## Enable

Any of:

- Visit `http://localhost:4321/?perf=1`
- `localStorage.setItem('gabi-perf', '1')` then reload
- Build/dev with `PUBLIC_PERF=true`

Disable: `?perf=0` or `localStorage.setItem('gabi-perf', '0')`.

## What you get

1. Console banner `[gabi-home-perf] ON`
2. ~2.5s after `load`, a ranked `console.table` of samples
3. `window.__gabiHomePerf.report()` anytime
4. Performance Timeline marks/measures prefixed with `gabi:` (Chrome DevTools → Performance)

## Sample names

| Name | Meaning |
|------|---------|
| `gif:fetch:*` / `gif:decode:*` / `gif:total:*` | Rede + decodificação por arquivo animado do GifPlayback: no WebP (`gabi.webp`, `flores.webp`), só abrir o `ImageDecoder` e o quadro 0, fora da main thread; num GIF, a gifuct-js inteira, na main thread |
| `halo:sync-all` | Full HaloTitle sync pass (all instances) |
| `halo:ghost` | popOnHover perimeter rasterize+trace (per title) |
| `collage:init` / `home:collage-play` | CollageEditable play bind + layout |
| `home:init` | Home scroll/debug/collage bootstrap |
| `pixel-trail:avg-frame` | Mean canvas frame cost over first 120 rAFs |
| `web-vital:lcp` | LCP entry (when PerformanceObserver available) |

## Offline decode baseline (Node)

Measured on this machine (CPU only, no network) during instrumentation (pre-opt):

| File | Size | Frames | Decode |
|------|------|--------|--------|
| `public/images/gabi.gif` | 4.33 MB | 18 | ~1.4 s |
| `public/images/flores.gif` | 20.66 MB | 77 | ~4.0 s |

After `perf/home-page-optimizations` (recompressed GIF + posters + lazy decode):

| File | Size | Notes |
|------|------|--------|
| `gabi.gif` | ~413 KB | 480×480, palette/lossy |
| `flores.gif` | ~743 KB | 420×525 @ 10 fps (desde a #545, só o original do `flores.webp`) |
| `gabi-poster.webp` / `flores-poster.webp` | ~20–45 KB | boot `<img>` only |

Depois da #29, o retrato central é `gabi.webp` (~860 KB, 960 × 960, 18 quadros de 200 ms,
WebP animado com alpha, vindo do Figma) com o poster do primeiro quadro, com alpha, em `srcset`
(#390), por largura com o `sizes` da peça na tela: `gabi-poster-480.webp` (~23 KB) quando a peça
cabe em 480 px de dispositivo (ex.: 1024 × 576 em DPR 1) e `gabi-poster.webp` (~56 KB, 960 px) no resto.
Desde a #769 a Home não tem mais o fator de 0,85, e a peça na tela é a do quadro do Figma
(`min(870px, 45.3vw, 80.6vh)`): em 1280 × 657 com DPR 1 ela mede ~529 px (o `80.6vh`), mais que
os 480 px do arquivo menor, e o navegador baixa o `gabi-poster.webp` de 960 (até a #769, com
~450 px, baixava o de 480). O degrau entre 480 e 960 fica: uma variante intermediária (~600 px)
pouparia ~30 KB só nessa faixa de janela, e é decisão de outra issue.
O `GifPlayback` decodifica um quadro por vez com o `ImageDecoder` (sem guardar os 18 na memória);
sem `ImageDecoder`, o próprio `<img>` toca o WebP. O `gabi.gif` saiu.

Boot no longer fetches/decodes the animated GIFs until first scroll/play (exceto a flor, abaixo). HaloTitle
ghost builds on first hover; PixelTrail pauses rAF while `particles.length === 0`.

Exceção da flor (#386): a flor da polaroid toca sempre, sem scroll. A decodificação dela começa
depois do `load`, num `requestIdleCallback` (teto de 2 s), com o poster visível até o primeiro
quadro. Com `prefers-reduced-motion: reduce` não decodifica, e pausa com a aba oculta. O retrato
central continua só no scroll.

Desde a #545, a flor toca `flores.webp` (~1,06 MB), o `flores.gif` convertido em WebP animado
sem perda: os mesmos 22 quadros de 420 × 525, os mesmos tempos e os mesmos pixels do GIF composto
quadro a quadro. Como no retrato, o `ImageDecoder` decodifica fora da main thread (sem ele, o
próprio `<img>` toca o WebP). E o relógio do GifPlayback acorda só quando o quadro atual acaba
(`setTimeout` no tempo do quadro), não mais num `requestAnimationFrame` a cada vsync, que fazia o
navegador produzir 60 quadros da página por segundo para uma animação de 10. A pausa guarda o
tempo já corrido no quadro atual, para o retrato, que então tocava em sessões curtas de scroll,
seguir andando. Quadros de até 10 ms valem 100 ms, como nos navegadores. Antes, a gifuct-js
decodificava o GIF na main thread, e o `gif-playback.*.js` era o maior custo de CPU da Home no
Lighthouse mobile (`bootup-time` dele de 1,6 a 1,9 s no build local de 18/11/2026; depois,
0,09 a 0,11 s na mesma máquina). O GIF tem quadros parciais, transparentes onde nada muda; o
`putImageData` do GifPlayback os pintava sem compor, e 8 dos 22 quadros saíam com 80 a 97% da
flor apagada. No Firefox, o `ImageDecoder` que volta a um quadro já decodificado (a volta do
loop) entrega quadros quebrados, de 0 × 0; o GifPlayback abre um decodificador novo e decodifica
o quadro de novo, sem limpar o canvas antes. O `flores.gif` continua em `public/` como original
da conversão, sem uso no site.
Para refazer o WebP a partir dele (sharp do `node_modules`, sem rede), em `apps/web`:

```bash
node -e "require('sharp')('public/images/flores.gif', { animated: true }).webp({ lossless: true, effort: 6, minSize: true, loop: 0 }).toFile('public/images/flores.webp')"
```

Desde a #845, o retrato também toca sempre, como a flor (#386): os dois usam o
`bindGifAutoplay` (`components/ui/GifPlayback/gif-autoplay.ts`), que começa a decodificar
depois do `load`, num momento ocioso, fica no poster com `prefers-reduced-motion: reduce` e pausa
com a aba oculta. O `gabi.webp` (~860 KB) passa a ser baixado em toda visita, depois do `load`,
fora do caminho crítico. Medido no build local com o banco do fixture, Chromium headless (sem
GPU), 1920 × 1080, 10 s com a Home parada depois do `load`, 3 rodadas (CDP
`Performance.getMetrics`): `TaskDuration` da main thread de 293 a 502 ms (só a flor) para 699 a
952 ms (flor e retrato), com o `ScriptDuration` de 10 a 13 ms para 18 a 20 ms; o resto é pintura
do canvas de 960 × 960 a 5 quadros por segundo, rasterizada em software no headless.

## Entrega dos estáticos (#546)

**Cache.** `apps/web/public/_headers` dá `public, max-age=86400, stale-while-revalidate=604800` a
`/images/*` e `/fonts/*`; o adapter da Cloudflare põe a regra imutável de `/_astro/*` no topo do
`dist/client/_headers`. Os nomes de `public/` não têm hash, então o cache é moderado: um arquivo
trocado no mesmo caminho chega a todos em no máximo um dia (mais uma revalidação em segundo
plano). Arte nova pede nome novo. Hash exigiria tirar os arquivos de `public/` (import pelo
Astro), e as folhas de estilo e o `site.json` do banco (`/images/og-home-2026-12-15.jpg`) apontam para
os caminhos fixos; o admin (`sync-brand-assets.mjs`) copia daqui a
`/fonts/pfpixelscript.woff2` e os favicons. A única exceção ao "nome novo" foi o
`og-default.jpg`, trocado no mesmo caminho na #546: antes ele saía com `max-age=0`, e o
`site.json` do R2 apontava para esse caminho (o arquivo saiu na #790).

**Imagens da Home no tamanho exibido.** Os originais ficam em `public/images/`; o site usa
variantes WebP de 1x e 2x (`<nome>-<largura>.webp`) em `srcset` por largura. O `sizes` das peças
dentro da escala da Home é o `homeImageSizes(largura de desenho)` (`home-fit.ts`, mesma conta do
retrato na #390), e o celular, onde a Home encolhe, fica no 1x. Os rótulos DESIGNER e ARTISTA
eram imagens até a #706; hoje são texto em Archivo Narrow, e só a estrela de cada um é imagem
(variantes da `estrela.png`, na largura dela no desenho). O `TiltOnScroll` em volta ocupa a peça
inteira (`width: 100%` no `CollageEditable.styles.scss`), porque a caixa do desenho não tem largura
própria. A flor do menu fica fora da escala: `sizes="120px"`.
A qualidade de cada WebP é a maior que cabe no limite de compressão do `image-delivery-insight`
do Lighthouse 13 (até 2/12 byte por pixel, com 4 KiB de folga; o teste
`static-assets-delivery.test.ts` confere).

| Original | Peça (px de desenho) | Variantes | WebP |
| :--- | ---: | :--- | :--- |
| `gabi-perolas.png` (696 × 431) | 334,07 | `-336`, `-670` | `quality` 78 / `alphaQuality` 80; 90 / 100 |
| `chaveiro.webp` (1080 × 1080) | 540 | `-540` (o 2x é o original) | 90 / 100 |
| `estrelinha.png` (1080 × 1080) | 586,15 | `-587`, `-1080` | sem perda |
| `estrela.png` (256 × 243), estrela do DESIGNER | 79 | `-80`, `-160` | sem perda |
| `estrela.png` (256 × 243), estrela do ARTISTA | 73 | `-73`, `-146` | sem perda |
| ~~`flor-menu.png` rosa, `-120`, `-240`~~ (removidas na #748; o PNG fica como fonte) | | | |
| ~~`flor-menu.png` recolorida para `#f2f2f2`, `flor-menu-branca-120`, `-240`~~ (#708; removidas na #748) | | | |
| `flor-menu.png` (512 × 458; rosa `#ffc6f7`) recolorida para o branco puro `#ffffff` (#748: a flor do site, tingida pelo filtro do `NavMenu`) | 120 | `flor-menu-tinta-120`, `-240` | 90 / 100 |
| `flores-poster.webp` (420 × 525) | 438 | `-420` (mesmo tamanho) | 76 / 100 |

Para refazer uma variante (sharp do `node_modules`, sem rede), em `apps/web`:

```bash
node -e "require('sharp')('public/images/gabi-perolas.png').resize({ width: 336, kernel: 'lanczos3' }).webp({ quality: 78, alphaQuality: 80, effort: 6 }).toFile('public/images/gabi-perolas-336.webp')"
```

(sem perda: `.webp({ lossless: true, effort: 6 })`.)

A flor do menu (#748) é a rosa com cada canal multiplicado até o branco puro (`#ffc6f7` →
`#ffffff`; o preto das letras fica preto e o alfa não muda); o filtro do `NavMenu` a tinge na cor
do menu da página. As WebP rosa e a branca do site (`#f2f2f2`, #708) saíram na #748 e ficam no
histórico do git.

```bash
node -e "const sharp = require('sharp'); for (const w of [120, 240]) sharp('public/images/flor-menu.png').recomb([[255 / 255, 0, 0], [0, 255 / 198, 0], [0, 0, 255 / 247]]).png().toBuffer().then((b) => sharp(b).resize({ width: w, kernel: 'lanczos3' }).webp({ quality: 90, alphaQuality: 100, effort: 6 }).toFile('public/images/flor-menu-tinta-' + w + '.webp'))"
```

**Preconnect.** O `<link rel="preconnect">` à base de mídia do R2 só sai com `preconnectMedia` no
`Layout`: Acervo, Branding, Trabalhos, Colagens e cases, que pedem mídia do R2 na carga. Home,
About, Contato e 404 não pedem.

**Imagem de compartilhamento.** `og-default.jpg` era um PNG de 1448 × 1343 (774 KB) com a
extensão `.jpg`. Virou JPEG de 1200 × 630 (~59 KB): a margem transparente cortada e o resto,
inteiro, centrado sobre o fundo da Home (`#f2f2f2`), `quality` 85 (mozjpeg). A captura da Home
(#555) o substituiu, e ele saiu do `public/` na #790; a recaptura da #860
(`og-home-2026-12-15.jpg`) substituiu a da #555, que saiu na #885.

## Efeitos depois da primeira pintura (#550)

Efeito que não muda a primeira dobra não entra no caminho crítico. O script do componente só
agenda (`lib/defer-effect.ts`), e o módulo do efeito chega por `import()` depois do `load`, de um
quadro pintado e de um `requestIdleCallback` (teto de 2 s; sem ele, `setTimeout` de 200 ms), ou
antes, no primeiro gesto (`pointerdown`, `keydown`, `touchstart`, `wheel`). Até lá vale o estado
do CSS, que é o de antes do efeito: peças paradas, trilha vazia, player escondido, drawer fechado,
fundo de hover invisível.

| Efeito | Quando o módulo chega |
| :--- | :--- |
| Trilha de pixels (`PixelTrailLayer`) | ocioso, ou primeiro gesto ou movimento do ponteiro |
| Tilt e giro no scroll (`TiltOnScroll`, `RotateOnScroll`) e chaveiro (`star-keychain-scroll.ts`) | ocioso ou primeiro gesto |
| Música (`MusicPlayer`) | ocioso ou primeiro gesto; a playlist, depois, como antes |
| GSAP do menu (`NavMenu`) | ponteiro sobre a flor, foco ou toque; no máximo, o clique que abre |
| GSAP do fundo de hover (`GlobalBackgroundMedia`) | primeiro `video-play`, junto com a imagem |
| RUM (`rum-client`) | só na amostra: o layout sorteia antes (`rum-sample.ts`) |

O `lib/lazy-gsap.ts` guarda o GSAP carregado: depois da primeira vez, menu e fundo de hover
seguem síncronos como antes (ordem dos eventos, ADR 003). Ficam de saída o que pinta a primeira
dobra ou responde ao primeiro gesto: `HaloTitle` (o raio do halo vem do script; o SSR traz
`radius="10"`), a Home (`Home.astro`, `home-fit`), `GifPlayback` e `CenterPortraitGif` (flor e
retrato, #545), `ScrollObserver`, `home-perf` e o `Observer` do Acervo (o Showcase não tem script desde o ADR 019).

O HTML não traz `modulepreload`. Na hora do `import()` de um efeito, o ajudante do Vite põe o
`<link rel="modulepreload">` do módulo e das dependências dele (o GSAP desce junto com o
`tilt-on-scroll`, sem cascata). O `rum-client` é a exceção: o plugin
`gabi:rum-without-modulepreload` do `astro.config.mjs` (o Astro sobrescreve o
`build.modulePreload` direto) tira os dele, e o RUM entra só pelo `import()`. O
`effects-deferred.spec.ts` reprova módulo de efeito no JS de saída da Home e do case, efeito
baixado antes do `first-contentful-paint` e `modulepreload` do `rum-client`.

## `image-size-responsive` e a escala da Home (#604)

No celular, o `image-size-responsive` do Lighthouse reprovava a estrelinha, o chaveiro e os dois
rótulos da Home: Best Practices 92 no laboratório e 96 na produção (PageSpeed de 26/11/2026, só a
`estrelinha-587.webp`). Era falso positivo. O Lighthouse 13 toma como tamanho exibido o
`img.width`, que é a caixa de layout **antes** do `transform` do home-fit, e busca o tamanho
natural do `currentSrc` à parte. Com o DPR 1,75 arredondado para 1,5 e o fator 0,75 das imagens
maiores que 64 px, ele pede 1,125 × a caixa sem escala (o "esperado" do relatório é 1,5 ×). Na
tela, a Home estava em escala 0,181, e cada imagem tinha cerca de 3 × os pixels de que precisa.

**Medidas anteriores à #769.** Os números desta seção são da #604, com o fator de 0,85 da #375.
Desde a #769, sem o fator, a Home em 412 × 823 fica na escala ~0,214 (412 / 1920): as imagens
saem ~18 % maiores na tela que na tabela abaixo, ainda bem abaixo do tamanho dos arquivos, e o
falso positivo e a regra do `object-fit: contain` continuam os mesmos.

Medido (na #604) no build de fixture, Chromium do Playwright, 412 × 823 com DPR 1,75 (o celular do
Lighthouse), igual em `/` e `/en`:

| Imagem servida | Na tela (`getBoundingClientRect`) | Caixa sem escala (`img.width`) | Pede o Lighthouse | Pede a tela (× 1,75) | Arquivo |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `estrelinha-587.webp` | 106,1 × 106,1 | 586 × 586 | 660 | 186 | 587 × 587 |
| `chaveiro-540.webp` | 97,7 × 97,7 | 540 × 540 | 608 | 172 | 540 × 540 |
| rótulo DESIGNER (WebP de 200, imagem até a #706) | 36,2 × 38,4 | 200 × 212 | 225 × 239 | 64 × 68 | 200 × 212 |
| rótulo ARTISTA (WebP de 205, imagem até a #706) | 37,1 × 36,2 | 205 × 200 | 231 × 225 | 65 × 64 | 205 × 200 |

Passar na auditoria com pixels custaria peso sem ganho visível: o 2x que já existe, no celular,
levaria as quatro de 50,9 KB para 126,8 KB; variantes no mínimo do Lighthouse (660, 608, 225 e
231 px), +6,9 KB, e ainda exigiriam um `sizes` maior que a peça. Na produção, o PageSpeed acusou
só a estrelinha provavelmente porque o Lighthouse ordena as imagens por área e tem 5 s para buscar
o tamanho natural; as que ficam sem tamanho saem da auditoria.

**Regra adotada (decisão do dono na #604):** as quatro imagens têm `object-fit: contain`
(`CollageEditable.styles.scss`, só nos seletores delas). O Lighthouse deixa de fora da auditoria
toda imagem sem `object-fit: fill`, como já fazia com as pérolas e a polaroid, que tinham `contain`
por layout. Como a caixa de cada uma tem a proporção do arquivo, o `contain` pinta igual ao
`fill`. Na #604, a comparação pixel a pixel antes × depois cobriu `/` e `/en` em 12 viewports
(desktop, tablet, celular e DPR 2), com a página parada (`prefers-reduced-motion`), depois do
wheel que gira o chaveiro e inclina os rótulos (relógio do Playwright parado, `Math.random` com
semente) e com o ponteiro sobre cada rótulo: 96 casos, todos com 0 pixel de diferença para uma
captura do HEAD. A única variação foi a do halo do menu a 360 × 640, que também muda entre duas
capturas do HEAD, abaixo das quatro imagens. A geometria e o resto do estilo computado de todas as
imagens, na Home e nas outras rotas, não mudaram. Peso: 0 byte. O `sizes` continua coberto pelo
`home-image-sizes.test.ts`.

Lighthouse no build de fixture, mediana de 3 execuções: celular, `image-size-responsive` de
reprovado para aprovado e BP de 92 para 96 em `/` e `/en` (sobra o `errors-in-console` do fixture;
na produção, o esperado é 100). Performance, LCP e CLS ficaram dentro da variação da máquina (CLS 0
nos dois); no desktop, o LCP da Home oscila entre ~1,2 s e ~2,1 s nos dois builds.

**Quando o `contain` deixaria faixas.** Hoje as quatro imagens têm `height: auto` no
`CollageEditable.styles.scss` (a estrelinha e o chaveiro) e no `StarredLabel.styles.scss` (o
`.starred-label__star`, a estrela dos rótulos, que até a #706 eram a imagem inteira):
a largura vem da peça e a altura segue a proporção do arquivo carregado. Por isso, trocar o
arquivo por um de outra proporção só muda a altura da caixa, como com `fill`, sem faixa nenhuma. A
faixa só aparece se uma regra prender a altura de uma delas: `height` fixo, `max-height`,
`aspect-ratio` ou estiramento em flex ou grid. Aí a caixa sai da proporção do arquivo, o `contain` deixa faixas vazias em vez de esticar, e o
`home-image-object-fit.spec.ts` reprova quando a faixa passaria de 0,5 px de layout. A correção é
voltar a `height: auto` ou ajustar a regra à proporção do arquivo. Não troque o `contain` por
`fill` para o teste passar: o `fill` esticaria a arte e devolveria a reprovação do Lighthouse. Uma
imagem nova dentro da escala da Home pode cair na mesma auditoria; ela leva o mesmo `contain`, com
`height: auto`.

## Abertura e estado "menu" (#705)

A Home carrega na **abertura**: o `.home-shell` ganha `scale` e `translate` por cima da escala do
home-fit, com a colagem a 92% da tela no eixo que limita (`HOME_OPENING_FILL`), e a dica e o menu
ficam transparentes e `inert`. Um gesto leva ao estado "menu": a composição do Figma (#769) na
escala que cabe vezes `HOME_MENU_FIT` (0,85, decisão do dono de 08/12/2026: o shell inteiro com
folga, como o `HOME_FIT_FACTOR` fazia antes da #769). O script inline de `Home.astro` faz as duas
contas antes da primeira pintura, então a abertura não pisca o menu e não há troca de layout
depois do JS. A transição (700 ms) mexe só em `scale`, `translate` e `opacity`, propriedades de
composição: sem layout nem pintura por quadro.

**`sizes` das imagens: o maior dos dois estados.** A abertura é sempre o maior: a peça vai a
`0,92 × min(janela / 1920, janela / 866)` da largura de desenho, contra
`0,85 × min(1, janela / 1920, janela / 1080)` no menu. O `homeImageSizes` passou a
`min(<0,92 × w / 1920>vw, <0,92 × w / 866>vh)`, sem o teto em px: em telas maiores que o quadro a
abertura amplia a colagem além do desenho (em 2560 × 1440, 1,23 ×). O retrato ficou
`min(41.7vw, 92.4vh)` (era `min(870px, 45.3vw, 80.6vh)` na #769): em 1280 × 657 com DPR 1 são
~534 px, e o navegador baixa o `gabi-poster.webp` de 960, como na #769. O
`home-image-sizes.test.ts` refaz a conta com os dois estados, e o `static-assets-delivery.spec.ts`
mede a peça na abertura, que é o que a página mostra ao carregar.

Custo no build de produção (`agent:quality`, 08/12/2026, sobre o lote com a #777): JS do web de
339 237 para 343 024 bytes (+3 787) e CSS de 117 310 para 117 998 bytes (+688), dentro dos
orçamentos (394 643 e 120 998). As regras de CSS ficam no `HomeSection.styles.scss`, que já tem
o `@use` dos tokens: um `@use '@gabi/styles'` novo no `<style>` de `Home.astro` repetia CSS dos
tokens e custava ~900 bytes a mais.

## Chrome DevTools MCP

Not configured in this Cursor workspace. To add:

```json
"chrome-devtools": {
  "type": "local",
  "command": ["npx", "-y", "chrome-devtools-mcp@latest"]
}
```

Existing script: `npm run audit:lighthouse -w @gabi/web` (requires `build` + `preview`). It measures
mobile and desktop, 3 runs per route (median), and writes `docs/performance/lighthouse-baseline.{md,json}`
at the repo root (#551).
