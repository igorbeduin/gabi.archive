# CONTEXT — gabi.archive

Documento de domínio. Termos daqui são os termos oficiais em issues, PRs, código e ADRs. Não inventar sinônimos para estes conceitos.

## Produto

Portfólio digital da Gabi, designer gráfica e artista multimídia. Dois apps no mesmo git:

- `apps/web` — site público, renderizado por requisição num **Worker** da Cloudflare (`gabi-archive`, ADR 011)
- `apps/admin` — painel de mídia, projeto Pages separado (`gabi-archive-admin`), atrás do Cloudflare Access

O site público **não** serve `/admin`. Cada app tem um **beta** e uma **produção** (ver "Publicação"). Topologia e deploy: `docs/deploy/README.md`.

O traço definidor é a **viewport travada**: em quase todas as telas não há rolagem nativa da página. O **Showcase** é um contêiner de rolagem vertical nativa e contínua dentro dela (ADR 019). O **Archive** rola na horizontal com o `Observer` do GSAP e, com `prefers-reduced-motion`, cai em rolagem nativa.

## Princípios de conteúdo (decididos em 20/10/2026)

- **O R2 é a única fonte** do banco e da mídia de conteúdo (Acervo, cases, hover, colagens, vídeos, música). Nada de conteúdo é lido do disco (#48).
- **Assets estáticos da interface ficam no build** (`apps/web/public/`: ícones, fontes, flor do menu, GIFs e peças da Home, favicons).
- **O admin é o dono do ciclo de vida das mídias**: o que sai de um documento salvo sai do bucket; o deploy não controla mídia (#60).

## Glossário

### Páginas e listagens

- **Case / Project**: cada trabalho de design da Gabi. No código: `project`, componente `ProjectCard`.
- **Showcase (Trabalho de Destaque)**: detalhe de um Case em rolagem contínua ([ADR 019](./docs/architecture/019-showcase-rolagem-continua.md), #722): as mídias e os blocos de texto ficam numa coluna, na ordem da lista `media`, de ponta a ponta, com o mesmo vão entre itens consecutivos (`$showcase-media-gap`), num contêiner de rolagem nativa (`.showcase-layout`, região nomeada pelo título do case) dentro da viewport travada. Toda mídia tem a largura do contêiner e a altura da própria proporção: nada é cortado, e a mais estreita que a tela é ampliada. No fim da coluna, a navegação para os cases da mesma lista (#724): os nomes da lista de Branding ou de Trabalhos do case, na ordem e com a numeração da lista ("01."), lado a lado; o atual com moldura fina e sem link. Sem GSAP nem script. Código: `pages-content/Showcase/` (`Showcase.astro`, `ShowcaseMedia.astro`, `ShowcaseCaseNav.astro`), rota `/showcase/[slug]`. Conteúdo: documento `catalogs/showcase/<slug>.json` no R2, lido por requisição; só vira página o slug listado no `db.json`.
- **Bloco de texto do case**: item `{ type: 'text', title?, text }` da lista `media` do Showcase, entre as mídias, na ordem da página (#348, [ADR 017](./docs/architecture/017-showcase-text-blocks.md)). Vira um item da coluna do Showcase, com a altura do próprio texto, sobre o fundo da página (ADR 019); a descrição de SEO do case sai da primeira frase do primeiro bloco de texto (`showcaseSeoDescription`, #385), e o `description` do case só vale como plano B, quando não há bloco de texto com texto (o vazio é pulado) e ele não é o texto provisório. Título e texto têm limite por idioma (`SHOWCASE_TEXT_TITLE_MAX_LENGTH`, 120, e `SHOWCASE_TEXT_MAX_LENGTH`, 3000, #369).
- **Archive (Acervo)**: galeria de experimentos e artes menores, scroll horizontal finito. Código: `pages-content/Archive/Archive.astro`, `ui/ArchiveItem`. "Archive" não se traduz.
- **Lightbox do Acervo**: visualização ampliada de uma peça do Acervo ao clicar, com fundo borrado (#32). Desde a #417, em duas colunas: a das imagens (principal e auxiliares, rolando na vertical com a barra rosa) e a caixa rosa da descrição à direita. Código: `ArchiveLightbox` (`pages-content/Archive/components/`).
- **Imagem principal**: a imagem de uma peça do Acervo que aparece na fila e no topo do Lightbox; é o `key` do item no `archive.manifest.json`.
- **Imagens auxiliares**: outras imagens da mesma peça, mostradas só no Lightbox, abaixo da principal e na ordem do catálogo (campo `images` do item, #417). Mesma convenção da principal (key sem extensão, `ext`, `formats`); o alt é o título da peça.
- **Descrição da peça**: texto da peça do Acervo na caixa rosa do Lightbox, junto da data e do título (campo `description`, PT/EN pelo ADR 013, #417). Só texto, com o limite `ARCHIVE_DESCRIPTION_MAX_LENGTH` medido para a caixa não passar da altura visível da coluna das imagens.
- **Ano do case**: campo opcional `year` do item da listagem (`branding.manifest.json` / `trabalhos.manifest.json`), um inteiro de 1900 a 2100, editado no modal do projeto no admin (#721). Case sem ano não mostra nada no lugar. É da listagem, não do Case (`showcase/<slug>.json`); o `db:ingest` mantém o ano salvo.
- **Directory (Diretório)**: nome genérico das listagens de Cases — **Branding** e **Trabalhos Selecionados**. Mesma mecânica de hover. No desktop, as duas listas ficam no canto inferior esquerdo da tela, como no Figma (#719): no Branding, uma coluna alinhada pela direita (sufixo `.01`); no Trabalhos, pela esquerda (prefixo `01.`). Cada case é uma linha da largura toda: o título, o **ano** à direita e uma linha sólida fina separando um case do seguinte (#721), igual nas duas listas e em qualquer largura; no celular e no tablet o ano tem metade da letra do título. Classe CSS `.directory`. Um slug não pode estar nas duas listagens (#61).
- **Branding**: diretório de identidade visual. Também `category: 'branding'`. Não se traduz.
- **Trabalhos (Trabalhos Selecionados)**: demais projetos de destaque. Também `category: 'trabalhos'`.
- **Colagens**: brincadeira de montar colagem em `/colagens`. O visitante arrasta, gira e redimensiona **peças** (`DragComposition` + `RotateComposition` + `ResizeComposition`; não usa `CollageEditable`). O arranjo fica só no navegador (`localStorage` `gabi:colagens:v3`); "recomeçar" volta ao padrão. Palco 16:9 com bandejas nas laterais (desktop; mobile na #105). Catálogo `colagens` no R2 (ADR 010, seção do catálogo `colagens`).
- **Peça (de colagem)**: cada recorte arrastável do `/colagens`, um item do catálogo `colagens` com id estável vindo do nome do arquivo (`colagem7`). O céu (`colagem12`) é uma peça comum, **não** o fundo (decisão de 20/10/2026, ver ADR 010).
- **Prancheta**: folha branca 2:3 no centro do `/colagens`, onde o visitante monta a colagem e que o botão **salvar imagem** exporta como PNG 2000×3000 (folha + alfinete + peças, sem título, recortado na borda; `colagens-export.ts`, #36). Tem o **alfinete-estrela** (decoração fixa, `alfinete-estrela.png`) e o título em três linhas (PT "Faça / Sua / Colagem", #107; EN "Make A Collage"), ambos por baixo das peças e transparentes ao ponteiro. Código: `.colagens__sheet` e `SHEET` / `toSheetCoords` em `colagens-layout.ts` (#35).
- **Bandeja**: cada uma das duas faixas laterais do `/colagens` (0–36 % e 64–100 % do palco) onde as peças começam, fora da prancheta. Disposição inicial em `colagens-layout.ts`, a partir da página 15 da referência (#34).

### Interface compartilhada

- **Menu da Home**: a fileira de seis rótulos com halo no rodapé da Home (About me, Archive, Colagens, Branding, Trabalhos / Selecionados, Contato), numa linha só em qualquer largura. O mesmo vão entre todos os itens, medido entre as tintas: o que havia de "Trabalhos Selecionados" a "Contato" (#709). Código: `HomeNav`, itens em `lib/home-nav.ts`, vão em `lib/home-nav-gap.ts`.
- **Floating Nav / NavMenu**: menu flutuante (ícone de flor, sempre preenchida na cor do menu da página: branca no About, rosa nas outras, #708). Código: `NavMenu`, `NavDrawer`. O `NavDrawer` **não** é uma gaveta: é uma barra horizontal de seis rótulos à direita da flor (About me, Archive, Colagens, Branding, Trabalhos / Selecionados, Contato), em coluna no celular, abaixo da fileira do canto. Sem Home desde a #707: a Home é a **casinha** do canto. O tamanho do menu aberto é um token só (`$nav-drawer-scale`); a flor não muda.
- **Casinha (Home)**: ícone pixel de casinha no canto superior direito, entre o **voltar** e o idioma, que leva à Home; aparece em todas as páginas fora da Home (#707). Código: `HomeButton`.
- **Voltar**: controle do canto superior direito (fora da Home): seta pixel e a palavra com a 1ª letra pixel; em tela estreita, só a seta (#539). Código: `ReturnButton`.
- **Música / Music Player**: alto-falante pixel no fim da fileira do canto (ondas tocando, × pausado, #539), que toca a playlist do site inteiro sem reiniciar ao trocar de rota. Código: `MusicPlayer` (`transition:persist`). Faixas no catálogo `music`, geridas só no admin (`/admin/music`). Sobre mídia de hover escura, segue a cor do voltar (#81).
- **Contato**: a página `/contato`, o card "Let’s talk!" do portfólio (#268) e o único contato do site: o botão flutuante "contato.exe" do canto inferior direito saiu (#540), e nenhum botão ou caixa de contato flutuante volta. Mostra um link para cada contato preenchido, na ordem Instagram pessoal, Instagram do archive (#288), Instagram do estúdio, outros sites e e-mail, cada um só com o nome e uma estrela ("★ Instagram do estúdio", "★ Email"). O nome de cada Instagram e do e-mail é editável no admin, em PT e EN (#714; ex.: o @ no lugar de "Instagram"); vazio, vale o padrão do idioma (`contactPage` de `i18n.ts`), e o EN vazio cai no PT. O admin aceita no máximo 7 links e rótulos de até 12 caracteres (#714). Campo vazio não vira link. O Email não é mais `mailto:` (#713): abre embaixo dele, na página e sem flutuar, a caixinha rosa com o endereço e o botão de copiar. Composição das páginas 16 e 17 do portfólio (#627): preto puro, tudo rosa, título e links girados, os links na **diagonal alternada** (o 1º na posição do "Instagram" do PDF, o último na do "Email", os do meio entre eles, giros alternados com o último sempre −7,5°; com muitos links a diagonal desce e depois a letra diminui, até 70 %), branco no hover e no foco; a flor do menu é a rosa preenchida, com a letra preta (#708). No celular, título em cima e links em zigue-zague; no celular deitado, título embaixo à esquerda e os links em zigue-zague à direita. Rótulo longo do admin tem a letra diminuída até caber (`labelFit`). Código: `Contato.astro`, `contactLinks` (`lib/contact.ts`) e `contactLinksLayout` (`lib/contact-layout.ts`, que só recebe a quantidade); dados em `site.json` → `contact`, editados em `/admin/site`.
- **Dynamic Title**: primeira letra em fonte pixelada, restante na fonte base. Código: `DynamicTitle`.
- **Background Player**: camada de mídia em tela cheia no hover das listagens. Código: `GlobalBackgroundMedia` (persistido como `global-video-player`). O meio atual é imagem/GIF em `<img>`. Ver ADR 007.
- **Hover Area / Trigger**: textos que ativam o Background Player. Código: `VideoHoverTrigger`.
- **Brilhinhos**: as estrelinhas que saem do cursor (rastro, em todas as rotas) e do scroll da Home (balanço do chaveiro e giro da estrelinha). Desde a #701, todas são estrelas de quatro pontas no rosa do conjunto (`$color-bg-pink`), devagar e em pouca quantidade; com `prefers-reduced-motion`, não aparecem. Código: `PixelTrailLayer` (camada global persistida) e `lib/pixel-trail.ts` (`emitFromElement` para as explosões).
- **Viewport travado**: `100vw` × `100dvh` com `overflow: hidden`, no `Layout.astro`. Usa `dvh`, não `vh`.

### Banco de mídia (ADR 010, ADR 011, ADR 013)

- **Banco**: os documentos JSON do prefixo `catalogs/` do bucket R2 `gabi-archive-media`, lidos pelo site a cada requisição.
- **Índice (`db.json`)**: documento raiz do banco; lista os catálogos e os cases publicados. O admin o refaz a cada save (reindex).
- **Catalog (Catálogo)**: manifesto de uma coleção — `archive`, `branding`, `trabalhos`, `colagens`, `music`. Metadados + ordem; não contém bytes.
- **Manifest (Manifesto)**: o JSON de um catálogo, `catalogs/<nome>.manifest.json`, com `version`, `order: string[]` e `items`.
- **Configuração do site (`site.json`)**: SEO padrão, o conteúdo de `/about` e os dados de **contato** (`contact`, opcional; links só `https:`), que a `/contato` mostra (#268, #540).
- **Storage key**: id de objeto no bucket, ex. `archive/projetopessoal-camisetacavalo` (Acervo, sem extensão + campo `ext`) ou `hover/langart.jpg`. Páginas não hardcodam a URL final.
- **Media base URL**: prefixo público das mídias (`PUBLIC_MEDIA_BASE_URL`; padrão: o `r2.dev` do bucket). Não existe mais fallback local `/images/…`.
- **Fixture do banco (`packages/catalog/db/`)**: cópia versionada do banco usada **só como fixture** de testes e CLIs. Não é fonte, nem fallback, nem espelho do R2: tem texto inventado em cases reais, e nenhum script o publica nem o sobrescreve com o R2 (#476). Nome antigo, que segue no código: "mirror" (`MIRROR_DIR`/`GABI_DB_DIR`, `scripts/lib/mirror.ts`).
- **Cópia do R2 (`packages/catalog/.r2-copy/`)**: pasta fora do git onde o `db:pull` baixa o banco do bucket, marcada por `.r2-copy.json`. É a única fonte do `db:push` (um documento por vez, `--only=<caminho>`) e do `db:reindex -- --push`, que falham fechado sem uma cópia completa ou com a cópia no lugar do fixture (#476). Nenhum teste a lê; no código, `R2_COPY_DIR`/`GABI_R2_COPY_DIR`.
- **Ingest**: `npm run db:ingest`, que transforma as pastas de origem da Gabi (`projetos/`, `archive/`, `colagens/`) em documentos e objetos, partindo do estado do R2 (#46).
- **Campo bilíngue**: valor do banco que tem versão PT e EN (`{ pt, en? }`), ou só a string antiga, que vale como PT. EN ausente ou vazio mostra o PT. Quais campos traduzem e como ler: ADR 013.
- **Idioma (locale)**: `pt` (padrão, sem prefixo de URL) ou `en` (`/en/*`, mesmos slugs, #70). No código: `Locale`, `Astro.locals.locale`; strings de UI em `apps/web/src/lib/i18n.ts`. Primeira visita segue o navegador; a escolha manual fica no cookie `gabi-locale` (ADR 014).
- **Seletor de idioma**: globo pixel com a sigla do idioma atual no canto superior direito, entre a **casinha** e a música (`LocaleSwitch`, #539, #707). Um link só, que leva para a mesma página no outro idioma, recarregando.
- **Rótulos EN do menu**: About me, Archive, Collages, Branding, Selected / Works, Contact. **Archive** e **Branding** não traduzem em nenhum idioma (#33).
- **Órfão**: objeto sob um prefixo de mídia que nenhum documento do banco usa. O save do admin apaga os que ele mesmo gera; `/admin/limpeza` limpa os antigos (#60).

### Termos em inglês (#73)

Termos oficiais do site em `/en`. Vêm dos textos EN gravados no R2 (textos fixos do `site.json` pela #420, aprovados pela Gabi em 12/11/2026 e aplicados em 18/11/2026; textos dos cases e títulos do Acervo pela #73, aplicados em 18/11/2026) e das strings de UI em `apps/web/src/lib/i18n.ts` (não passaram pela revisão da Gabi de 12/11; a decisão sobre elas está na #564). Texto EN novo (admin, código, issues) usa estes termos. A Gabi pode trocar qualquer texto pelo admin; quando ela trocar um termo, esta lista acompanha.

- **Não traduzem**: nomes próprios (títulos dos cases, como Lang'Art e Leticila Piercer; clientes; estúdios, como "Estúdio Mappa" e "Estúdio Portra"; instituições, como "Universidade Católica de Brasília"), nomes de exposições, chamadas e séries ("Uma luz ultraviolenta", In Bloom, Open Call, Love Letter, Zine Soft and Gentle), além de **Archive** e **Branding** (ver **Rótulos EN do menu**). Quando o campo inteiro é um nome (título do case, título da trajetória, título de peça igual ao PT), o EN fica vazio e mostra o PT (**Campo bilíngue**, ADR 013); nas listas e nos textos, o nome entra igual dentro do EN.
- **Site e interface** (`i18n.ts`): Acervo → **Archive**; Trabalhos Selecionados → **Selected Works** (no menu, em duas linhas, "Selected / Works"); Colagens → **Collages**; Contato → **Contact** ("Let’s talk!" é igual nos dois idiomas); Case → **case** ("Branding cases"); Peça (do Acervo ou de colagem) → **piece**; Voltar → **Back**; listas do `/about`: Clientes → **Clients**, Estudos → **Studies**, Trabalhos → **Work**.
- **Perfil e `/about`** (#420): Designer Gráfico e Artista Multimídia → **Graphic Designer and Multimedia Artist** (`author.jobTitle` e descrição de SEO); no rodapé, em minúsculas como o PT, "Designer & artista multimídia" → **Designer & multimedia artist**; portfólio digital → **digital portfolio**; identidade visual → **visual identity**; experimentos criativos → **creative experiments**; ilustrações → **illustrations**; direção de arte → **art direction**; diagramações → **editorial layout**; projetos pessoais → **personal projects**; Designer Gráfico (cargo) → **Graphic Designer**; Freelancer Designer → **Freelance Designer**; "agora" nos períodos → **present** ("2021-present"); Comunicação Social → **Communication Studies**; Brasil → **Brazil** (rodapé e listas de clientes e Branding; Portugal e USA ficam iguais).
- **Cases** (#73): ficha técnica → **CREDITS** (título do bloco de texto da ficha, em caixa alta como o PT "FICHA TÉCNICA"); papéis da ficha: Design gráfico → **Graphic design**, Beleza → **Beauty**, Fotografia → **Photography**, Vídeos → **Videos**, Modelos → **Models**, Styling → **Styling**.
- **Títulos do Acervo** (#73): cartaz → **poster**; pré-anúncio → **teaser**; cianotipia → **cyanotype**; "3 anos" (aniversário) → **3rd anniversary**; colagem → **collage**; capa → **cover**; bordados → **embroidery**; impresso → **print**; postal → **postcard**; adesivos → **stickers**; chaveiros → **keychains**; ecobag → **tote bag**; canga → **sarong**; camiseta → **T-shirt**; selos → **stamps**; cartões → **cards**; retrospectiva → **recap**; testes → **tests**; flores desfocadas → **blurred flowers**; cravos → **carnations**.

### Publicação (ADR 018)

- **Beta**: o ambiente que recebe cada push verde na `main`, atrás do Access: no site, a versão mais nova do Worker `gabi-archive` com o alias `beta` (`https://beta-gabi-archive.beduinigor.workers.dev`), enviada pelo `upload:beta`; no admin, o branch `beta` do Pages (`https://beta.gabi-archive-admin.pages.dev`), que abre o site beta e grava no bucket de produção. Issue fechada = está no beta. "Publicar" (o `/publicar-lote`) = levar à `main` = levar ao beta.
- **Produção**: o que os visitantes veem: a versão do Worker em 100% (`https://gabi-archive.beduinigor.workers.dev`) e o branch `main` do Pages do admin. Só muda por ação do dono (invariante 7). O registro é a tag `prod/<data>-<n>` no git, mais o comentário "em produção" nas issues.
- **Promoção**: a ação do dono que leva à produção exatamente a versão que o beta serviu (`wrangler versions deploy <id>@100%`, sem rebuild do site) e refaz o admin de produção do mesmo sha, pelo `promote:web` local ou pelo `promote.yml`; o agente só a prepara e registra (`/promover`). O contrário é o **rollback**, sempre com o id da versão anterior. Fora da promoção, só o **deploy de emergência** (`deploy:emergencia`), também só do dono.
- **URL de versão**: o endereço próprio de cada versão enviada do Worker (`<8 primeiros do id>-gabi-archive.beduinigor.workers.dev`), atrás do Access como o beta.

## Fora deste arquivo

- Como achar e executar trabalho: `docs/agents/issue-tracker.md` e `AGENTS.md`
- Porquês técnicos: `docs/architecture/`
- Deploy e variáveis: `docs/deploy/README.md`
- História do roadmap antigo: `docs/history/milestones-archive.md`
