# O site estático (SSG no Cloudflare Pages): referência

**Estado:** arquivado em 11/11/2026 (#82). O site é SSR na borda, no Worker `gabi-archive` ([ADR 011](../architecture/011-ssr-edge-r2-runtime.md)). Este documento guarda o que é preciso para medir ou testar de novo uma versão **puramente estática**, como a comparação SSR × SSG da #69.

## O que foi guardado

| O quê | Onde |
| :--- | :--- |
| Código do último site SSG | Tag git **`ssg-pages-final`** → `ab29391` (20/10/2026, "rotas de mídia só com prefixos de mídia…", #78). É o commit do último deploy que o Pages servia (deploy `4c24123a`, publicado por API em 21/10/2026 01:36 UTC, 20/10 22:36 em Brasília). O commit seguinte, `4f7f5eb` (#79), trocou o site para o Worker. |
| O que o Pages servia | Release **`ssg-pages-final`** do GitHub, anexo `pages-live-snapshot.json.gz`: HTML das 13 rotas, JS/CSS, hash SHA-256 e tamanho de cada arquivo, e os headers da `/`, capturados em 11/11/2026 às 19:58 UTC (16:58 em Brasília) pelo navegador, atrás do Access, antes da remoção |
| Build reproduzido | Mesma release, anexo `ssg-dist-rebuild.tar.gz`: `apps/web/dist` recompilado da tag em 11/11/2026 (ver "Reconstruir a versão antiga") |
| Achados da migração e o plano de medição | Issue #69 (corpo e comentário de 21/10/2026) |
| Por que saiu do SSG | [ADR 011](../architecture/011-ssr-edge-r2-runtime.md), seção "Contexto" |

## Como funcionava

```mermaid
flowchart LR
  push["push na main"] -->|"Git connect do Pages"| build["build no Pages<br/>npm run pages:build"]
  build -->|"lê catalogs/*.json<br/>pela URL pública do R2"| r2[("R2 gabi-archive-media")]
  build --> dist["apps/web/dist<br/>HTML pronto"]
  dist --> cdn["gabi-archive.pages.dev<br/>atrás do Access"]
  admin["admin salva no R2"] -.->|"sem hook: rebuild manual"| build
  cdn -->|"mídia pelo r2.dev"| r2
```

- **Astro SSG**, sem adapter e sem Functions (o gate de senha em Functions saiu no #43). Todo conteúdo (títulos, ordem, URLs de mídia, `site.json`) era lido do R2 **no build** e gravado no HTML.
- **Showcase** por content collection + `getStaticPaths` (ADR 005): uma página por case existente no build.
- **Idioma:** só PT. O i18n (#33/#70, ADR 014) veio depois, já no SSR.
- **Uma edição no admin só aparecia depois de um rebuild.** Em 20/10/2026 o rebuild foi disparado à mão pela API (`POST /accounts/:id/pages/projects/gabi-archive/deployments` com `branch=main`) e levou alguns minutos.

### Configuração do projeto Pages `gabi-archive` (lida pela API em 11/11/2026)

| Campo | Valor |
| :--- | :--- |
| Criado em | 08/08/2026 |
| Origem | GitHub `igorbeduin/gabi.archive`, branch de produção `main`, deploys de produção ligados. Previews em 11/11/2026: `none`; até cerca de 21/10/2026 cada push de branch gerava um preview `<id>.gabi-archive.pages.dev` |
| Build | `npm run pages:build` (na tag: `npm run build -w @gabi/web` = `astro build`), saída `apps/web/dist`, raiz do repo, build cache ligado, imagem de build v3 |
| Variáveis de produção | nenhuma |
| Variáveis de preview | `NODE_VERSION=22.12.0`, `PUBLIC_MEDIA_BASE_URL=https://media.s2gabbriela.com` |
| Bindings | nenhum |
| Access | `gabi-archive.pages.dev` e `*.gabi-archive.pages.dev` como destinos do app `gabi-archive`, até 11/11/2026 às 21:08 UTC (#82) |

## Reconstruir a versão antiga

Serve para ver ou medir exatamente o site de 20/10/2026.

```bash
git -C ~/Coding/gabi.archive worktree add --detach ~/Coding/gabi.archive-ssg ssg-pages-final
cd ~/Coding/gabi.archive-ssg
npm ci --ignore-scripts
GABI_DB_SOURCE=local PUBLIC_MEDIA_BASE_URL=https://media.s2gabbriela.com npm run pages:build
# saída: apps/web/dist (14 páginas)
```

- **`GABI_DB_SOURCE=local` é obrigatório.** Ele lê o mirror do git da tag (`packages/catalog/db`). Lendo o R2 atual o build falha: o `site.json` ficou bilíngue (ADR 013) e o schema da tag espera texto (`about.footer.role`).
- **`--ignore-scripts`:** com Node 24 o `npm ci` trava no `ttf2woff2` compilando código nativo; o fallback em JS do pacote basta. O Pages usava Node 22.12.0.
- Em 11/11/2026 o resultado bateu com o que o Pages servia: JS, CSS, fontes e imagens com hash idêntico. O HTML difere só nos IDs aleatórios dos filtros SVG do `HaloTitle`, que mudam a cada build, e em uns 30 bytes de conteúdo do Acervo (mirror do git × R2 de 20/10). O `robots.txt` servido era o que a Cloudflare injeta, não vem do `dist`.
- Mídias de conteúdo apontam para o `r2.dev`; as que o admin apagou desde então (#60) aparecem quebradas. Para ver o site como era, use o snapshot da release; para medir desempenho, o build reproduzido basta.

## Testar uma versão estática do código atual

É o caso provável da #69: o código de hoje, renderizado no build. O que hoje depende do servidor e precisa de outra solução no estático:

| Hoje (SSR, `apps/web/src/middleware.ts`) | No estático |
| :--- | :--- |
| Banco lido do R2 a cada requisição (binding `R2_BUCKET`) | Lido no build; cada save no admin precisa disparar um rebuild (deploy hook) |
| Redirect PT → EN pela `Accept-Language` e pelo cookie, no servidor, sem piscar (#70, ADR 014) | Redirect no navegador (a página PT pisca) ou uma Function em todas as rotas PT (`localeRedirect` em `apps/web/src/lib/i18n.ts` vale para todas, não só a `/`). Uma Function só na `/` deixa links diretos (`/archive`, `/showcase/x`) em PT |
| `/showcase/[slug]` lê `db.json` na hora; slug fora da lista → 404 real | `getStaticPaths` a partir do banco no build |
| R2 fora → 503 "volte em instantes" | Build falha; o site fica no último build bom |
| 404 no idioma da URL pedida (`context.originPathname`; o showcase EN inexistente faz `Astro.rewrite('/404')`) | Um `404.html` só, em PT; precisa de um `pages/en/404.astro` (o Pages serve o `404.html` mais próximo na árvore; conferir na documentação antes) |
| RUM: rota `/api/rum` e amostragem no HTML (ADR 015, #161) | Precisa de Function ou Worker à parte |
| Métricas de back (#160) | Não existem (não há servidor) |
| Admin apaga mídia que saiu do documento (#60) | O HTML antigo aponta para a mídia apagada até o rebuild terminar: a janela precisa ser medida |
| `Vary: Accept-Language, Cookie` e `cache-control: private` no PT | A CDN cacheia tudo; o idioma não pode depender do header |

Não basta trocar uma opção: o `astro.config.mjs` usa `output: 'server'` com o adapter, e o `middleware.ts` e o `pages/api/rum.ts` importam `env` de `cloudflare:workers`. A versão estática precisa de `output: 'static'` (ou `prerender` por página), de um caminho sem `cloudflare:workers` (banco pelo `httpDbReader` no build, sem métricas nem RUM) e de `getStaticPaths` nas duas rotas `[slug]`, a PT e a EN.

Passos para publicar um teste sem repetir os problemas do Pages antigo:

Quem roda estes passos é o **dono**, com o login do wrangler da máquina dele (`npm run cf:login`). Não se cria token nem workflow novo, e o secret `CLOUDFLARE_API_TOKEN` do GitHub Actions não sai do GitHub: ação na Cloudflare é humana (`AGENTS.md`, "Modo autônomo").

1. Crie um projeto **novo e temporário**, por **Direct Upload** e **sem Git connect**: `wrangler pages project create <nome> --production-branch=main`. O Git connect do projeto antigo gerou um build com falha e um check vermelho "Cloudflare Pages" em todo commit da `main`, por três semanas.
2. Anote o subdomínio que o comando imprimir: pode não ser `<nome>.pages.dev` (com o nome ocupado, a Cloudflare acrescenta um sufixo). Ponha `<subdomínio>.pages.dev` e `*.<subdomínio>.pages.dev` como destinos do app do Access `gabi-archive`.
3. Confira numa aba anônima que `https://<subdomínio>.pages.dev/` pede login (a tela do Access). Só então publique: `wrangler pages deploy dist --project-name=<nome>`. O teste fica atrás do Access, como o beta e as URLs de versão. Não está confirmado como um projeto sem nenhum deploy responde nesse endereço. Se a aba não mostrar o login do Access (uma página da Cloudflare, um erro ou qualquer outra coisa), **não publique**: reconfira os destinos do app do Access do passo 2 (o subdomínio exato que o comando imprimiu e o curinga `*.<subdomínio>.pages.dev`) e repita a conferência. Sem ver o login, não há deploy.
4. Meça (#69) e, ao terminar, **apague o projeto e os destinos do Access**. Uma URL velha no ar já causou um falso alarme de regressão numa revisão gravada (comentário de 06/11/2026 na #82).

## O que foi removido em 11/11/2026 (#82)

- Projeto Pages `gabi-archive` (com o Git connect e todos os deploys) e a URL `gabi-archive.pages.dev`.
- Destinos `gabi-archive.pages.dev` e `*.gabi-archive.pages.dev` do app do Access `gabi-archive`.
- Referências ao Pages antigo nos docs e no VS Code do `apps/web`. As skills do agente, que ficam no hub `sundo` fora deste repositório, mudam no igorbeduin/sundo#10.

Fica com o dono: revogar o acesso do app GitHub "Cloudflare Workers and Pages" ao repositório (#335). Só o Pages antigo usava o app.

O **admin continua no Pages** (`gabi-archive-admin` na conta antiga, `s2gabbriela-admin` na da Gabi desde o ADR 020; Direct Upload, ADR 009); nada disso o afeta.
