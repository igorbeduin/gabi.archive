# Tech Spec M4-03: Rotas Base — About Me e Contato

## Objetivo
Implementar as telas `about.astro` (fundo claro) e `contato.astro` (fundo escuro) como layouts fluidos estáticos, garantindo que todo o conteúdo caiba perfeitamente no viewport sem scroll, em qualquer resolução.

## Pré-requisitos
- [ ] M2-05 completo (páginas scaffoldadas)
- [ ] M4-01 completo (NavMenu funcional para navegação)

## Referências
- description.md — Seção 5.2: About Me (`~/Projects/gabi.archive/description.md`, só na máquina do dono)
- description.md — Seção 5.3: Contato (`~/Projects/gabi.archive/description.md`, só na máquina do dono)
- Assets: `~/Projects/gabi.archive/assets/portfolio/About Me/` e `~/Projects/gabi.archive/assets/portfolio/Contato/`

---

## Instruções de Implementação

### Parte A: About Me (`about.astro`)

#### Conteúdo Esperado
- Manifesto da designer: "Meu trabalho é um mix de processos digitais e analógicos..."
- Lista de clientes de destaque (Banco do Brasil, Caixa, Ministérios, SEBRAE, etc.)
- Trajetória profissional (freelancer desde 2017, agências)

#### Layout Técnico

A tela é 100% estática — o desafio é **responsividade fluid sem scroll**. Usar CSS Grid ou Flexbox com unidades `clamp()` e `vw/vh` para que o conteúdo se adapte automaticamente:

```astro
---
import Layout from '@layouts/Layout.astro';
---

<Layout title="About Me">
  <section class="about">
    <div class="about__manifesto">
      <h1 class="about__title">About me</h1>
      <p class="about__text">
        Meu trabalho é um mix de processos digitais e analógicos...
        <!-- Conteúdo completo do manifesto -->
      </p>
    </div>

    <div class="about__clients">
      <h2 class="about__subtitle">Clientes</h2>
      <ul class="about__client-list">
        <!-- Lista de clientes -->
      </ul>
    </div>

    <div class="about__trajectory">
      <!-- Timeline / trajetória -->
    </div>
  </section>
</Layout>
```

#### Estratégia de Responsividade Fluid

```scss
.about {
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-template-rows: auto 1fr;
  gap: $gutter;
  padding: $gutter;
  width: 100%;
  height: 100%;
  align-content: center;

  &__title {
    font-family: $font-display;
    font-size: $text-3xl;
  }

  &__text {
    font-size: $text-base;
    line-height: 1.6;
    max-width: 60ch;
  }

  &__client-list {
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    font-size: $text-sm;
  }
}

// Responsividade: empilhar em mobile
@media (max-width: $bp-tablet) {
  .about {
    grid-template-columns: 1fr;
    overflow-y: auto; // Permitir scroll em telas muito pequenas
  }
}
```

> **Decisão:** Em mobile (< 768px), se o conteúdo não couber no viewport, habilitamos `overflow-y: auto` como fallback seguro. Em desktop e tablet, o grid fluid garante encaixe perfeito.

---

### Parte B: Contato (`contato.astro`)

#### Relação com About Me
O description.md especifica que Contato "compartilha a exata mesma estrutura, grid e ausência de scroll da tela About Me, mas aplica um fundo preto com elementos claros."

#### Implementação

```astro
---
import Layout from '@layouts/Layout.astro';
---

<Layout title="Contato" bgColor="dark">
  <section class="contato">
    <div class="contato__info">
      <h1 class="contato__title">Contato</h1>
      <!-- Email, redes sociais, etc. -->
    </div>

    <div class="contato__cta">
      <!-- Chamada para ação / formulário simples -->
    </div>
  </section>
</Layout>
```

#### Estilos

```scss
.contato {
  // Reutiliza a mesma estrutura grid do About
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: $gutter;
  padding: $gutter;
  width: 100%;
  height: 100%;
  align-content: center;

  // Cores invertidas (bgColor="dark" já aplica fundo preto via Layout)
  &__title {
    font-family: $font-display;
    font-size: $text-3xl;
    color: $color-text-light;
  }

  a {
    color: $color-accent;
    transition: opacity $transition-fast;

    &:hover {
      opacity: 0.7;
    }
  }
}
```

---

## Decisões de Design

### Por que não abstrair um layout compartilhado?
Embora About e Contato tenham a mesma estrutura visual, seus conteúdos são semanticamente diferentes. Extrair um layout compartilhado adicionaria uma camada de abstração prematura. É mais simples manter os mesmos padrões CSS (grid, gap, padding) e deixar cada página com seu próprio conteúdo.

### Fallback de scroll em mobile
As regras do projeto proíbem scroll na maioria das telas. Porém, em viewports muito estreitos (ex: 320px), o conteúdo textual pode não caber. O `overflow-y: auto` condicional em mobile previne conteúdo cortado sem violar a regra global.

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] About Me renderiza sem scrollbar em desktop (1920x1080, 1440x900)
- [ ] Contato renderiza com fundo preto e texto claro
- [ ] Ambas as telas compartilham a mesma estrutura de grid visual
- [ ] Em mobile (375x812), se conteúdo exceder, scroll vertical é habilitado como fallback
- [ ] Links de contato usam a cor de acento `$color-accent` (rosa)
- [ ] Tipografia é fluid e legível em todas as resoluções

---

## Estado Final (auditoria de 02/08/2026)

**Entregue estruturalmente; conteúdo incompleto.** `about.astro` e `contato.astro` compartilham a mesma estrutura de grid, e `/contato` recebe `bgColor="dark"` do `Layout.astro`, resultando em fundo preto com texto claro.

Notas de implementação:

- **O bloco de trajetória do About está vazio** (`about__trajectory`), assim como o CTA de `contato.astro` (`contato__cta`). O manifesto presente é uma versão curta do texto descrito no dossiê funcional.
- Os dados de contato (e-mail e Instagram) são **placeholders**, não os endereços reais.
- Ambas as pendências são de conteúdo editorial e estão na Milestone 7.
