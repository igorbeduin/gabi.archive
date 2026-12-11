# ADR 011: SSR na borda lendo o banco do R2

**Status:** aceita (20/10/2026) · Issues: #67, #48 · Substitui: a leitura do banco no build do ADR 010 e o raciocínio do #42 · Atualiza: ADR 005 (content collection do Showcase)

## Contexto

Hoje o portfólio é SSG: o build lê o banco (`catalogs/*.json`, ADR 010) e grava títulos, ordem e URLs de mídia no HTML. Consequências que apareceram em 20/10/2026:

- Uma edição no admin só aparece no site depois de um rebuild do Pages (visto ao trocar o título da primeira peça do Acervo).
- O admin não pode apagar mídia substituída ou removida, porque o site no ar ainda aponta para ela (#42, #60).
- O build caía em silêncio no mirror local quando o R2 falhava (#48): 9 dos 12 documentos chegaram a ser servidos do git.

Decisões já tomadas: o **R2 é a única fonte** de mídia de conteúdo e do banco (#48), o **admin é dono do ciclo de vida das mídias** (#60), e o site lê o banco em runtime. Entre ler no navegador e renderizar no servidor, ficou o **servidor**: prévias sociais (WhatsApp, Instagram, LinkedIn) não executam JS, e o i18n (#33) precisa de `<html lang>`, `hreflang`, canonical e redirect por `Accept-Language` no HTML. SSG + rebuild a cada save fica como comparação na #69.

## Decisão

### 1. Astro com `@astrojs/cloudflare` num **Worker**, páginas renderizadas por requisição

- Adapter `@astrojs/cloudflare` (v14, exige `astro ^7.4` e `wrangler ^4.125`; sobem as duas). **O adapter não publica mais no Cloudflare Pages**, só em Workers com assets estáticos. O site sai do projeto Pages `gabi-archive` e vira o Worker **`gabi-archive`**, em `https://gabi-archive.beduinigor.workers.dev` (domínio próprio fica para a #49).
- Deploy pelo GitHub Actions, como o admin (#64): job no CI, só depois de `quality` e `e2e`, com `wrangler deploy`. O projeto Pages antigo sai do ar depois da troca. O admin continua no Pages (não usa o adapter).
  > **Atualizado pelo [ADR 018](./018-ambiente-beta-e-promocao.md) (17/11/2026):** o CI passa a enviar ao beta (`wrangler versions upload --preview-alias beta`), e a produção só muda por promoção do dono (`wrangler versions deploy <id>@100%`).
- Consequências fora do repo: o app do Access do site passa a cobrir o hostname do Worker; o `PUBLIC_SITE_ORIGIN` do admin muda.
- **Todas as páginas são SSR**, inclusive a Home e a 404: o `Layout` lê `site.json` (título, descrição, SEO) em toda página, então pré-renderizar qualquer uma voltaria a congelar o `site.json` no build.
- Assets da interface (`public/`: ícones, fontes, GIFs da Home, favicons) e o JS/CSS do Astro continuam estáticos, servidos pelos assets do Worker sem executar código.

### 2. O banco é lido pelo binding do R2

- O Worker ganha o binding `R2_BUCKET` → `gabi-archive-media` (`apps/web/wrangler.jsonc`), lido com `import { env } from 'cloudflare:workers'`.
- `@gabi/catalog` passa a ler documentos por uma interface `DbReader` (`get(path) → JSON | null`), com duas implementações: **binding** (Worker em produção) e **HTTP** na URL pública do R2 (dev, E2E, CLIs).
- Sem fallback local: o modo `auto`/`local`, o `dbDir()` e a leitura de `packages/catalog/db` saem do caminho do site (#48). `node:fs`/`node:path` deixam de existir no código que roda no Worker.
- **Cache por requisição, não por módulo.** O `Map` de documentos do `db-client` hoje vive no módulo; num Worker o isolate sobrevive entre requisições e serviria dados velhos para sempre. O memo passa a viver em `Astro.locals` (uma leitura de cada documento por requisição, mesmo quando mais de um frontmatter pede o mesmo documento, como as páginas de `pages/en/` e a página PT que elas importam).
- **Leituras do banco só no frontmatter da página** (*Atualização 06/12/2026, #742*). `Astro.locals.db.*` fica em `apps/web/src/pages/`, e os dados descem por prop: o `Layout` recebe `site`, e os componentes de `pages-content/` recebem o documento ou o manifesto. Motivo: o Astro manda a resposta em streaming, e só o frontmatter da página roda com certeza antes do primeiro byte. Uma leitura feita num componente roda depois de o 200 ter saído, e se falhar (R2 fora do ar, documento ausente ou inválido) o visitante recebe o HTML cortado no meio, não o 503 da seção 5. As páginas de `pages/en/` fazem antes as mesmas leituras da página PT que importam, que roda nelas como componente; a página PT pega o resultado do memo. Guardas: `apps/web/tests/unit/page-db-reads.test.ts` e `apps/web/tests/e2e/db-invalid-pages.spec.ts`.

### 3. Cache

- Em `*.workers.dev` a Cache API não funciona (só em domínio próprio). Até a #49, **cada página lê o R2 pelo binding na requisição**: são 2 a 4 leituras de documentos JSON pequenos por página (o plano Free do R2 cobre 10 milhões de leituras por mês). Uma edição no admin aparece **na próxima visita**.
- Com domínio próprio, o middleware passa a guardar o HTML na Cache API por 60 s (`Cache-Control: public, max-age=0, s-maxage=60`), sem mudar mais nada.

### 4. Showcase sem content collection

- `getStaticPaths` + `getCollection('showcase')` saem. `/showcase/[slug]` lê `db.json` e `showcase/<slug>.json` na requisição.
- **Só vira página o slug listado** em `db.json.projects` (como o reindex já garante): documento órfão ou slug inexistente → **404 real** (status 404, página `404.astro`).
- O contrato do case (ADR 005) não muda; o schema passa a ser o `ShowcaseCaseSchema` do `@gabi/catalog` em vez do schema duplicado em `content.config.ts`.

### 5. Erros

- R2 indisponível ou documento inválido → **503** com uma página curta de "volte em instantes", nunca conteúdo do mirror. O cache não guarda erro.
- Catálogo vazio (ex.: `music`) continua não sendo erro: quem consome decide (o player some).

### 6. Desenvolvimento e testes

- Sem binding (dev, E2E), o mesmo código lê o **bucket real pela URL pública** do R2 (só leitura), exatamente como o build SSG fazia; com binding (produção), pelo binding. As duas fontes são o R2; não existe leitura local.
- E2E sobem o build com `astro preview` (que roda o Worker no workerd) e continuam usando o conteúdo real do bucket, como hoje. Semear um R2 local a partir de fixtures fica para depois.
- O mirror `packages/catalog/db/` deixa de ser lido pelo site e pelo admin; continua como fixture dos mocks do E2E do admin e dos CLIs até a #46.
- E2E novos: slug inexistente → 404 real.

## Consequências

- Edições do admin chegam ao site na próxima visita, sem deploy; isso destrava a #60 (o admin pode apagar bytes), a #50 (topologia) e o i18n (#33/#70).
- O site deixa de ser 100% estático: cada página vista é uma requisição ao Worker (plano Free: 100 mil/dia, folgado para um portfólio); assets estáticos não contam. Cold start de Worker é de poucos ms.
- A URL muda de `gabi-archive.pages.dev` para `gabi-archive.beduinigor.workers.dev` até existir domínio próprio.
  > **Atualizado pelo [ADR 020](./020-conta-e-dominio-da-gabi.md) (11/12/2026):** o domínio próprio é `s2gabbriela.com`, na conta da Gabi, e o endereço antigo responde 301 para ele (#682).
- Prévias sociais e SEO continuam com HTML completo.
- O mirror deixa de ser lido por build, admin e CLIs de leitura; o ingest passa a partir do estado do R2 (#46).
- O deploy hook / rebuild manual deixa de ser necessário para conteúdo; continua só para código.

## Adendo (11/11/2026, #82)

O projeto Pages antigo ficou no ar com o último build SSG até 11/11/2026, como referência da #69, e foi apagado. Para testar uma versão estática de novo: [`docs/deploy/site-estatico-pages.md`](../deploy/site-estatico-pages.md) (configuração do Pages, tag `ssg-pages-final`, o que no SSR atual precisa de outra solução no estático).

## Fora de escopo

- Domínio próprio e, com ele, o cache de HTML na borda (#49).
- Mídias continuam saindo pelo `r2.dev` público; só os documentos passam pelo binding.

---

**Nota de estado (#191, 04/11/2026):** os E2E do site não leem mais o bucket. O passo `E2E build do site` do CI aponta `PUBLIC_MEDIA_MANIFEST_BASE` para o mirror do git (`packages/catalog/db/`, servido em `localhost:4399`), e a mídia do `r2.dev` é respondida com arquivos locais (`apps/web/tests/e2e/fixtures/test.ts`). Só as specs `@r2-media` e o smoke `@r2-db` usam o bucket real. O `scripts/ci/e2e-db.test.mjs` impede que esse build vá para o deploy. Em produção nada muda: o site lê pelo binding, e sem binding (`npm run dev`, `build` + `preview`) pela URL pública.
