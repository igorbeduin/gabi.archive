# ADR 005: Content Collections com a Content Layer API

> Registrado retroativamente na auditoria de 02/08/2026. A decisão foi tomada durante a Milestone 4 (tarefa 4.6) e ajustada no commit `37eec5f`, mas nunca havia sido documentada.
>
> **Superseded em parte pelo [ADR 010](./010-r2-media-database.md) (04/09/2026):** a coleção `showcase`, o schema e o consumo via `getCollection('showcase')` continuam valendo, mas o loader `glob()` sobre `src/content/showcase/` foi substituído por um loader que lê os documentos do banco de mídia no R2 (com `packages/catalog/db/showcase/` como fallback). A convenção de rascunho mudou junto: em vez do prefixo `_` no nome do arquivo, um projeto fica fora do ar quando não está em nenhum manifesto de Directory — o índice só publica cases listados.

> **Atualizado pelo [ADR 017](./017-showcase-text-blocks.md) (12/11/2026):** a lista `media` do case aceita também blocos de texto (`{ type: 'text', title?, text }`), e o `description` fica só para o SEO.

> **Atualização (21/11/2026, #478):** o bloco de código abaixo é o schema da época da decisão. Dois campos da mídia mudaram depois: `fullWidth` é obsoleto (#374, toda mídia do case é de ponta a ponta, #357), aceito nos documentos antigos e ignorado, e nem o ingest nem o admin o gravam; `alt` ficou opcional e também é ignorado (#384), porque o alt da mídia é o título do projeto. O schema vigente é o `ShowcaseMediaItemSchema` em [`packages/catalog/src/schemas.ts`](../../packages/catalog/src/schemas.ts).

## Contexto

A rota `/showcase/[slug]` precisa renderizar a página imersiva de um Case a partir de dados estruturados: título, descrição, categoria e uma lista ordenada de mídias (imagem, vídeo ou GIF). Esses dados precisam ser tipados — um erro de digitação numa chave não pode chegar em produção como página quebrada — e precisam alimentar `getStaticPaths()` para que o build gere uma página por Case.

A spec M4-06 foi escrita quando a API de Content Collections do Astro ainda usava `src/content/config.ts` com `defineCollection({ type: 'data' })`. A partir do Astro v5 essa forma foi substituída pela **Content Layer API**, que move a configuração para `src/content.config.ts` (na raiz de `src/`, não dentro de `src/content/`) e exige um **loader** explícito.

## Opções Consideradas

| Opção | Descrição | Veredito |
| :--- | :--- | :--- |
| Array em arquivo `.ts` | Um `const cases = [...]` importado pela página. | **Rejeitada.** Sem validação de schema e sem separação entre conteúdo e código; editar um Case exigiria mexer em TypeScript. |
| Content Collections com `type: 'data'` (API antiga) | Forma descrita originalmente na spec M4-06. | **Rejeitada.** Descontinuada no Astro v5+; manteria o projeto preso a uma API em remoção. |
| **Content Layer API com `glob()` loader** | `src/content.config.ts` declarando a coleção com loader de arquivos JSON. | **Escolhida.** É a API vigente, valida com Zod em tempo de build e mantém o conteúdo em JSON puro. |
| CMS externo (headless) | Contentful, Sanity, etc. | **Rejeitada.** Traz dependência de rede e custo operacional para um portfólio com um punhado de Cases atualizados raramente. |

## Decisão

Declarar a coleção `showcase` em **`src/content.config.ts`** usando o loader `glob`, apontando para arquivos JSON em `src/content/showcase/`:

```ts
import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const showcaseCollection = defineCollection({
  loader: glob({ pattern: '**/[^_]*.json', base: './src/content/showcase' }),
  schema: z.object({
    title: z.string(),
    slug: z.string(),
    category: z.enum(['branding', 'trabalhos']),
    description: z.string().optional(),
    media: z.array(
      z.object({
        type: z.enum(['image', 'video', 'gif']),
        src: z.string(),
        alt: z.string(),
        fullWidth: z.boolean().default(true),
      })
    ),
    videoPreview: z.string().optional(),
  }),
});
```

O padrão `[^_]*.json` do loader é intencional: arquivos iniciados por underscore são ignorados, o que permite manter rascunhos de Case no repositório sem que virem páginas publicadas.

A página `src/pages/showcase/[slug].astro` consome a coleção via `getCollection('showcase')` dentro de `getStaticPaths()`.

## Consequências

- **O conjunto de páginas de Showcase é fechado em tempo de build.** Um link para `/showcase/algum-slug` só resolve se existir um JSON correspondente em `src/content/showcase/`; caso contrário, o usuário recebe 404. Hoje existe **um único** arquivo (`leticia-piercer.json`), enquanto `branding.astro` e `trabalhos.astro` listam vários Cases — os demais links estão quebrados. Resolvido com stubs na M6-06; histórico em `docs/history/milestones-archive.md`.
- Adicionar um Case novo é uma operação de conteúdo, não de código: basta criar um JSON válido segundo o schema.
- O schema valida no build. Um campo obrigatório ausente **quebra o build**, o que é desejável: o erro aparece na hora de compilar, não em produção.
- Os campos `category` e `videoPreview` existem no schema mas não são lidos por nenhum componente. *Atualização 11/08/2026 (7.10):* mantidos até a Milestone 9 — podem alimentar catálogos Directory / hover; reavaliar se ainda sobrarem mortos após M9-02.
- O schema importa `z` de `zod` diretamente (não mais o reexport descontinuado de `astro:content`). Ajustado no item 7.21 (04/08/2026).
