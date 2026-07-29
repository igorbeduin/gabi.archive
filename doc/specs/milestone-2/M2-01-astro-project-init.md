# Tech Spec M2-01: Inicializar Projeto Astro

## Objetivo
Criar o projeto Astro do zero na branch `interactive-coding`, instalando todas as dependências da stack aprovada (SCSS, GSAP, Nano Stores) e configurando o ambiente de desenvolvimento.

## Pré-requisitos
- [x] Milestone 1 completa
- Node.js >= 18 instalado
- Branch `interactive-coding` limpa (sem código-fonte)

## Referências
- [ADR 001 — Tech Stack](../architecture/001-frontend-tech-stack-and-ui-architecture.md)

---

## Instruções de Implementação

### Passo 1: Scaffold do Astro
Executar o scaffold do Astro **dentro do diretório `repo/`** (symlink para `~/Coding/gabi.archive`). Usar o template `minimal` para evitar boilerplate desnecessário:

```bash
cd ~/Coding/gabi.archive
npx -y create-astro@latest ./ -- --template minimal --no-install --no-git
```

> **Nota:** `--no-git` porque o repositório Git já existe. `--no-install` para instalar manualmente depois.

### Passo 2: Instalar Dependências

```bash
npm install astro
npm install gsap @nanostores/persistent nanostores
npm install -D sass
```

**Pacotes e justificativas:**
| Pacote | Tipo | Justificativa |
|--------|------|---------------|
| `astro` | prod | Framework principal (SSG + Islands) |
| `gsap` | prod | Motor de animações (ScrollTrigger, Observer) — agora 100% gratuito |
| `nanostores` | prod | Estado global reativo cross-component (último recurso na hierarquia) |
| `@nanostores/persistent` | prod | Persistência opcional de estado (localStorage) |
| `sass` | dev | Pré-processador CSS (SCSS) |

### Passo 3: Configurar `astro.config.mjs`

```javascript
// astro.config.mjs
import { defineConfig } from 'astro/config';

export default defineConfig({
  // View Transitions habilitadas por padrão no Astro v7
  // SCSS é detectado automaticamente ao encontrar o pacote sass

  vite: {
    css: {
      preprocessorOptions: {
        scss: {
          // Injeta variáveis globais em todos os arquivos SCSS automaticamente
          additionalData: `@use "src/styles/_variables" as *; @use "src/styles/_typography" as *;`,
        },
      },
    },
  },
});
```

### Passo 4: Configurar `tsconfig.json`

```json
{
  "extends": "astro/tsconfigs/strict",
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@components/*": ["src/components/*"],
      "@layouts/*": ["src/layouts/*"],
      "@styles/*": ["src/styles/*"],
      "@stores/*": ["src/stores/*"]
    }
  }
}
```

### Passo 5: Criar Estrutura de Diretórios

```bash
mkdir -p src/{components,layouts,pages,pages/showcase,stores,styles}
mkdir -p public/fonts public/videos public/images
```

### Passo 6: Copiar Fontes

Copiar os arquivos de fonte do diretório de assets do projeto para `public/fonts/`:

```bash
cp ~/Projects/gabi.archive/fonts/*.ttf public/fonts/
```

### Passo 7: Atualizar `.gitignore`

Verificar que o `.gitignore` existente cobre os novos diretórios gerados. O atual já contém `dist/`, `.astro/`, `node_modules/`.

### Passo 8: Validar Setup

```bash
npm run dev
```

O servidor deve iniciar em `localhost:4321` exibindo a página padrão do template minimal.

---

## Estrutura Final Esperada

```
~/Coding/gabi.archive/
├── astro.config.mjs
├── package.json
├── tsconfig.json
├── public/
│   ├── fonts/          ← Aptos + PF Pixel Script
│   ├── images/
│   └── videos/
├── src/
│   ├── components/
│   ├── layouts/
│   ├── pages/
│   │   └── showcase/
│   ├── stores/
│   └── styles/
└── doc/                ← Já existente
    ├── architecture/
    └── specs/
```

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] `npm run dev` inicia sem erros em `localhost:4321`
- [ ] `npm run build` compila sem erros para `dist/`
- [ ] SCSS é compilado automaticamente (testar com um `<style lang="scss">` inline)
- [ ] GSAP é importável via `import { gsap } from "gsap"` em um `<script>`
- [ ] Fontes estão acessíveis em `/fonts/*.ttf` via navegador
- [ ] Path aliases (`@components/`, etc.) resolvem corretamente no TypeScript
