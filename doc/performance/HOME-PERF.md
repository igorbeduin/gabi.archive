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
| `gif:fetch:*` / `gif:decode:*` / `gif:total:*` | Network + gifuct-js decompress per Home GIF |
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
| `flores.gif` | ~743 KB | 420×525 @ 10 fps |
| `gabi-poster.webp` / `flores-poster.webp` | ~20–45 KB | boot `<img>` only |

Depois da #29, o retrato central é `gabi.webp` (~860 KB, 960 × 960, 18 quadros de 200 ms,
WebP animado com alpha, vindo do Figma) com o poster do primeiro quadro, com alpha, em `srcset`
(#390), por largura com o `sizes` da peça na tela: `gabi-poster-480.webp` (~23 KB) quando a peça
cabe em 480 px de dispositivo (ex.: 1280 × 657 em DPR 1) e `gabi-poster.webp` (~56 KB, 960 px) no resto.
O `GifPlayback` decodifica um quadro por vez com o `ImageDecoder` (sem guardar os 18 na memória);
sem `ImageDecoder`, o próprio `<img>` toca o WebP. O `gabi.gif` saiu.

Boot no longer fetches/decodes the animated GIFs until first scroll/play (exceto a flor, abaixo). HaloTitle
ghost builds on first hover; PixelTrail pauses rAF while `particles.length === 0`.

Exceção da flor (#386): `flores.gif` toca sempre, sem scroll. A decodificação dela começa
depois do `load`, num `requestIdleCallback` (teto de 2 s), com o poster visível até o primeiro
quadro. Com `prefers-reduced-motion: reduce` não decodifica, e pausa com a aba oculta. O retrato
central continua só no scroll.

## Chrome DevTools MCP

Not configured in this Cursor workspace. To add:

```json
"chrome-devtools": {
  "type": "local",
  "command": ["npx", "-y", "chrome-devtools-mcp@latest"]
}
```

Existing script: `npm run audit:lighthouse` (requires `build` + `preview`).
