# ADR 006: Situação do Nano Stores

> Registrado na auditoria intermediária de 02/08/2026 para encerrar uma divergência de longa data entre a documentação e o código.
>
> **Atualização 11/08/2026:** o dono do projeto decidiu **remover** as dependências (item 7.6). A seção *Decisão* abaixo registra o estado provisório da auditoria; a remoção efetiva está em *Estado da Implementação*.

## Contexto

O [ADR 001](./001-frontend-tech-stack-and-ui-architecture.md) definiu uma hierarquia de gerenciamento de estado com três níveis, sendo o Nano Stores o **último recurso**, reservado a estado global que precisasse ser reativo e sobreviver à troca de rota. Com base nessa previsão, o projeto:

- instalou `nanostores@^1.4.1` e `@nanostores/persistent@^1.3.5` como dependências de produção;
- declarou o alias `@stores/*` no `tsconfig.json`;
- criou o diretório `src/stores/`;
- e citou o Nano Stores como parte da stack no `PROJECT_HUB.md` e no [ADR 002](./002-component-architecture.md).

Concluídas as Milestones 2 a 5, o resultado é que **nenhuma dessas previsões se concretizou**. A auditoria confirmou: não existe um único import de `nanostores` em `src/`, e `src/stores/` está vazio.

O motivo é que os dois primeiros níveis da hierarquia resolveram todos os casos reais:

- **Estado derivado da rota** (qual página está ativa, se o botão de voltar aparece, se os triggers de hover devem ser ligados) é lido de `Astro.url.pathname` ou de `window.location.pathname`.
- **Comunicação entre componentes** (`VideoHoverTrigger` avisando o `GlobalBackgroundVideo`) é feita com `CustomEvent` no `window`.
- **Estado que precisaria sobreviver à navegação** deixou de existir como problema porque os componentes globais usam `transition:persist` e simplesmente não são destruídos — seu estado JavaScript permanece vivo em variáveis de módulo.

Ou seja: a diretiva `transition:persist` do Astro absorveu exatamente o caso de uso que justificaria um store.

## Opções Consideradas

| Opção | Prós | Contras |
| :--- | :--- | :--- |
| **Remover as dependências agora** | Elimina duas dependências de produção não usadas e reduz o ruído entre doc e código. | Mexe no `package.json` e no `package-lock.json` por decisão de escopo, não de correção; se surgir um caso legítimo, é preciso reinstalar. |
| **Manter e passar a usar** | Cumpriria o previsto no ADR 001. | Não existe hoje nenhum problema real que o store resolveria; seria complexidade sem demanda. |
| **Manter declaradas e documentar a situação** | Preserva o comportamento atual; deixa a remoção como decisão explícita do dono do projeto. | As dependências continuam no `package.json` sem uso. |

## Decisão

**Auditoria (02/08/2026):** manter as dependências declaradas e registrar formalmente que o Nano Stores não é utilizado, encaminhando a remoção como decisão pendente (Milestone 7).

**Dono do projeto (11/08/2026):** **remover** — não houve caso de uso; `transition:persist` + CustomEvent bastam. Operação: desinstalar os dois pacotes, apagar `src/stores/`, remover o alias `@stores/*` do `tsconfig.json` e atualizar README / AGENTS / hub.

Fica valendo a regra: **não reintroduzir Nano Stores sem antes demonstrar que os níveis 1 e 2 da hierarquia do ADR 001 não resolvem o caso.**

## Consequências

- Bundler nunca incluía Nano Stores no payload (não havia import); o ganho da remoção é clareza e menos deps de instalação.
- O nível 3 da hierarquia do ADR 001 permanece como *último recurso documentado*, sem implementação no repositório.
- README e AGENTS deixam de mencionar stores ociosas.

## Estado da Implementação (11/08/2026)

- [x] `npm uninstall nanostores @nanostores/persistent`
- [x] Removido `src/stores/`
- [x] Removido alias `@stores/*` do `tsconfig.json`
- [x] README, AGENTS e item 7.6 do hub atualizados
