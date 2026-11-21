# Baseline do Lighthouse

Gerado em 2026-11-21T21:55:05.947Z por `npm run audit:lighthouse -w @gabi/web`, commit `9ee0109`, Lighthouse 13.4.1.

Base: `http://localhost:4331`. 3 execuções por rota e formato; cada número é a mediana das execuções, coluna a coluna. Pedidos bloqueados: `*r2.dev*`.

`benchmarkIndex` do Lighthouse: mínimo 1860, mediana 2006, máximo 2057.

Meta M5-02: Performance ≥ 90, LCP < 2,5 s, CLS < 0,1, INP < 200 ms; SEO 100. O INP só existe em campo (RUM); no laboratório o TBT é o indicador.

## Celular

| Rota | Perf | a11y | BP | SEO | FCP | LCP | TBT | CLS | Peso total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 87 | 100 | 92 | 100 | 2,5 s | 3,5 s | 49 ms | 0,000 | 1664 KiB |
| `/en` | 80 | 100 | 92 | 100 | 2,5 s | 4,6 s | 75 ms | 0,000 | 1664 KiB |
| `/about` | 98 | 100 | 96 | 100 | 1,7 s | 2,2 s | 0 ms | 0,000 | 278 KiB |
| `/trabalhos` | 98 | 100 | 96 | 100 | 1,6 s | 2,3 s | 0 ms | 0,000 | 279 KiB |
| `/branding` | 98 | 100 | 96 | 100 | 1,6 s | 2,2 s | 0 ms | 0,000 | 279 KiB |
| `/colagens` | 93 | 100 | 96 | 100 | 1,9 s | 3,1 s | 0 ms | 0,000 | 347 KiB |
| `/archive` | 90 | 100 | 96 | 100 | 2,2 s | 3,3 s | 7 ms | 0,000 | 458 KiB |
| `/contato` | 98 | 100 | 96 | 100 | 1,6 s | 2,2 s | 0 ms | 0,000 | 271 KiB |
| `/showcase/leticia-piercer` | 89 | 100 | 96 | 100 | 1,7 s | 3,7 s | 0 ms | 0,000 | 364 KiB |

| Rota | TTFB | JS antes do `load` | Pedidos de JS (antes do `load` / total) | Árvore de dependências (nós / profundidade / fim) |
| :--- | ---: | ---: | ---: | ---: |
| `/` | 15 ms | 212 KiB | 31 / 39 | 43 / 5 / 656 ms |
| `/en` | 13 ms | 212 KiB | 31 / 39 | 43 / 5 / 557 ms |
| `/about` | 11 ms | 146 KiB | 20 / 23 | 27 / 5 / 289 ms |
| `/trabalhos` | 12 ms | 148 KiB | 21 / 24 | 27 / 5 / 281 ms |
| `/branding` | 10 ms | 148 KiB | 21 / 24 | 27 / 5 / 268 ms |
| `/colagens` | 9 ms | 163 KiB | 24 / 27 | 31 / 5 / 368 ms |
| `/archive` | 9 ms | 230 KiB | 25 / 28 | 32 / 5 / 391 ms |
| `/contato` | 9 ms | 146 KiB | 20 / 23 | 26 / 5 / 277 ms |
| `/showcase/leticia-piercer` | 13 ms | 232 KiB | 25 / 28 | 32 / 5 / 348 ms |

## Desktop

| Rota | Perf | a11y | BP | SEO | FCP | LCP | TBT | CLS | Peso total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 89 | 100 | 96 | 100 | 781 ms | 2,1 s | 0 ms | 0,000 | 1691 KiB |
| `/en` | 89 | 100 | 96 | 100 | 783 ms | 2,1 s | 0 ms | 0,000 | 1691 KiB |
| `/about` | 100 | 100 | 96 | 100 | 467 ms | 750 ms | 0 ms | 0,000 | 273 KiB |
| `/trabalhos` | 100 | 100 | 96 | 100 | 487 ms | 605 ms | 0 ms | 0,000 | 274 KiB |
| `/branding` | 100 | 100 | 96 | 100 | 453 ms | 556 ms | 0 ms | 0,000 | 274 KiB |
| `/colagens` | 99 | 100 | 96 | 100 | 543 ms | 753 ms | 0 ms | 0,000 | 341 KiB |
| `/archive` | 97 | 100 | 96 | 100 | 688 ms | 1,3 s | 0 ms | 0,000 | 453 KiB |
| `/contato` | 100 | 100 | 96 | 100 | 473 ms | 603 ms | 0 ms | 0,000 | 265 KiB |
| `/showcase/leticia-piercer` | 99 | 100 | 96 | 100 | 608 ms | 920 ms | 0 ms | 0,000 | 358 KiB |

| Rota | TTFB | JS antes do `load` | Pedidos de JS (antes do `load` / total) | Árvore de dependências (nós / profundidade / fim) |
| :--- | ---: | ---: | ---: | ---: |
| `/` | 11 ms | 212 KiB | 31 / 39 | 43 / 5 / 751 ms |
| `/en` | 12 ms | 212 KiB | 31 / 39 | 43 / 5 / 623 ms |
| `/about` | 9 ms | 146 KiB | 20 / 23 | 27 / 5 / 290 ms |
| `/trabalhos` | 11 ms | 148 KiB | 21 / 24 | 27 / 5 / 295 ms |
| `/branding` | 11 ms | 148 KiB | 21 / 24 | 27 / 5 / 284 ms |
| `/colagens` | 11 ms | 163 KiB | 24 / 27 | 31 / 5 / 367 ms |
| `/archive` | 11 ms | 230 KiB | 25 / 28 | 32 / 5 / 554 ms |
| `/contato` | 10 ms | 146 KiB | 20 / 23 | 26 / 5 / 275 ms |
| `/showcase/leticia-piercer` | 12 ms | 232 KiB | 25 / 28 | 32 / 5 / 453 ms |

## Home no celular: maiores custos

CPU (`bootup-time`, execução representativa 3):

1. `Unattributable`: 1,4 s (script 397 ms)
2. `/`: 614 ms (script 58 ms)
3. `/_astro/gsap.BX185S3i.js`: 357 ms (script 60 ms)
4. `/_astro/home-fit.CStGMr5K.js`: 157 ms (script 86 ms)
5. `/_astro/halo-title.Aj5d8qkj.js`: 122 ms (script 58 ms)

Bytes (`total-byte-weight`):

1. `/images/flores.webp`: 1060 KiB
2. `/_astro/src.Dg8QDqh-.js`: 96 KiB
3. `/_astro/gsap.BX185S3i.js`: 69 KiB
4. `/`: 62 KiB
5. `/_astro/Home.astro_astro_type_script_index_0_lang.BBLmVHFs.js`: 43 KiB

JSON completo ao lado: `docs/performance/lighthouse-baseline.json` (todas as execuções, a mediana e os detalhes da execução representativa).

<!-- notas: o audit:lighthouse preserva daqui para baixo -->

## Notas da análise de 21/11/2026 (#551)

### Como foi medido e limites

- Build de produção local do lote `lote/2026-11-19` no commit `9ee0109` (contém a `main` `9562ef7`, com as #545, #546, #547, #548 e #550): `PUBLIC_MEDIA_MANIFEST_BASE=http://localhost:4399/catalogs npm run build:web` e `astro preview --port 4331`, com o servidor do banco de fixture dos E2E (`apps/web/tests/e2e/fixtures/catalog-server.mjs`). Chrome 158 headless, perfil limpo, sem extensões. Comando: `LIGHTHOUSE_URL=http://localhost:4331 LIGHTHOUSE_BLOCK='*r2.dev*' npm run audit:lighthouse -w @gabi/web` (o passo a passo está no cabeçalho de `apps/web/scripts/lighthouse-baseline.js`). O JSON guarda só o caminho das URLs do site (host e caminho das de outra origem, sem query). Máquina livre (4 núcleos, `benchmarkIndex` 1860 a 2057).
- **Banco de fixture, não o da produção.** A produção fica atrás do Access até o lançamento (#97): sem PageSpeed, CrUX nem RUM. O texto e a ordem vêm de `packages/catalog/db/`.
- **Mídia do R2 bloqueada** (`*r2.dev*`): a medição não sai da máquina. Na Home isso não muda nada (ela não pede mídia do R2 na carga). Em `/trabalhos`, `/branding`, `/colagens`, `/archive` e no case, as mídias de conteúdo não descem (94 pedidos bloqueados no Acervo, 8 no case): o LCP dessas rotas passa a ser a flor do menu e o peso total não conta a mídia. Os números delas são **otimistas** e não servem para comparar com medições com o R2.
- **Sem compressão no preview local:** HTML, JS e CSS saem sem gzip/brotli (`transferSize` ≈ `resourceSize`). O peso total e o "JS antes do `load`" são, portanto, bytes **descompactados**; na produção a Cloudflare comprime o texto. O FCP/LCP simulado do celular sai um pouco pior que o da produção por isso.
- **BP 92/96 em todas as rotas:** o `errors-in-console` reprova por causa do ambiente. O fixture não tem `music.manifest.json`, e o 404 sem CORS do servidor de fixture vira erro de console (foi o único erro nas execuções avulsas inspecionadas da Home, de `/about`, de `/archive` e do case). Os pedidos bloqueados ao `r2.dev` também podem virar erro de console, conforme a página trate a falha. Não é defeito do site. Na Home do celular, o `image-size-responsive` também reprova (ver abaixo).
- TTFB local (9 a 15 ms) não diz nada sobre a produção: o TTFB real e o cache do HTML dependem do domínio próprio (#97).

### Meta M5-02 (laboratório, mediana)

| | Celular | Desktop |
| :--- | :--- | :--- |
| Performance ≥ 90 | atingida em `/about`, `/trabalhos`, `/branding`, `/colagens`, `/archive`, `/contato`; **não** na Home (`/` 87, `/en` 80) nem no case (89) | atingida em todas, menos a Home (`/` e `/en` 89) |
| LCP < 2,5 s | atingida em `/about`, `/trabalhos`, `/branding`, `/contato`; **não** na Home (3,5 s; `/en` 4,6 s), `/colagens` (3,1 s), `/archive` (3,3 s), case (3,7 s) | atingida em todas |
| CLS < 0,1 | atingida em todas (0) | atingida em todas (0) |
| TBT (no lugar do INP) | 0 a 75 ms em todas | 0 em todas |
| SEO 100 | atingida em todas | atingida em todas |

Lembrando o limite acima: nas rotas com mídia do R2, o LCP com a mídia de verdade tende a ser maior.

### Comparação com o perfil de 18/11/2026

O perfil de 18/11 (commit `6b965bc`) rodou com `benchmarkIndex` 312, agora foi ~2000. Não só a CPU: o Performance, o TBT e o LCP de 18/11 também estavam inflados pela máquina carregada, então a distância entre as duas colunas exagera o ganho do pacote. A referência justa é a das medições antes/depois na mesma máquina, nos comentários das PRs: #545, Home no celular, Performance 56–69 → 73–74 e TBT 373–684 → 14–28 ms; #546, LCP 5,1–6,6 → 5,0–5,1 s; #550, Performance 78 → 80–81, LCP ~5,0 → ~4,6 s, TBT 34,5 → 24,5 ms e JS antes do `load` 280 → 201 KB. Essas máquinas não registraram o `benchmarkIndex`, então o 87 de hoje também não se compara um a um com o 80–81 da #550.

"Execução avulsa" abaixo é uma execução isolada do mesmo build (21/11, fora das 3 do JSON), usada só para detalhes que o JSON não guarda.

| Home, celular | 18/11 | 21/11 (`9ee0109`) |
| :--- | :--- | :--- |
| Performance | 39 a 44 | 87 (79 a 89) |
| TBT | 10 a 13 s | 49 ms (45 a 73) |
| `bootup-time` | 11,5 s | 0,8 s |
| Trabalho da main thread | 23,4 s | 3,1 s |
| Script da flor (`gif-playback`) | 10,7 s (46% da main thread) | 97 ms (execução avulsa) |
| ClientRouter / GSAP (`bootup-time`) | 2,5 s / 2,1 s | ClientRouter 151 ms (execução avulsa); GSAP 357 ms (JSON, execução representativa) e 410 ms (execução avulsa) |
| LCP | 5,1 a 6,6 s (build local, antes da #546) | 3,5 s (3,3 a 4,7) |
| CLS | 0 | 0 |
| SEO | 92 (todas as rotas) | 100 (todas as rotas) |
| Acessibilidade | 100 (build local, #548) | 100 (todas as rotas) |
| Pedidos de JS | 33 | 39 (31 antes do `load`) |
| JS antes do `load` (descompactado) | ~280 KB (antes da #550) | 212 KiB |
| `unused-javascript` | ~91 KiB | 106 KiB (execução avulsa) |
| `render-blocking` | ~220 ms | 180 ms (execução avulsa) |
| Long tasks | 20 | 6 (execução avulsa) |
| `image-delivery-insight` | ~330 KB evitáveis | passa |
| Cache de `/images` e `/fonts` | `max-age=0` (produção) | `max-age=86400, stale-while-revalidate=604800` (`_headers`; o `cache-insight` ainda acusa 69 KiB por ser menos de 1 ano) |

### Home no celular: o que sobra

CPU: o maior bloco é `Unattributable` (1,4 s, trabalho do navegador sem script dono: estilo, layout e pintura das peças animadas) e o próprio documento (614 ms, quase todo estilo e layout: "Style & Layout" soma 529 ms na main thread). Dos scripts, o GSAP (357 ms, baixado no ocioso pelo `tilt-on-scroll`) é o maior, seguido de `home-fit` (157 ms, com a única long task de script depois do `load`, 126 ms, e o reflow forçado de 120 ms) e `halo-title` (122 ms).

Bytes: o `flores.webp` animado da #545 (1060 KiB, sem perda) sozinho é 64% do peso da Home e ficou maior que o GIF que substituiu (760 KB). Depois vêm o barrel do `@gabi/catalog` (`src.*.js`, 96 KiB, 76% sem uso, puxado pelo `i18n` do NavMenu: #561), o GSAP (69 KiB, metade sem uso), o HTML (62 KiB) e o script da Home (43 KiB).

LCP: o elemento é o poster da flor (`flores-poster-420.webp`), que sai com `loading="lazy"` e sem `fetchpriority="high"` (`lcp-discovery-insight` reprova). O FCP de 2,5 s vem do CSS bloqueante (dois arquivos de ~35 KiB, ~70% sem uso na Home, 180 ms estimados).

BP 92: além do fixture, o `image-size-responsive` acusa as peças `estrelinha`, `chaveiro` e os rótulos. É provável falso positivo: o Lighthouse mede a caixa antes da escala do `home-fit` (586 px), e na tela do celular a peça ocupa ~106 px.

### `network-dependency-tree` (item que a #550 passou para cá)

Home no celular (JSON): 43 nós, profundidade 5 contando o documento (o 5º nível é o `music.manifest.json`), cadeia mais longa terminando em 656 ms (mediana das 3 execuções: 587, 656 e 689 ms). Na execução avulsa, 39 dos 43 nós são JS, o JS vai até 3 níveis abaixo do documento e a cadeia mais longa é `MusicPlayer` → `defer-effect` → `music-player` → `music.manifest.json` (630 ms). É o mesmo resultado do "depois" da #550 (39 nós de JS, profundidade 4 contando o documento): a métrica **não** melhorou, porque conta os `import()` feitos no ocioso, depois do `load`. O ganho da #550 aparece no JS antes do `load` (212 KiB descompactados, contra ~280 KB antes da #550). O item continua aberto como lacuna.
