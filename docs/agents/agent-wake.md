# Como o agente autônomo é acordado

O agente autônomo (#100) roda numa **tarefa agendada na nuvem do Claude Code**. Cada disparo é uma execução de `/work-next-issue` (`.claude/commands/work-next-issue.md`): no máximo uma issue, até o merge ou até precisar de humano.

**Quem dispara a tarefa é o relógio do agente da trama** (decisão de 26/10/2026, #138): o Worker `trama-agent-clock`, no repositório igorbeduin/trama, com o desenho no ADR 006 de lá (`docs/architecture/006-relogio-do-agente.md`). Não há gatilho neste repositório: o `.github/workflows/agent-wake.yml` (o antigo gatilho por label, #118) e o agendamento de hora em hora saíram.

## A regra do relógio

O relógio roda a cada 5 min e lê **um repositório por tick**, alternando entre os de `REPOS` (ADR 006 da trama, seção "Um repositório por tick", trama#114). Com os dois repositórios de hoje (trama e gabi.archive), o grafo deste é lido, e a tarefa pode ser disparada, a cada 10 min: o disparo pode atrasar até 5 min a mais. Em cada leitura, o relógio chama o endpoint `/fire` da tarefa só quando há trabalho. Dispara quando valem as três:

- **A. Há trabalho:** existe próxima na fila (`npm run -s agent:next-issue`, a mesma regra), ou um `agent-wip` órfão (sem execução viva), ou uma issue devolvida à fila com PR do agente.
- **B. Não há execução viva:** nenhuma issue com `agent-claim` publicado depois do último `<!-- agent-run -->` e com menos de 3 horas.
- **C. O grafo mudou desde o último disparo aceito:** a mesma situação não acorda a tarefa duas vezes.

Teto: **24 disparos aceitos por dia (UTC)** por repositório. Antes de A, B e C vale o **modo do agente** (#166): com a issue de modo em `local` ou `paused`, o relógio não dispara. Uma issue com `agent-delivered` (#173) não é trabalho nem execução viva.

Trava sem claim (#424): uma sessão local ou interativa que põe `agent-wip` sem comentar o `agent-claim` (regra no `AGENTS.md`, "Como executar uma issue") parece ao relógio um `agent-wip` órfão e acorda a tarefa. A execução não retoma essa issue nem, depois de 15 minutos, segura a fila por ela: segue para a próxima (`.claude/commands/work-next-issue.md`, passo 1.3). Com o claim `runner=local`, o relógio vê uma execução viva (regra B) e não dispara.

A execução recebe o texto do disparo só como contexto: quem decide a issue continua sendo `npm run agent:next-issue`.

## Por que o relógio, e não um gatilho de issue

O dono registrou na #138 (26/10/2026) que a documentação das tarefas agendadas do Claude Code lista o evento **Issue** como gatilho. A afirmação antiga deste documento, de que elas só aceitavam pull request e release, estava errada. Mesmo assim o gatilho fica no relógio, porque um gatilho por issue:

- dispara por evento, em rajadas (criar várias issues já rotuladas deu vários disparos em segundos);
- não sabe se já existe uma execução viva nem se a fila tem trabalho;
- abriria sessões vazias, e o objetivo é gastar o mínimo de tokens: uma sessão só abre quando há uma issue para trabalhar.

## Onde ver o estado

Na **aba Agente da trama**: o estado do relógio por repositório (`ready`, `running`, `awaiting-ci`, `capped`, `paused`, `mode`…), o último disparo e o modo do agente com o link para a issue de modo. A tabela completa dos estados (inclusive a espera pelo CI do órfão e a retentativa) está no ADR 006 da trama.

## Como pausar

- **Tudo (chave geral):** pause a tarefa na nuvem do Claude Code. O relógio vê o `/fire` recusado como tarefa pausada e só tenta de novo depois de 1 h: despausar leva até 1 h para fazer efeito.
- **Para trabalhar em lote local:** troque o modo do agente para `local` (ou `paused`) na issue de modo (#166).
- **Uma issue:** `on-hold` tira a issue da fila sem mexer no relógio.
