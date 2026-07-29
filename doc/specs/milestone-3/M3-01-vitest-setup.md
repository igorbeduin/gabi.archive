# Tech Spec M3-01: Vitest Setup & DOM Testing

## Objetivo
Configurar o Vitest no projeto Astro para permitir testes unitários e de componentes DOM (usando jsdom ou happy-dom). Estabelecer a fundação para que o `project-developer` inicie a codificação do Milestone 4 com TDD.

## Pré-requisitos
- [ ] Milestone 2 concluída
- [ ] Dependências do Astro instaladas

---

## Instruções de Implementação

### Passo 1: Instalação
```bash
npm install -D vitest @vitest/ui jsdom @testing-library/dom
```

### Passo 2: Configuração
Criar `vitest.config.ts`:
```typescript
import { getViteConfig } from 'astro/config';

export default getViteConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
  },
});
```

### Passo 3: Script no `package.json`
```json
"scripts": {
  "test": "vitest",
  "test:ui": "vitest --ui"
}
```

## Requisitos de Teste (TDD)
- [ ] Garantir que um teste dummy passe antes de avançar.

## Critérios de Aceite
- [ ] O comando `npm run test` executa com sucesso.
- [ ] O ambiente `jsdom` está emulando a DOM para os componentes Astro.
