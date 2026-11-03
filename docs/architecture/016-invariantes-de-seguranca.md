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
