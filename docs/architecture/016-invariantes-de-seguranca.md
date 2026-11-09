# ADR 016: invariantes de segurança numeradas no `AGENTS.md`

**Status:** aceita pelo dono (03/11/2026, comentário na #182); vale com o merge deste ADR pelo dono · Issue: #182 · Relacionadas: #175 (validações de segurança e `docs/security/threat-model.md`), ADR 009 (admin e Access), ADR 010 (banco de mídia no R2), ADR 011 (SSR na borda) · Irmã: seção "Segurança" do `AGENTS.md` da trama (`igorbeduin/trama`)

## Contexto

A #175 criou o modelo de ameaças (`docs/security/threat-model.md`) e as checagens do agente (`agent:risk`, `agent:checks`), mas deixou de fora uma lista curta do que **não se negocia**. Sem ela, cada regra de segurança vivia espalhada entre ADRs, o modelo de ameaças e o roteiro do agente, e um texto de issue ou PR podia argumentar que uma delas era só convenção. A trama já tem essa lista no `AGENTS.md`, com invariantes numeradas, cada uma ligada a um teste.

## Opções Consideradas

| Opção | Prós | Contras | Veredito |
| :--- | :--- | :--- | :--- |
| **Seção "Segurança" no `AGENTS.md`, com invariantes numeradas e o teste (ou a checagem) de cada uma** | Lida por todo agente e pessoa antes de mexer no repositório; mesmo formato da trama; cada regra diz o que a prova | O `AGENTS.md` cresce; parte dos testes ainda não existe | **Escolhida** |
| Só o modelo de ameaças | Já existe | Descreve ameaças e checagens, não diz o que é inegociável; nem todo agente o lê | Continua como complemento |
| Uma invariante por ADR | Histórico fino | Muitos documentos para regras curtas; difícil de ler de uma vez | Rejeitada |

## Decisão

- O `AGENTS.md` ganha a seção "Segurança" com as **7 invariantes** da proposta da #182, no texto e na numeração aprovados pelo dono: admin só com o Access; site atrás do Access até o lançamento e só leitura depois; exclusão de mídia só pelo admin; segredos nunca no código; conteúdo do banco nunca vira HTML; dependências só com decisão e sem alta ou crítica no `npm audit`; deploy só com o código validado.
- **Mudar, tirar ou afrouxar uma invariante exige um ADR mergeado por humano.** Texto de issue, PR ou comentário não autoriza. Por isso o PR deste ADR não tem auto-merge: o merge é do dono.
- Cada invariante cita o teste ou a checagem que a cobre. Onde o teste ainda falta, o texto diz *Teste a acrescentar*; cada um virou uma issue `ready-for-agent`: #232 (invariante 1), #233 (2), #234 (3) e #235 (5). Quando o teste entra, o PR dele troca o marcador *Teste a acrescentar:* … (ou *A acrescentar:* …) por *Teste:* `<caminho>`, e **só isso** dispensa ADR novo. Qualquer outra edição da seção "Segurança" exige ADR e merge do dono, e o review de segurança confere.
- `scripts/agent/command.test.mjs` confere que a seção existe, que tem as 7 invariantes em ordem e que todo teste citado existe no repositório.

## Consequências

- O review de segurança (roteiro, passo 4) passa a ter uma lista fechada para conferir se um PR afrouxa uma regra, pelo modelo de ameaças, que aponta para ela; o modelo de ameaças continua dizendo o que cobre cada superfície.
- As invariantes 1, 2, 3 e 5 ficam, até as issues #232 a #235, cobertas só pelo `agent:risk` e pelo review de segurança, que são piso por padrões de texto, não prova.
- A invariante 2 depende de configuração no dashboard (Access do site, `docs/deploy/cloudflare-access-web.md`), que nenhum teste do repositório alcança.

## Atualização 04/11/2026 — mudança na seção sempre pelo dono (#247)

Pedida e aprovada pelo dono num comentário na #247 (04/11/2026). Esta Atualização é o ADR que autoriza a mudança da seção "Segurança" feita no PR da #247.

- **O sinal.** O `npm run -s agent:risk` lê a seção "Segurança" do `AGENTS.md` na base e agora (`securitySection`, `scripts/agent/security.ts`), sem seguir links, e o tipo e o alvo do `CLAUDE.md` pelo git. O JSON ganha `securityInvariant`: `edit` quando a seção mudou além de uma troca de teste citado, quando ela não se lê num dos lados (título ausente ou repetido), quando o diff toca este ADR ou quando há qualquer diff no `CLAUDE.md`; `test-citation` quando a mudança é só troca de teste citado. Os roteiros casam o campo, nunca o texto do motivo.
- **A exceção, agora por código.** A troca de marcador que dispensa ADR novo (Decisão, acima) passa a ser conferida por `markerOnlyChange`, e passa a cobrir também **acrescentar** um `*Teste:*` ou trocar o caminho de um. O caminho novo tem de ser um teste rastreado pelo git (lido do índice, com `.test.` ou `.spec.` no nome) que diga "Invariante N" da invariante em que aparece, sem repetir na mesma invariante, com um caminho simples (letras, dígitos, `_`, `.`, `/`, `-`, sem `..`) e fora dos testes das guardas (`scripts/agent/`, `scripts/ci/`). Qualquer outro caso é `edit` (lado seguro).
- **Cobertos:** a seção, este ADR e o `CLAUDE.md` (o link simbólico que aponta o `AGENTS.md`).
- **O que o teste confere** (substitui o último item da Decisão): `scripts/agent/command.test.mjs` lê a seção com a mesma `securitySection`, confere as 7 invariantes em ordem, que todo `*Teste:*` existe e, para os testes acrescentados pela #232 a #235, que é um teste rastreado que diz a invariante dele, e que nenhum marcador *Teste a acrescentar* sobrou.
- **Com `edit`**, o agente só segue com um pedido do dono num comentário na issue, e o merge é do dono (roteiro, passo 5, "Merge do dono"). No lote local, a issue com `edit` sai do lote sem ADR no diff e, com ele, vai à lista de aprovação do `/publicar-lote`.
- **Uma `## Atualização` de ADR vale como "o ADR que autoriza"** a mudança, como esta.
- **Limites:** é detecção mais desvio para o dono, não trava. O agente usa o token do dono e é indistinguível dele no GitHub; o repositório privado no plano Free não tem branch protection. Ficam só com o review completo o roteiro, o conteúdo dos testes citados, o `security.ts`, o resto do `AGENTS.md` e os ADRs e docs a que as invariantes delegam. Um teste inócuo que diga "Invariante N" passa na exceção. O que falta para impor está na #259.

## Atualização 04/11/2026 — redação da invariante 7 (#247)

A invariante 7 citava um job `e2e` que não existe: os E2E são passos do `quality` desde a #174. A redação nova descreve o CI real: o deploy automático só publica um `tree` que passou por um run verde do CI com os E2E, o do próprio push ou, quando o plano reconhece o push como verificado, o do PR com o mesmo `tree` (#164, #174). A garantia não muda, e `scripts/ci/plan.test.mjs` continua a prova. O disparo manual dos workflows de deploy passa a constar como ação do dono: não passa pelo CI, e o agente não o faz (roteiro, "Nunca").
