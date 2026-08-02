# ADR 005: Content Collections com a Content Layer API

> Registrado retroativamente na auditoria de 02/08/2026. A decisão foi tomada durante a Milestone 4 (tarefa 4.6) e ajustada no commit `37eec5f`, mas nunca havia sido documentada.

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

- **O conjunto de páginas de Showcase é fechado em tempo de build.** Um link para `/showcase/algum-slug` só resolve se existir um JSON correspondente em `src/content/showcase/`; caso contrário, o usuário recebe 404. Hoje existe **um único** arquivo (`leticia-piercer.json`), enquanto `branding.astro` e `trabalhos.astro` listam vários Cases — os demais links estão quebrados. Registrado na Milestone 7 do `PROJECT_HUB.md`.
- Adicionar um Case novo é uma operação de conteúdo, não de código: basta criar um JSON válido segundo o schema.
- O schema valida no build. Um campo obrigatório ausente **quebra o build**, o que é desejável: o erro aparece na hora de compilar, não em produção.
- Os campos `category` e `videoPreview` existem no schema mas não são lidos por nenhum componente. Foram mantidos por serem baratos e por anteciparem filtro por categoria; registrados como pendência de decisão na Milestone 7.
- O `z` reexportado por `astro:content` está marcado como descontinuado nesta versão do Astro (`astro check` emite hints). A troca para importar Zod diretamente foi deixada para uma decisão futura, por ser mudança transversal ao schema.
