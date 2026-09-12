# ADR 007: Formato da Mídia de Fundo no Hover (GIF em `<img>`)

> Registrado retroativamente na auditoria de 02/08/2026. A troca aconteceu durante a Milestone 4 mas nunca foi documentada, e por isso o [ADR 003](./003-gsap-video-hover-race-conditions.md) e a spec M4-05 descrevem até hoje um mecanismo que o código não usa.

## Contexto

O comportamento de produto é: ao passar o cursor sobre o título de um Case nas rotas `/branding` e `/trabalhos`, uma prévia em movimento ocupa o fundo da tela inteira; ao sair, ela desaparece.

O ADR 003 e a spec M4-05 especificaram esse recurso como um elemento `<video>` HTML5 alimentado por arquivos MP4, com todo o cuidado de concorrência que isso exige (guarda de Promise no `play()`/`pause()`). Os arquivos MP4 correspondentes chegaram a ser produzidos e ainda estão versionados em `public/videos/`.

Na implementação, porém, o `GlobalBackgroundVideo.astro` acabou renderizando uma tag `<img>` alimentada por GIFs em `public/videos/hover/`. A auditoria não encontrou registro escrito do motivo da troca, e ela é reconstruída aqui a partir do código e dos artefatos: o `scripts/optimize-assets.js` copia os GIFs de origem diretamente para `public/videos/hover/`, sem etapa de conversão para MP4, enquanto o pipeline de conversão descrito na M4-07 (via `ffmpeg`) nunca foi automatizado.

## Opções Consideradas

| Opção | Prós | Contras |
| :--- | :--- | :--- |
| **`<video>` + MP4** (o que os ADRs previam) | Arquivo drasticamente menor (~90% de redução); controle fino de reprodução; decodificação acelerada por hardware. | Exige guarda de Promise em `play()`/`pause()`; políticas de autoplay variam por navegador; precisa de `muted` e `playsinline`; exige etapa de build com `ffmpeg`. |
| **`<img>` + GIF** (o que está no código) | Nenhuma API assíncrona envolvida — não existe a classe de race condition do `play()`/`pause()`; começa a animar sozinho; imune a política de autoplay. | Arquivos muito maiores; sem controle de reprodução (não dá para pausar nem buscar); pior eficiência de decodificação; paleta limitada a 256 cores. |
| `<video>` + WebM | Menor ainda que MP4. | Suporte irregular em Safari em algumas versões. |

## Decisão

**Manter o formato atual — GIF renderizado em `<img>` — e documentar a troca**, em vez de reverter o código para `<video>`.

A decisão é conservadora e preserva o comportamento em produção. Ela reconhece um ganho real e não intencional: ao eliminar a API assíncrona de mídia, a implementação atual **elimina por construção** a exceção `"The play() request was interrupted by a call to pause()"`, que foi a motivação original do ADR 003.

Isso **não** significa que a opção MP4 foi descartada em definitivo. A avaliação de custo de banda (os GIFs de origem chegam a 21 MB) permanece pendente e está registrada na Milestone 7 do `PROJECT_HUB.md`. *Atualização 11/08/2026 (7.7):* dono do projeto **adiou** a escolha A/B até a mídia real chegar. Tracking desse item foi congelado em 12/09/2026; ver docs/history/milestones-archive.md. Não reabrir como issue a menos que o dono peça.

## Consequências

- **A decisão 3 do ADR 003 (Promise Handling) fica inaplicável** enquanto este ADR valer. O trecho segue no ADR 003 como referência caso o projeto volte ao `<video>`.
- O nome do componente (`GlobalBackgroundVideo`) e do elemento (`#global-bg-video`) **não corresponde mais ao meio usado**. Os nomes foram mantidos porque renomeá-los tocaria componente, seletores CSS, testes e três documentos, sem ganho funcional. O glossário de CONTEXT.md define Background Player pelo papel, não pelo formato.
- As páginas `/branding` e `/trabalhos` fazem `<link rel="preload" as="image">` dos GIFs — correto para o formato atual, mas divergente da spec M5-02, que previa `as="video"` com `type="video/mp4"`. A spec foi anotada.
- Os MP4 em `public/videos/` (`catarine.mp4`, `langart.mp4`, `leticia.mp4`, `dummy.mp4`, `estudo3.mp4`, `projeto2.mp4`, `trabalho1.mp4`) **não são referenciados por nenhum arquivo de `src/`**. São resíduo da abordagem anterior. A remoção foi encaminhada como pendência, e não executada, porque apagar mídia versionada é irreversível sem consulta ao dono do projeto.
- O peso da rota é maior do que o planejado na M5-02. Nenhuma medição de Core Web Vitals foi feita para quantificar o impacto — também registrado na Milestone 7.
