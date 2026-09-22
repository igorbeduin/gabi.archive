# ADR 008: Catálogos de Mídia e Simulação de Storage Remoto

> Decisão de arquitetura (11/08/2026). Responde ao item **7.33** do `PROJECT_HUB.md` (arquivo histórico) e define o contrato da **Milestone 9**. Não integra Cloudflare R2/Images nesta fase — só antecipa a forma dos dados e o ponto de troca.

## Contexto

Hoje as listagens de mídia do portfólio estão acopladas a fontes locais distintas e frágeis para o fluxo da designer:

| Superfície | Fonte atual | Problema |
| :--- | :--- | :--- |
| **Archive (Acervo)** | `src/data/placeholders.json` filtrado por prefixo em `archive.astro` | Um único JSON mistura peças do Acervo e mídia de hover dos diretórios; ordem = ordem do array; insert/remove exige editar o script de placeholders ou o JSON gerado. |
| **Branding / Trabalhos** | Arrays literais em `branding.astro` / `trabalhos.astro` | Ordem e títulos vivem em código TypeScript; reordenar é diff de página; URLs hardcodadas em `/images/hover/*`. |
| **Showcase** | Content Layer (`src/content/showcase/*.json`, ADR 005) | Correto para o detalhe do Case; **fora do escopo de CRUD desta decisão**, mas os diretórios precisam linkar por `slug`. |

O produto precisa que a dona do site **insira, remova e reordene** peças do Acervo e Cases dos diretórios **sem alterar páginas Astro**. Em produção futura, os binários devem viver fora do git (ex.: Cloudflare R2 + CDN / Images). Antes disso, precisamos de:

1. **Contratos de dados** estáveis (Archive vs Directory).
2. Uma **camada de fetch** que já seja `async` e resolve URLs a partir de **storage keys**, para que trocar o mock local por R2 seja troca de base URL / cliente — não refactor das páginas.
3. Workflow documentado baseado em **manifestos JSON editáveis**.

Restrições: Astro 7 SSG no Cloudflare Pages; viewport travado; sem backend/auth/CMS hoje; não apagar assets de design; Showcase permanece no Content Layer.

## Opções Consideradas

| Opção | Prós | Contras | Veredito |
| :--- | :--- | :--- | :--- |
| **A. Manifestos JSON + cliente mock `async` no build (SSG)** | Alinha ao SSG; páginas não conhecem paths locais; `order[]` separado dos metadados; mesma assinatura que um fetch a um manifesto público no R2; Zod no build quebra cedo. | Rebuild necessário para publicar mudança de catálogo; designer edita JSON (não UI). | **Escolhida** |
| B. Fetch do manifesto em runtime (ilha no cliente) | Publicar mídia sem rebuild. | Conflita com preload de hover no `<head>`, LCP e UX atual; exige estados loading/erro na viewport travada; acopla galeria a JS. | Rejeitada nesta fase — pode voltar com on-demand revalidation / Pages Functions depois. |
| C. Derivar diretórios só do Content Layer (`category`) | Uma fonte para Cases. | Ordem de listagem ≠ ordem editorial do Showcase; hover/título de diretório ≠ corpo do Case; `category`/`videoPreview` hoje não alimentam as páginas (item 7.10). | Rejeitada como fonte única; Showcase continua independente; catálogo de Directory **referencia** `slug`. |
| D. CMS headless / painel admin agora | CRUD visual. | Fora do escopo; custo operacional; o contrato ainda seria necessário por baixo. | Rejeitada nesta fase (milestone futura opcional). |
| E. Integrar R2/API Cloudflare já | Storage real. | Prematuro sem contratos; credenciais e pipeline de upload ainda não definidos. | Rejeitada nesta fase — só simulação. |

## Decisão

### 1. Dois contratos (catálogos), um padrão comum

Separar **Acervo** e **Diretórios**. Ambos usam:

- **Manifesto** versionado (`version: 1`).
- Array **`order: string[]`** de ids — única fonte da ordem de exibição (reordenar = reordenar ids; remover = tirar do `order` e opcionalmente do mapa `items`).
- Mapa **`items`** indexado por `id` (metadados estáveis; insert = novo id + entrada no mapa + append/insert em `order`).
- Campo de mídia como **`key`** (storage key estilo objeto R2), nunca como path de componente Astro.
- Resolução **`key` → URL pública** só no cliente de storage (`resolveMediaUrl`), via `PUBLIC_MEDIA_BASE_URL` (vazio ⇒ URL site-relative `/…` espelhando a key sob o prefixo público acordado).

**Showcase** permanece no ADR 005. Directory items apontam `slug` para `/showcase/[slug]`; validar existência do JSON de Showcase é responsabilidade de build/teste, não do manifesto misturar mídia do Case.

#### Contrato A — Archive (Acervo)

```ts
// Forma Zod / TypeScript (documental; implementação na M9)
const ArchiveItemSchema = z.object({
  id: z.string().min(1),           // estável; ex. "ph-cavalo-01" ou slug da peça
  key: z.string().min(1),          // ex. "archive/ph-cavalo-01.jpg"
  alt: z.string(),
  title: z.string(),               // linha do tooltip (obra / nome)
  date: z.string(),                // linha do tooltip (ano); UI pode sufixar ","
  client: z.string().optional(),   // artista / cliente (hoje: artist → client no map)
  width: z.number().positive(),
  height: z.number().positive(),
  ext: z.enum(['jpg', 'png', 'webp', 'avif']).optional(), // default derivado da key
});

const ArchiveManifestSchema = z.object({
  version: z.literal(1),
  catalog: z.literal('archive'),
  order: z.array(z.string().min(1)),
  items: z.record(z.string(), ArchiveItemSchema),
});
```

Invariantes: todo id em `order` existe em `items`; ids órfãos em `items` são permitidos (rascunho / off-catalog) mas **não** renderizam; `id` dentro do item deve coincidir com a chave do record (validação no parse).

#### Contrato B — Directory (Branding / Trabalhos)

Um manifesto **por categoria** (dois arquivos), mesmo schema:

```ts
const DirectoryHoverSchema = z.object({
  key: z.string().min(1),          // ex. "hover/langart.jpg"
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  alt: z.string().optional(),      // fallback: title do Case
});

const DirectoryItemSchema = z.object({
  id: z.string().min(1),           // normalmente === slug
  slug: z.string().min(1),         // rota Showcase
  title: z.string(),               // rótulo do ProjectCard
  category: z.enum(['branding', 'trabalhos']),
  hover: DirectoryHoverSchema,
});

const DirectoryManifestSchema = z.object({
  version: z.literal(1),
  catalog: z.literal('directory'),
  category: z.enum(['branding', 'trabalhos']),
  order: z.array(z.string().min(1)),
  items: z.record(z.string(), DirectoryItemSchema),
});
```

Invariantes: `manifest.category` === `item.category` para todo item; `slug` é o vínculo com Content Layer; numeração visual (`01.` / `.01`) continua derivada do índice em `order` nas páginas (não armazenar número no manifesto).

### 2. Onde vivem os arquivos na fase de simulação

```text
src/data/catalogs/
  archive.manifest.json      # Contrato A
  branding.manifest.json     # Contrato B (category: branding)
  trabalhos.manifest.json    # Contrato B (category: trabalhos)

src/lib/storage/
  schemas.ts                 # Zod dos contratos
  resolve-url.ts             # key → URL (PUBLIC_MEDIA_BASE_URL)
  fetch-catalog.ts           # async: lê manifesto (mock local ou URL remota)
  index.ts                   # API pública tipada

public/                      # “CDN local” na simulação: binários servidos como hoje
  images/archive/…
  images/hover/…

fixtures/storage/            # opcional: espelho de object keys para docs/CI
  README.md                  # explica que public/ é o mount de simulação
  archive/…                  # só se quisermos fixture desacoplada do public/
```

**Separação obrigatória:** metadados/ordem nos manifestos; bytes em `public/` (sim) ou R2 (futuro). A key `archive/foo.jpg` mapeia, com base vazia, para `/images/archive/foo.jpg` (prefixo `images/` configurável no resolver — default alinhado ao layout atual de `public/images/`).

`placeholders.json` deixa de ser a fonte das páginas após a migração (pode permanecer como artefato do script `assets:placeholders` até o script passar a emitir os manifestos).

### 3. Como as páginas obtêm dados: **fetch async no build**

Recomendação **afirmativa**: no frontmatter Astro (ou em módulo chamado dele),

```ts
const manifest = await fetchCatalog('archive');
const items = materializeArchive(manifest); // order → props do ArchiveGallery
```

Justificativa:

- SSG precisa de HTML e de `<link rel="preload">` de hover **no build**.
- Viewport travada e galeria atual não têm skeleton de catálogo remoto no cliente.
- Troca futura para manifesto hospedado: `fetch(PUBLIC_MEDIA_MANIFEST_BASE + '/archive.manifest.json')` no mesmo `fetchCatalog`, ainda no build (CI/Pages build com rede ou artefato baixado).
- Runtime fetch fica **fora de escopo** desta ADR; se um dia existir, será ADR nova (cache, loading, falha).

### 4. Workflow da designer (sem mudar código de página)

| Ação | Archive | Branding / Trabalhos |
| :--- | :--- | :--- |
| **Inserir** | Colocar arquivo sob `public/images/…` (ou upload R2 no futuro); adicionar entrada em `items`; incluir `id` em `order` na posição desejada. | Idem para hover; criar/atualizar stub Showcase se o `slug` for novo (ADR 005); entrada em `items` + `order`. |
| **Remover** | Tirar `id` de `order` (e opcionalmente de `items`). Binário pode ficar órfão até limpeza autorizada (7.8). | Idem. |
| **Reordenar** | Reordenar só o array `order`. | Idem. |

Não há UI drag-and-drop nesta fase. Ferramenta headless / script de validação (`npm run catalogs:check`) entra na M9. CMS visual = milestone posterior.

### 5. Caminho de migração

1. Introduzir schemas + `fetchCatalog` mock (lê `src/data/catalogs/*.json`).
2. Gerar/escrever manifestos a partir do estado atual (`placeholders.json` filtrado + literais de branding/trabalhos).
3. Refatorar `archive.astro`, `branding.astro`, `trabalhos.astro` para consumir só a API de storage.
4. Ajustar `fetch-placeholders.js` (ou sucessor) para atualizar o manifesto do Acervo, não um JSON monolítico misturado.
5. Manter Showcase intacto; alinhar `videoPreview` do Content Layer ao `hover.key` do Directory na M9 quando fizer sentido (item 7.10 — **mantido até M9**, 11/08/2026).

### 6. Não-objetivos desta fase

- Integração real com API Cloudflare R2 / Images / Wrangler buckets.
- Autenticação, CMS, painel admin ou upload pela designer via UI.
- Fetch de catálogo no browser em produção.
- Migrar o corpo do Showcase para o mesmo manifesto.
- Apagar assets órfãos (continua 7.8).
- Decidir GIF vs MP4 (continua ADR 007 / 7.7) — o contrato usa `key` opaca ao formato.

## Consequências

- Páginas de listagem passam a depender de **contratos versionados**, não de literais nem de filtro por prefixo de path.
- Mudança de mídia/ordem exige **editar manifesto + rebuild** (aceitável para SSG; documentar no README/AGENTS).
- `PUBLIC_MEDIA_BASE_URL` e, depois, `PUBLIC_MEDIA_MANIFEST_BASE` tornam-se o ponto de troca para CDN/R2 sem reescrever componentes.
- Duplicação temporária possível entre Directory `hover` e Showcase `videoPreview` até consolidar (7.10).
- Testes unitários devem validar Zod (order órfão, category mismatch) e o resolver de URL; E2E existentes de `/archive`, `/branding`, `/trabalhos` devem continuar verdes após migração de dados.
- Item **7.33** fica **decidido** nesta ADR; implementação rastreada na **Milestone 9**.

## Estado da Implementação

*Atualizado em 11/08/2026.*

| Decisão | Estado | Evidência |
| :--- | :--- | :--- |
| Contratos Archive / Directory | Documentados + Zod | Este ADR + `src/lib/storage/schemas.ts` |
| Pasta `src/data/catalogs/` + `src/lib/storage/` | **M9-01 entregue** | Manifestos + `fetchCatalog` / `resolveMediaUrl` / materialize; testes em `tests/unit/storage-catalog.test.ts` |
| Páginas consumindo `fetchCatalog` | **M9-02 entregue** | `archive.astro` / `branding.astro` / `trabalhos.astro` via `fetchCatalog` + `list*Entries`; `npm run catalogs:check` |
| R2 / API Cloudflare | **Decidido no [ADR 010](./010-r2-media-database.md)** (04/09/2026) | O R2 passa a ser a fonte de verdade; os manifestos saem de `packages/catalog/manifests/` para `packages/catalog/db/`, que espelha o prefixo `catalogs/` do bucket. Os contratos Archive e Directory desta ADR seguem inalterados. |
