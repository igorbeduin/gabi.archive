# ADR 006: Situação do Nano Stores

> Registrado na auditoria intermediária de 02/08/2026 para encerrar uma divergência de longa data entre a documentação e o código.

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

**Manter as dependências declaradas e registrar formalmente que o Nano Stores não é utilizado**, encaminhando a remoção como decisão pendente para o dono do projeto (Milestone 7 do `PROJECT_HUB.md`).

A escolha é deliberadamente conservadora: a auditoria que originou este ADR tinha mandato para corrigir divergências de baixo risco, e desinstalar dependências declaradas é uma mudança de escopo, não uma correção de inconsistência.

Fica valendo, desde já, a regra de uso: **não introduzir Nano Stores sem antes demonstrar que os níveis 1 e 2 da hierarquia do ADR 001 não resolvem o caso.**

## Consequências

- O `package.json` mantém duas dependências de produção não utilizadas. Elas não entram no bundle final, porque o bundler só inclui o que é importado — o custo é de instalação e de clareza, não de payload servido ao usuário.
- O alias `@stores/*` no `tsconfig.json` continua declarado e apontando para um diretório vazio. Foi mantido para não invalidar o ADR 001 caso a decisão futura seja usar stores.
- O ADR 001 e o ADR 002 foram atualizados com notas de estado apontando para este documento, em vez de terem seus textos originais reescritos — o histórico da decisão original é preservado.
- Se a decisão do dono do projeto for remover, a operação é: desinstalar os dois pacotes, apagar `src/stores/`, remover o alias `@stores/*` do `tsconfig.json` e atualizar o glossário do `PROJECT_HUB.md`.
