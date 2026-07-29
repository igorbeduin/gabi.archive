# Tech Spec M3-02: Playwright Setup (E2E)

## Objetivo
Configurar o Playwright para testes End-to-End, focados na validação dos fluxos críticos de UI/UX, como a navegação sem scroll na Home e transições de rotas.

## Pré-requisitos
- [ ] M3-01 concluído

---

## Instruções de Implementação

### Passo 1: Instalação
```bash
npm init playwright@latest
# Escolher TypeScript e diretório tests/e2e/
```

### Passo 2: Configuração
Modificar o `playwright.config.ts` gerado para apontar para o servidor de desenvolvimento do Astro (porta 4321):
```typescript
webServer: {
  command: 'npm run dev',
  url: 'http://localhost:4321',
  reuseExistingServer: !process.env.CI,
},
```

### Passo 3: TDD End-to-End
Sempre que uma Tech Spec futura (como M4-02 Home Animations) exigir interação crítica de usuário (como rodar a roda do mouse e verificar se a view mudou), o desenvolvedor deve primeiro escrever um teste no Playwright que falhe, e então implementar a feature.

## Requisitos de Teste (TDD)
- [ ] Criar um teste E2E que acesse a rota `/` e verifique o `title` da página, provando que o setup E2E funciona.

## Critérios de Aceite
- [ ] `npx playwright test` inicia o servidor do Astro automaticamente.
- [ ] Os testes rodam em modo headless sem erros de configuração.
