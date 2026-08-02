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
Modificar o `playwright.config.ts` gerado para que ele suba sozinho o servidor do Astro na porta 4321:
```typescript
webServer: {
  command: 'npm run preview',
  url: 'http://localhost:4321',
  reuseExistingServer: !process.env.CI,
},
```

O comando é `npm run preview` (servidor de produção sobre `dist/`), e não `npm run dev`. A escolha é deliberada: o E2E deve validar o artefato que vai ao ar, não a versão instrumentada pelo dev server, que tem HMR, sourcemaps e sem minificação. A contrapartida é que **`dist/` precisa existir**: numa máquina limpa, rode `npm run build` antes do E2E.

### Passo 3: TDD End-to-End
Sempre que uma Tech Spec futura (como M4-02 Home Animations) exigir interação crítica de usuário (como rodar a roda do mouse e verificar se a view mudou), o desenvolvedor deve primeiro escrever um teste no Playwright que falhe, e então implementar a feature.

## Requisitos de Teste (TDD)
- [ ] Criar um teste E2E que acesse a rota `/` e verifique o `title` da página, provando que o setup E2E funciona.

## Critérios de Aceite
- [ ] `npm run test:e2e` inicia o servidor do Astro automaticamente.
- [ ] Os testes rodam em modo headless sem erros de configuração.

---

## Estado Final (auditoria de 02/08/2026)

**Entregue.** `playwright.config.ts` existe na raiz, com `testDir: './tests/e2e'`, `baseURL: 'http://localhost:4321'` e `webServer` apontando para `npm run preview`.

Notas de implementação, onde o entregue difere do planejado:

- **Apenas Chromium está ativo.** Os projetos de Firefox, WebKit, Edge e viewports móveis estão presentes porém comentados no `playwright.config.ts`. Cobertura cross-browser é, portanto, inexistente hoje.
- **O script npm não existia.** A spec previa rodar via `npx playwright test`. O script `test:e2e` (e `test:e2e:ui`) foi adicionado ao `package.json` na auditoria de 02/08/2026 — antes disso não havia forma padronizada de rodar o E2E.
- **Retentativas e paralelismo** são condicionados a `process.env.CI`: 2 retries e 1 worker em CI, 0 retries e paralelismo padrão localmente. Não há CI configurado no projeto.
- **Suítes existentes:** `tests/e2e/example.spec.ts` (título da home), `tests/e2e/seo.spec.ts` (tags de SEO na home e num Showcase) e `tests/e2e/showcase.spec.ts` (renderização do Case `leticia-piercer`). O `example.spec.ts` é redundante: sua única asserção está contida no `seo.spec.ts`.
