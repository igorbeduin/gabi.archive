# ADR 012: grafo de issues e seleção da próxima tarefa do agente autônomo

**Status:** aceita (21/10/2026) · Issues: #100 (épico), #101, #102, #103 · Relacionada: #99 (auto-merge)

## Contexto

O agente trabalha a fila de issues do repositório (`AGENTS.md`, "Como executar uma issue"), até agora com um humano iniciando cada sessão. O épico #100 o faz rodar sozinho, por agendamento, em execuções curtas e sem estado: tudo o que uma execução precisa saber tem de estar no GitHub (labels, dependências, sub-issues, comentários, PRs), não na memória do agente.

Duas perguntas precisavam de resposta fixa:

1. **Como representar "o que vem antes do quê"** entre issues.
2. **Como escolher a próxima issue** de forma que execuções diferentes, com a mesma fila, escolham a mesma coisa.

## Opções consideradas

- **Ordem escrita à mão** (lista numa issue ou no `PROJECT_HUB.md`): fácil de ler, mas vira um segundo backlog e desatualiza (o `AGENTS.md` já proíbe isso).
- **Julgamento do LLM a cada execução**: flexível, mas não reproduzível nem testável; duas execuções podem escolher coisas diferentes.
- **Grafo nativo do GitHub + script determinístico**: dependências ("blocked by") e sub-issues são dados estruturados da própria issue, aparecem na interface e na API; um script puro transforma o grafo numa ordem testável.

## Decisão

Grafo nativo do GitHub, lido por um script determinístico (`scripts/agent/next-issue.mjs`, #102).

### Arestas

- **"Blocked by"** = precedência obrigatória. A issue só fica pronta quando todas as que a bloqueiam estão fechadas.
- **Sub-issue** = decomposição. O pai nunca é escolhido enquanto tiver filhas abertas; fecha quando o trabalho das filhas termina.
- **"Relacionada a #N"** no texto = contexto, sem efeito na fila.

### Seleção

1. Candidatas: abertas, `ready-for-agent`, sem `on-hold` / `needs-info` / `agent-blocked`, sem sub-issues abertas.
2. Prontas: todas as dependências fechadas.
3. Prioridade efetiva = a maior entre a própria (`P0` > `P1` > `P2` > `P3`; sem label = `P2`) e a de todas as issues abertas que dependem dela, direta ou transitivamente — uma `P3` que bloqueia uma `P0` anda como `P0`.
4. Ordem: prioridade efetiva → quantidade de issues abertas que ela destrava (transitivo) → prioridade própria → número da issue.
5. Ciclo de dependências: as issues do ciclo saem da fila; a rotina aplica `needs-triage` e comenta o ciclo para um humano resolver.
6. Travadas (`locked`, fora da ordem): com `agent-wip` ou com PR aberto que as fecha (`Closes/Fixes/Resolves #N` no corpo). Decisão de 23/10/2026 (#136): a regra é a mesma da trama (igorbeduin/trama#14), para que a "Próxima do agente" que a trama mostra seja a que o agente pega.

### Execução

Uma issue por vez, com trava (`agent-wip`) e limite de 3 execuções sem avanço (`agent-blocked`). Precisa de humano → pergunta na issue + `needs-info` + segue para a próxima. Detalhes operacionais em `docs/agents/triage-labels.md` e na rotina `/work-next-issue` (#103).

### Estado da implementação

- Seleção: `scripts/agent/select.mjs` (núcleo puro) e `scripts/agent/collect.mjs` (coleta REST de issues, sub-issues, dependências e PRs abertos), via `npm run agent:next-issue` (#102, #124). Trava por PR aberto desde a #136.
- Execução: rotina `/work-next-issue` (#103). No passo 1 ela também retoma uma issue `locked` só por PR quando o PR é do agente (marcas `agent-run`/`agent-review`); PR sem marca é de um humano e não é tocado (#136).
- Modo local (#751): uma bloqueadora entregue no lote atual (`agent-delivered`, `agent-local-ci: ok` do dono depois do último claim, sha na branch de lote e `Closes #N` no commit) conta como resolvida; com `Refs #N`, ou no modo `remote`, continua valendo a regra de cima. Critério em `docs/agents/triage-labels.md`.

## Consequências

- Criar uma issue que depende de outra exige registrar o "blocked by" no GitHub, não só escrever no texto. Via API, o corpo do POST de dependência leva o **id** da issue, não o número.
- A prioridade é humana: o agente não reclassifica `P*` (exceto bugs que ele mesmo abre, em `P2`).
- A ordem da fila é reproduzível e testável (unit do núcleo puro do script); uma execução que se comporta mal pode ser depurada rodando o script sobre a mesma fila.
- O auto-merge segue a regra atual do `AGENTS.md` até a revisão da #99.
