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

---

## Estado Final (auditoria de 02/08/2026)

**Entregue como infraestrutura.** `vitest.config.ts` usa `getViteConfig` do Astro (herdando aliases e plugins), ambiente `jsdom`, `setupFiles: ['./tests/setup.ts']` e coleta apenas `tests/unit/**`.

Notas de implementação:

- **Não existe teste unitário de aplicação.** O único arquivo é `tests/unit/sanity.test.ts`, com duas asserções que provam que o runner e o `jsdom` funcionam (`1 + 1 === 2` e a criação de um `div`). Nenhum teste importa nada de `src/`.
- **`tests/setup.ts` está vazio** — contém apenas um comentário descrevendo o que poderia conter. Nenhum hook global, mock ou polyfill é registrado.
- **`@testing-library/dom` está declarado no `package.json` mas nunca é importado.** Foi previsto por esta spec e não chegou a ser usado.
- A divisão entre `tests/unit/` (Vitest) e `tests/e2e/` (Playwright) é aplicada pelo `include` do Vitest e pelo `testDir` do Playwright, então os dois runners não colidem.
