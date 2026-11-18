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
cabe em 480 px de dispositivo (ex.: 1280 × 657 em DPR 1) e `gabi-poster.webp` (~56 KB, 960 px) no resto.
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
tempo já corrido no quadro atual, para o retrato, que toca em sessões curtas de scroll, seguir
andando. Quadros de até 10 ms valem 100 ms, como nos navegadores. Antes, a gifuct-js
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

## Chrome DevTools MCP

Not configured in this Cursor workspace. To add:

```json
"chrome-devtools": {
  "type": "local",
  "command": ["npx", "-y", "chrome-devtools-mcp@latest"]
}
```

Existing script: `npm run audit:lighthouse` (requires `build` + `preview`).
