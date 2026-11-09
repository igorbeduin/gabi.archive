# Tech Spec M2-05: Scaffold de Páginas Estáticas

## Objetivo
Criar as 7 rotas (páginas) do sitemap como arquivos `.astro` vazios vinculados ao `Layout.astro`. Cada página deve ter seu conteúdo de placeholder e configuração correta de `bgColor`.

## Pré-requisitos
- [ ] M2-03 completo (Layout.astro funcional com View Transitions)

## Referências
- description.md — Seção 5: Mapeamento das Telas (`~/Projects/gabi.archive/description.md`, só na máquina do dono)
- [ADR 002 — Árvore Hierárquica](../architecture/002-component-architecture.md)

---

## Instruções de Implementação

### Mapa de Rotas

| Rota | Arquivo | bgColor | Overflow Especial |
|------|---------|---------|-------------------|
| `/` | `src/pages/index.astro` | `light` | Nenhum (viewport travado) |
| `/about` | `src/pages/about.astro` | `light` | Nenhum (viewport travado) |
| `/contato` | `src/pages/contato.astro` | `dark` | Nenhum (viewport travado) |
| `/archive` | `src/pages/archive.astro` | `light` | `overflow-x: auto` (scroll horizontal) |
| `/branding` | `src/pages/branding.astro` | `light` | Nenhum (viewport travado) |
| `/trabalhos` | `src/pages/trabalhos.astro` | `light` | Nenhum (viewport travado) |
| `/showcase/[slug]` | `src/pages/showcase/[slug].astro` | `light` | `overflow-y: auto` (scroll vertical) |

### Passo 1: Criar cada página

Cada página segue o mesmo template base. Exemplo para `index.astro`:

```astro
---
// src/pages/index.astro
import Layout from '@layouts/Layout.astro';
---

<Layout title="Home">
  <section class="page-home">
    <h1>Home</h1>
    <p>Placeholder — será implementada na M4-02</p>
  </section>
</Layout>

<style lang="scss">
  .page-home {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
  }
</style>
```

### Passo 2: Páginas com Exceção de Scroll

**`archive.astro`** — Precisa permitir scroll horizontal:
```astro
---
import Layout from '@layouts/Layout.astro';
---

<Layout title="Archive">
  <section class="page-archive">
    <h1>Archive</h1>
    <p>Placeholder — será implementada na M4-04</p>
  </section>
</Layout>

<style lang="scss">
  .page-archive {
    width: 100%;
    height: 100%;
    overflow-x: auto;
    overflow-y: hidden;
  }
</style>
```

**`showcase/[slug].astro`** — Precisa permitir scroll vertical infinito:
```astro
---
// src/pages/showcase/[slug].astro
import Layout from '@layouts/Layout.astro';

// Em SSG, precisamos de getStaticPaths para rotas dinâmicas.
// Por enquanto, exportar um placeholder vazio.
export function getStaticPaths() {
  // Será populado quando os cases forem cadastrados (M4-06)
  return [
    { params: { slug: 'placeholder' } },
  ];
}

const { slug } = Astro.params;
---

<Layout title={`Showcase — ${slug}`}>
  <section class="page-showcase">
    <h1>Showcase: {slug}</h1>
    <p>Placeholder — será implementada na M4-06</p>
  </section>
</Layout>

<style lang="scss">
  // Exceção: habilitar scroll vertical neste template
  .page-showcase {
    width: 100%;
    min-height: 100%;
    overflow-y: auto;
  }
</style>
```

**`contato.astro`** — Fundo escuro:
```astro
---
import Layout from '@layouts/Layout.astro';
---

<Layout title="Contato" bgColor="dark">
  <section class="page-contato">
    <h1>Contato</h1>
    <p>Placeholder — será implementada na M4-03</p>
  </section>
</Layout>

<style lang="scss">
  .page-contato {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
  }
</style>
```

### Passo 3: Páginas Restantes

`about.astro`, `branding.astro` e `trabalhos.astro` seguem o template padrão de `index.astro`, alterando apenas o `title` e a classe CSS. Todas usam `bgColor="light"` (padrão, não precisa ser especificado).

### Passo 4: Validar Navegação

Após criar todas as páginas, verificar no navegador:
1. Navegar digitando URLs manualmente (`/about`, `/contato`, `/archive`, etc.)
2. Confirmar que cada página renderiza dentro do Layout
3. Confirmar que a cor de fundo muda corretamente na rota `/contato` (fundo escuro)
4. Confirmar que a rota `/showcase/placeholder` funciona como rota dinâmica

---

## Estrutura Final

```
src/pages/
├── index.astro          ← Home (viewport travado)
├── about.astro          ← About Me (viewport travado, fundo claro)
├── contato.astro        ← Contato (viewport travado, fundo escuro)
├── archive.astro        ← Archive (scroll horizontal)
├── branding.astro       ← Branding (viewport travado)
├── trabalhos.astro      ← Trabalhos Selecionados (viewport travado)
└── showcase/
    └── [slug].astro     ← Showcase / Case Detail (scroll vertical)
```

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] Todas as 7 rotas respondem com status 200 no navegador
- [ ] Cada página renderiza dentro do `Layout.astro` com View Transitions
- [ ] `/contato` exibe fundo escuro com texto claro
- [ ] `/archive` permite scroll horizontal (verificar com conteúdo largo futuro)
- [ ] `/showcase/placeholder` renderiza a rota dinâmica corretamente
- [ ] Nenhuma página (exceto Archive e Showcase) exibe scrollbar
- [ ] `npm run build` compila sem erros com todas as rotas

---

## Estado Final (auditoria de 02/08/2026)

**Entregue.** As 7 rotas existem e o build gera 7 páginas: `/`, `/about`, `/archive`, `/branding`, `/contato`, `/trabalhos` e `/showcase/leticia-piercer`.

Notas de implementação:

- **A rota dinâmica gera uma única página.** `showcase/[slug].astro` deriva seus caminhos da coleção de conteúdo, que hoje tem um só arquivo. Os links para os demais Cases em `/branding` e `/trabalhos` **resultam em 404** (ver [ADR 005](../../architecture/005-content-collections-content-layer.md) e Milestone 7).
- **O scroll horizontal do Archive não fica na página.** A spec previa `overflow-x: auto` na seção de `archive.astro`; a implementação delegou isso ao `ArchiveGallery.astro`, que se posiciona de forma absoluta ocupando a viewport inteira. A página é apenas o hospedeiro do componente.
- **Conteúdo ainda placeholder.** Duas das três seções da home, o bloco de trajetória em `about.astro` e o CTA de `contato.astro` continuam vazios ou com texto provisório. Como isso é conteúdo editorial e não código, foi registrado na Milestone 7 em vez de preenchido pela auditoria.
