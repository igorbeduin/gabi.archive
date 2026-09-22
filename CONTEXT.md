# CONTEXT — gabi.archive

Documento de domínio. Termos daqui são os termos oficiais em issues, PRs, código e ADRs. Não inventar sinônimos para estes conceitos.

## Produto

Portfólio digital da Gabi, designer gráfica e artista multimídia. Dois apps no mesmo git:

- `apps/web` — site público, SSG no Cloudflare Pages (`gabi-archive`)
- `apps/admin` — painel de mídia, outro projeto Pages (`gabi-archive-admin`), atrás de Cloudflare Access + Google

O site público **não** serve `/admin`.

O traço definidor é a **viewport travada**: em quase todas as telas não há rolagem nativa. O **Showcase** avança entre blocos de mídia com o `Observer` do GSAP. O **Archive** rola na horizontal. Com `prefers-reduced-motion`, o Showcase cai em rolagem nativa vertical.

## Glossário

- **Case / Project**: cada trabalho de design da Gabi. No código: variáveis `project`, componente `ProjectCard`.
- **Showcase (Trabalho de Destaque)**: detalhe imersivo de um Case — cada mídia é uma seção de viewport navegada por Observer (rolagem nativa só com reduced-motion). Código: `ShowcaseLayout`, rota `/showcase/[slug]`. Conteúdo: `apps/web/src/content/showcase/*.json`.
- **Archive (Acervo)**: galeria de experimentos e artes menores, scroll horizontal finito. Código: `ArchiveGallery`, `ArchiveItem`.
- **Directory (Diretório)**: nome genérico das listagens de Cases — **Branding** e **Trabalhos Selecionados**. Mesma mecânica de hover; Branding alinhado à direita (sufixo `.01`); Trabalhos à esquerda (prefixo `01.`). Classe CSS `.directory`.
- **Branding**: diretório de identidade visual. Também `category: 'branding'`.
- **Trabalhos (Trabalhos Selecionados)**: demais projetos de destaque. Também `category: 'trabalhos'`.
- **Floating Nav / NavMenu**: menu flutuante (ícone de flor). Código: `NavMenu`, `NavDrawer`. O `NavDrawer` **não** é uma gaveta: é uma barra horizontal de cinco rótulos à direita da flor.
- **Dynamic Title**: primeira letra em fonte pixelada, restante na fonte base. Código: `DynamicTitle`.
- **Background Player**: camada de mídia em tela cheia no hover. Código: `GlobalBackgroundVideo` / `GlobalBackgroundMedia`. O nome diz "video", mas o meio atual é GIF em `<img>`. Ver ADR 007.
- **Hover Area / Trigger**: textos que ativam o Background Player. Código: `VideoHoverTrigger`. Nome histórico da PoC: `VideoHoverArea` (não existe mais).
- **Viewport travado**: `100vw` × `100dvh` com `overflow: hidden`, no `Layout.astro`. Usa `dvh`, não `vh`.
- **Catalog (Catálogo)**: manifesto versionado de uma listagem (Acervo ou Diretório). Metadados + ordem; não contém bytes de imagem. ADR 008.
- **Manifest (Manifesto)**: JSON em `packages/catalog/db/*.manifest.json` com `version`, `order: string[]` e `items`.
- **Storage key**: id de objeto no storage (path R2), ex. `archive/projetopessoal-camisetacavalo.png`. Páginas não hardcodam a URL final.
- **Media base URL**: prefixo `PUBLIC_MEDIA_BASE_URL`. Vazio na simulação ⇒ URLs site-relative sob `/images/…`.

## Fora deste arquivo

- Como achar trabalho: `docs/agents/issue-tracker.md`
- Porquês técnicos: `docs/architecture/`
- História do roadmap antigo: `docs/history/milestones-archive.md`
