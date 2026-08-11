# Tech Spec M9-02: Migração das páginas e ops da designer

## Objetivo

Trocar as fontes locais das rotas `/archive`, `/branding` e `/trabalhos` pela API de storage (M9-01), documentar o fluxo insert/remove/reorder para a designer, e acrescentar um check de catálogos no tooling. Ao terminar, **nenhuma** listagem depende de literais na página nem de filtro em `placeholders.json`.

## Pré-requisitos

- [ ] M9-01 completo (schemas, `fetchCatalog`, manifestos populados, testes de contrato)

## Referências

- [ADR 008](../../architecture/008-media-catalog-and-storage-simulation.md)
- [M9-01](./M9-01-contracts-and-mock-client.md)
- [ADR 005](../../architecture/005-content-collections-content-layer.md) — criar Showcase JSON ao inserir Case novo com `slug` novo

---

## Instruções de Implementação

### Passo 1: `archive.astro`

Substituir import de `placeholders.json` + `filter` por:

```ts
const manifest = await fetchCatalog('archive');
const archiveItems = listArchiveEntries(manifest);
```

Manter `Layout` + `ArchiveGallery`. Comentário da página deve apontar ADR 008 / M9, não 7.33 como “aberto”.

### Passo 2: `branding.astro` e `trabalhos.astro`

Remover arrays literais. Carregar manifesto da categoria; mapear para `ProjectCard` + preloads:

```ts
const projects = listDirectoryEntries(await fetchCatalog('branding'));
// preload: projects.map(p => p.videoSrc)
```

Preservar `numberPosition` (`suffix` branding / `prefix` trabalhos) e classes `.directory--right` / `--left`.

### Passo 3: Script `catalogs:check` (recomendado)

Script Node (ex. `scripts/check-catalogs.js`) + `npm run catalogs:check`:

- Parseia os três manifestos.
- Falha se invariantes quebrarem.
- Opcional: avisa se `slug` de Directory não tem arquivo em `src/content/showcase/{slug}.json`.
- Opcional: avisa se arquivo correspondente à key não existe sob `public/images/`.

### Passo 4: Pipeline de placeholders

Ajustar `scripts/fetch-placeholders.js` **ou** documentar passo manual pós-fetch: após baixar imagens, atualizar `archive.manifest.json` (e entradas hover nos Directory manifests se o script ainda gerar hover). Evitar regressão para o JSON monolítico como fonte das páginas.

Se o ajuste do script for grande, aceitável na M9 deixar `placeholders.json` como artefato legado gerado, desde que **nada em `src/pages` o importe**.

### Passo 5: Documentação operacional

Confirmar que README/AGENTS já descrevem `src/data/catalogs/` e as envs. Acrescentar na pasta de catálogos um comentário curto no topo de cada JSON (`_comment` **não** — JSON estrito Zod; ops ficam no README da M9 / AGENTS).

Atualizar bloco **Estado da Implementação** da ADR 008.

---

## Workflow da designer (ops)

### Acervo

1. Exportar/otimizar imagem → `public/images/archive/<nome>.<ext>` (ou upload R2 no futuro com a mesma key).
2. Em `archive.manifest.json`, adicionar em `items`:

```json
"minha-peca": {
  "id": "minha-peca",
  "key": "archive/minha-peca.jpg",
  "alt": "Descrição acessível",
  "title": "Nome da peça",
  "date": "2026",
  "client": "Cliente ou artista",
  "width": 1200,
  "height": 800,
  "ext": "jpg"
}
```

3. Incluir `"minha-peca"` em `order` na posição desejada.
4. `npm run build` (ou `dev`) e verificar `/archive`.

Remover: tirar o id de `order`. Reordenar: só `order`.

### Branding / Trabalhos

1. Hover em `public/images/hover/<slug>.jpg` (ou key equivalente).
2. Se Case novo: criar `src/content/showcase/<slug>.json` válido (ADR 005) — senão o link 404.
3. Entrada em `items` do manifesto da categoria + id em `order`.
4. Rebuild.

### O que não fazer

- Não editar ordem em `*.astro`.
- Não misturar hover do Directory dentro do manifesto Archive.
- Não apagar binários “órfãos” sem autorização (hub 7.8).

---

## Estrutura Final Esperada

```text
src/pages/archive.astro          # só fetchCatalog('archive')
src/pages/branding.astro         # só fetchCatalog('branding')
src/pages/trabalhos.astro        # só fetchCatalog('trabalhos')
scripts/check-catalogs.js        # npm run catalogs:check
```

## Requisitos de Teste (TDD)

- [x] E2E existentes de archive / branding / trabalhos / m6-06 continuam passando (mesmas contagens de Cases e peças, URLs equivalentes).
- [x] Unitário: materialização ignora items fora de `order`.

## Critérios de Aceite

- [x] Zero imports de `placeholders.json` em `src/pages/`.
- [x] Zero arrays literais de projetos em `branding.astro` / `trabalhos.astro`.
- [x] Preload de hover permanece no `<head>` com URLs resolvidas.
- [x] Documentação de ops acessível via hub → ADR 008 → esta spec.
- [x] `lint` / `typecheck` / `test` / `build` / E2E m6-04+m6-06 verdes (11/08/2026).

## Estado Final (11/08/2026)

Páginas migradas para `fetchCatalog`. `npm run catalogs:check` disponível.
`placeholders.json` permanece como artefato do script de placeholders, sem uso nas páginas.
