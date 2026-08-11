# Tech Spec M9-01: Contratos de catálogo e cliente mock de storage

## Objetivo

Definir e implementar a **camada de dados** que as listagens passam a usar: schemas Zod (Archive vs Directory), resolução `key → URL`, e `fetchCatalog` assíncrono no build. Sem isso, a migração das páginas (M9-02) não tem API estável.

Por quê: antecipar Cloudflare R2/CDN com a mesma forma de dados, permitindo CRUD de ordem/itens só via JSON, sem integrar a API real ainda ([ADR 008](../../architecture/008-media-catalog-and-storage-simulation.md)).

## Pré-requisitos

- [x] ADR 008 registrado
- [x] Formas atuais conhecidas: `placeholders.json`, literais em `branding.astro` / `trabalhos.astro`, props de `ArchiveGallery` / `ProjectCard`

## Referências

- [ADR 008: Catálogos de Mídia e Simulação de Storage Remoto](../../architecture/008-media-catalog-and-storage-simulation.md)
- [ADR 005: Content Collections](../../architecture/005-content-collections-content-layer.md) — Showcase permanece separado; Directory só referencia `slug`
- [ADR 007: Formato da mídia de fundo](../../architecture/007-background-media-format.md) — `hover.key` é opaca ao formato
- Item hub **7.33** (decidido) / **Milestone 9**

---

## Instruções de Implementação

### Passo 1: Schemas Zod

Criar `src/lib/storage/schemas.ts` com os schemas da ADR 008 (`ArchiveManifestSchema`, `DirectoryManifestSchema`) e tipos inferidos (`z.infer`).

Função `parseArchiveManifest(data: unknown)` / `parseDirectoryManifest(data: unknown)` que:

1. Faz `safeParse` / `parse`.
2. Garante que cada `id` em `order` existe em `items`.
3. No Directory, garante `item.category === manifest.category` e `items[id].id === id`.

### Passo 2: Resolver de URL

`src/lib/storage/resolve-url.ts`:

- Env: `PUBLIC_MEDIA_BASE_URL` (opcional; sem trailing slash).
- Default de path público: prefixo `/images/` + `key` (ex.: key `archive/x.jpg` → `/images/archive/x.jpg`).
- Se `PUBLIC_MEDIA_BASE_URL` estiver setado: `${base}/${key}` (key sem `/` inicial).
- Aceitar keys já absolutas (`https://…`) como passthrough (escape hatch; preferir key relativa).

### Passo 3: `fetchCatalog` async

`src/lib/storage/fetch-catalog.ts`:

```ts
type CatalogName = 'archive' | 'branding' | 'trabalhos';

async function fetchCatalog(name: CatalogName): Promise<ArchiveManifest | DirectoryManifest>
```

Comportamento na simulação:

1. Se `PUBLIC_MEDIA_MANIFEST_BASE` estiver definido: `await fetch(`${base}/${fileName}`)` e parse JSON.
2. Senão: ler o arquivo local `src/data/catalogs/{archive|branding|trabalhos}.manifest.json` de forma async (ex. `fs.promises.readFile` no build Node, ou `import` dinâmico — preferir leitura async explícita para a assinatura permanecer idêntica ao fetch remoto).

Mapa de arquivos:

| name | arquivo |
| :--- | :--- |
| `archive` | `archive.manifest.json` |
| `branding` | `branding.manifest.json` |
| `trabalhos` | `trabalhos.manifest.json` |

Exportar helpers de materialização:

- `listArchiveEntries(manifest)` → array na ordem de `order`, com `src` já resolvido (shape compatível com `ArchiveGallery`: `src`, `alt`, `title`, `date`, `client`, `width`, `height`, `ext`).
- `listDirectoryEntries(manifest)` → `{ title, slug, videoSrc }[]` na ordem ( `videoSrc` = URL resolvida do `hover.key` ).

### Passo 4: Manifestos iniciais (fixtures de conteúdo)

Popular `src/data/catalogs/` com o estado **atual** do site (não inventar Cases novos):

- Archive: itens cujo `src` em `placeholders.json` começa com `/images/archive/` — `key` = path sem o prefixo `/images/`, `client` ← `artist`, `id` ← `name`.
- Branding / Trabalhos: espelhar os arrays literais atuais; `hover.key` = path sem `/images/` (ex. `hover/langart.jpg`).

### Passo 5: Barrel e env de exemplo

- `src/lib/storage/index.ts` reexporta a API pública.
- Documentar em `.env.example`: `PUBLIC_MEDIA_BASE_URL`, `PUBLIC_MEDIA_MANIFEST_BASE` (ambos opcionais na simulação).

---

## Estrutura Final Esperada

```text
src/
├── data/catalogs/
│   ├── archive.manifest.json
│   ├── branding.manifest.json
│   └── trabalhos.manifest.json
└── lib/storage/
    ├── schemas.ts
    ├── resolve-url.ts
    ├── fetch-catalog.ts
    ├── materialize.ts          # opcional; pode viver em fetch-catalog
    └── index.ts
tests/unit/
└── storage-catalog.test.ts     # order órfão, category mismatch, resolve-url
```

## Requisitos de Teste (TDD)

- [x] Parse falha se `order` referencia id inexistente.
- [x] Parse falha se Directory item tem `category` ≠ manifesto.
- [x] `resolveMediaUrl('archive/a.jpg')` sem base → `/images/archive/a.jpg`.
- [x] `resolveMediaUrl` com `PUBLIC_MEDIA_BASE_URL=https://cdn.example` → `https://cdn.example/archive/a.jpg`.
- [x] `listArchiveEntries` / `listDirectoryEntries` respeitam `order`, não a ordem de inserção do mapa `items`.

## Critérios de Aceite

- [x] Contratos Zod exportados e cobertos por testes unitários.
- [x] `fetchCatalog` é `async` e usado (ou usável) sem import síncrono do JSON nas páginas — páginas ainda podem não estar migradas até M9-02, mas a API existe.
- [x] Três manifestos versionados (`version: 1`) refletem o conteúdo publicado hoje.
- [x] Nenhuma chamada a API Cloudflare / R2 SDK.
- [x] `npm run lint && npm run typecheck && npm test -- --run` passam com os novos testes.

## Estado Final (11/08/2026)

M9-01 entregue: `src/lib/storage/*`, `src/data/catalogs/*.manifest.json`,
`tests/unit/storage-catalog.test.ts`, envs no `.env.example` / `src/env.d.ts`.
Páginas ainda usam literais/`placeholders.json` até M9-02.
