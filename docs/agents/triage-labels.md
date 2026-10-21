# Triage labels

As skills e os agentes falam em cinco papéis. Este arquivo mapeia o papel para a label real do repo.

Papel `needs-triage` → label `needs-triage` — maintainer ainda precisa avaliar
Papel `needs-info` → label `needs-info` — falta informação
Papel `ready-for-agent` → label `ready-for-agent` — especificado, um agente pode executar sozinho
Papel `ready-for-human` → label `ready-for-human` — exige implementação ou decisão humana
Papel `wontfix` → label `wontfix` — não será feito
Papel `on-hold` → label `on-hold` — adiada de propósito; **não pegar** até a label sair (a issue diz o motivo e o que a destrava)

Labels de tipo (além da triagem): `bug`, `feat`, `chore`, `docs`, `content`.

Uma issue nova nasce com `needs-triage` + um tipo. Só entra na fila do agente depois de `ready-for-agent`.

**Fila do agente:** issues abertas com `ready-for-agent` e **sem** `on-hold` (`gh issue list --label ready-for-agent --search "-label:on-hold"`). Uma issue em `on-hold` perde a label `ready-*`; ao destravar, volta para `ready-for-agent` ou `ready-for-human`.
