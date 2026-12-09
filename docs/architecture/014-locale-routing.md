# ADR 014: rotas por idioma, redirect da primeira visita e seletor PT/EN

**Status:** aceita (22/10/2026) · Issues: #70 (esta decisão), #33 (épico PT/EN), #71 / ADR 013 (campos bilíngues no banco), #72 (admin) · Relacionadas: ADR 011 (SSR na borda), ADR 002 (componentes persistidos)

## Contexto

O site passa a ser PT/EN (#33), com decisões já tomadas: PT sem prefixo, EN em `/en` com os **mesmos slugs**; a primeira visita segue o idioma do navegador; a escolha manual no seletor é lembrada e prevalece; "Archive" e "Branding" não traduzem. O conteúdo do banco já é bilíngue (ADR 013) e as páginas são renderizadas por requisição no Worker (ADR 011).

Restrições:

1. **Sem piscar.** O redirect por idioma não pode mostrar a página PT antes da EN.
2. **Componentes persistidos** (`NavMenu`, `ReturnButton`, a casinha `HomeButton` da #707, `MusicPlayer`, com `transition:persist`) são renderizados uma vez e sobrevivem à navegação do `ClientRouter`: os textos deles ficam no idioma do primeiro carregamento.
3. Um link compartilhado para `/en/…` deve abrir em inglês para qualquer pessoa.

## Opções consideradas

- **Redirect no cliente** (`navigator.language` num script inline): pisca a página PT e não funciona sem JavaScript. Descartado pela restrição 1.
- **Redirect no servidor, no middleware** (escolhida): o Worker já atende toda requisição (ADR 011); o `Accept-Language` e o cookie chegam ali antes de qualquer renderização.
- **Troca de idioma pelo `ClientRouter`**: exigiria re-renderizar no cliente menu, "voltar" e música, ou trocar os nomes de `transition:persist` por idioma e religar os scripts que rodam uma vez. Muito código para uma ação rara.
- **Troca de idioma com recarga completa** (escolhida): o seletor usa `data-astro-reload`; tudo, inclusive os persistidos, volta já no idioma novo.

## Decisão

- **i18n do Astro** em `apps/web/astro.config.mjs`: `defaultLocale: 'pt'`, `locales: ['pt', 'en']`, `prefixDefaultLocale: false`. As páginas EN ficam em `src/pages/en/` e importam a página PT (`import Page from '../about.astro'`); o idioma vem da URL. Antes, fazem as mesmas leituras do banco da página PT, que nelas roda como componente (*atualização 06/12/2026, #742*, ADR 011). O case (`en/showcase/[slug].astro`) é uma cópia, porque `Astro.rewrite('/404')` só funciona na própria página.
- **Idioma da requisição:** o middleware grava `Astro.locals.locale` a partir do prefixo da URL pedida (`originPathname`), então a 404 de um `/en/…` também sai em inglês.
- **Redirect (middleware, 302):** só para páginas **sem prefixo** e `GET`/`HEAD`. Vai para `/en/…` (mesmo caminho e query) quando o cookie `gabi-locale` é `en`, ou, sem cookie, quando a língua de maior peso no `Accept-Language` não é português. Sem `Accept-Language` (buscadores) fica em PT. Uma URL `/en/…` nunca é redirecionada de volta. O redirect leva `Vary: Accept-Language, Cookie` e `cache-control: private, no-store`; as respostas PT sem prefixo levam o mesmo `Vary` e `cache-control: private` (quando a página não define outro), para nenhum cache compartilhado servir PT a quem seria redirecionado.
- **Navegação do `ClientRouter` que cruza idioma** (Voltar até antes de uma troca, link entre idiomas) é cancelada em `astro:before-preparation` e refeita como carga completa.
- **Escolha manual:** o seletor (`ui/LocaleSwitch`, no canto do "voltar", dentro do wrapper persistido) grava `gabi-locale` (1 ano, `SameSite=Lax`) e navega com recarga para a mesma página no outro idioma. Os hrefs dele acompanham a rota a cada `astro:page-load`. O nome acessível do link sai do conteúdo e começa pela sigla visível do idioma atual, com o destino depois ("pt, mudar para English", texto em `i18n.ts`, #584, WCAG 2.5.3); só muda com o idioma, e a troca recarrega a página, então o nó persistido não precisa de atualização em runtime. O tooltip com o nome do destino (#539) fica em portadores `aria-hidden` (em volta do globo e numa capa vazia sobre a sigla), nunca no `<a>`, para não virar descrição. **Limitação conhecida e aceita:** no hover e no foco o texto visível vira a sigla do destino ("en"), e o nome não a contém; o rótulo em repouso está no nome, e qualquer correção barata duplicaria a sigla no leitor.
- **Strings de UI** num dicionário só, `apps/web/src/lib/i18n.ts` (`ui(locale)`), junto dos helpers de caminho (`localizePath`, `stripLocale`, `isHomePath`). Textos que scripts trocam em runtime ("salvar imagem") vêm do SSR em `data-label-*`; a música não troca texto desde a #559 (nome fixo, estado no `aria-pressed`).
- **Caminhos sem idioma** (*Atualização 18/11/2026, #547*): `isLocaleNeutralPath` (`apps/web/src/lib/i18n.ts`) cobre `/_…`, `/robots.txt` e `/sitemap.xml`, que não são redirecionados para `/en` nem levam o `Vary: Accept-Language, Cookie`; o `/robots.txt` e o `/sitemap.xml` respondem com cache público (`public, max-age=3600`).
- **SEO:** `<html lang>` (`pt-BR` / `en`), canonical na URL do idioma da página, `hreflang` `pt`, `en` e `x-default` (a URL sem prefixo, que decide pelo navegador), `og:locale` + `og:locale:alternate`. A 404 sai com `noindex` e sem alternates.

## Consequências

- Rotas novas precisam do par em `src/pages/en/` (um arquivo de 5 linhas).
- Código de cliente que compara caminhos usa `stripLocale` / `isHomePath`, não `pathname === '/'`.
- Trocar de idioma reinicia a música (recarga). Navegar dentro do mesmo idioma continua sem recarga.
- Os E2E rodam com `locale: 'pt-BR'` no Playwright (o padrão en-US cairia no redirect); `i18n.spec.ts` cobre o EN e o redirect.
- Os textos EN do dicionário são rascunhos; a revisão da Gabi entra pela #73.
