# Triage labels

As skills e os agentes falam em cinco papéis. Este arquivo mapeia o papel para a label real do repo.

Papel `needs-triage` → label `needs-triage` — maintainer ainda precisa avaliar
Papel `needs-info` → label `needs-info` — falta informação
Papel `ready-for-agent` → label `ready-for-agent` — especificado, um agente pode executar sozinho
Papel `ready-for-human` → label `ready-for-human` — exige implementação ou decisão humana
Papel `wontfix` → label `wontfix` — não será feito

Labels de tipo (além da triagem): `bug`, `feat`, `chore`, `docs`, `content`.

Uma issue nova nasce com `needs-triage` + um tipo. Só entra na fila do agente depois de `ready-for-agent`.
