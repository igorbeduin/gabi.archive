# ADR 003: GSAP Video Hover e Race Conditions

## Contexto
Durante a PoC do sistema de hover em listagens de projetos (ex: rotas `branding.astro` e `trabalhos.astro`), foi identificada uma vulnerabilidade severa envolvendo **Race Conditions** no player de vídeo.
O modelo arquitetural propõe um componente central `GlobalBackgroundVideo` que reage aos eventos disparados pelos componentes `VideoHoverTrigger` quando o usuário passa o cursor do mouse sobre o nome de um projeto.
Como a interface reage muito rapidamente aos movimentos do mouse, eventos contínuos e velozes de `mouseenter` e `mouseleave` sobre múltiplos triggers acionam solicitações simultâneas ou sobrepostas de `.play()` e `.pause()` na API nativa do HTML5 Video, bem como interrupções em animações GSAP de `opacity`. Isso gera exceções do navegador ("The play() request was interrupted by a call to pause()") e deixa a opacidade do vídeo presa em estados intermediários.

## Opções Consideradas

| Opção | Descrição | Veredito |
| :--- | :--- | :--- |
| Um elemento de mídia por card | Cada `ProjectCard` teria seu próprio `<video>`, evitando concorrência por um recurso compartilhado. | **Rejeitada.** Dezenas de vídeos decodificando em paralelo estouram a memória de GPU e multiplicam o payload da rota. |
| Player global único + eventos | Um só elemento de mídia no fundo, alimentado por `CustomEvent` disparado pelos triggers. | **Escolhida.** Custo de memória constante, independente da quantidade de cards. |
| Trocar `src` sem debounce | Reagir imediatamente a todo `mouseenter` / `mouseleave`. | **Rejeitada.** Atravessar a lista com o cursor dispararia dezenas de ciclos play/pause, gerando exceções e flicker. |
| Bloquear novo hover até a transição terminar | Ignorar pedidos enquanto um fade estiver em curso. | **Rejeitada.** Torna a interface perceptivelmente lenta; a saída correta é *sobrescrever* a transição anterior (`overwrite: true`), não enfileirar. |

## Decisões

Para garantir resiliência e estabilidade, estabelecemos o seguinte padrão de controle de concorrência:

1. **Desacoplamento Global:**
   Existirá apenas UM componente de vídeo no fundo (o `GlobalBackgroundVideo`) e ele lidará com as requisições de forma fila/debounce, ignorando pedidos de reprodução que venham de `VideoHoverTrigger` se já estiver processando uma transição, ou abortando transições de saída caso uma nova de entrada ocorra.

2. **Debounce e Estado "Lock" via GSAP:**
   Uso do GSAP `overwrite: true` ou `overwrite: "auto"` nas chamadas de animação do `GlobalBackgroundVideo`. Sempre que uma nova animação for chamada, ela deve matar imediatamente qualquer tween conflitante anterior garantindo que a opacidade atinja 0 ou 1 corretamente.

3. **Promise Handling no Play/Pause do Vídeo:**
   O método nativo `.play()` retorna uma Promise. Nunca chamaremos `.pause()` sem antes verificar se o `.play()` foi resolvido.
   ```javascript
   let playPromise;
   
   function startVideo() {
       playPromise = videoElement.play();
   }
   
   function stopVideo() {
       if (playPromise !== undefined) {
           playPromise.then(_ => {
               videoElement.pause();
           }).catch(error => {
               // Auto-play was prevented ou interrupção, podemos ignorar.
           });
       }
   }
   ```

4. **Gerenciador de Timeout para MouseLeave (Hover Intent):**
   Implementar um pequeno atraso (ex: 50ms - 100ms) no `mouseleave` do `VideoHoverTrigger`. Se o usuário apenas "esbarrar" no texto e tirar o mouse muito rápido, não deve nem iniciar o ciclo completo de vídeo, economizando recursos.

## Consequências
- A lógica do `GlobalBackgroundVideo` se tornará mais complexa, agindo como um *State Machine* lidando com Promises de mídia nativa.
- GSAP será utilizado não apenas para animar a opacidade, mas como o controlador oficial da fila de transições de UI, mantendo o DOM síncrono com o estado visual.
- Fica proibido instanciar vídeos independentes dentro dos `ProjectCard`s para evitar vazamento de memória e sobrecarga de decodificação da GPU. Todo o payload de fundo é delegado ao Componente Global.

## Estado da Implementação

*Registrado na auditoria intermediária de 02/08/2026.*

O padrão foi implementado, mas **o meio de reprodução mudou**: o `GlobalBackgroundVideo.astro` renderiza hoje uma tag `<img>` alimentada com GIFs (`/videos/hover/*.gif`), e não um `<video>` com MP4. A motivação e as implicações dessa troca estão registradas em [ADR 007](./007-background-media-format.md).

Consequência direta para este ADR: **a decisão 3 (Promise Handling no Play/Pause) não se aplica ao código atual**. Um `<img>` animado não expõe `play()` / `pause()` e, portanto, não existe a Promise que precisaria ser protegida. O trecho de código da decisão 3 permanece neste documento como registro do padrão a ser adotado caso o projeto volte a usar `<video>` (ver ADR 007 e o arquivo histórico `docs/history/milestones-archive.md`, item 7.7 congelado).

As demais decisões estão ativas:

| Decisão | Estado | Evidência |
| :--- | :--- | :--- |
| 1. Player global único | **Implementada** | `src/components/ui/GlobalBackgroundMedia/GlobalBackgroundMedia.astro`, montado uma única vez no `Layout.astro` com `transition:persist="global-video-player"`. |
| 2. Debounce e lock via GSAP | **Implementada** | `gsap.killTweensOf()` + `overwrite: true` nos fades de entrada e saída. O guard de reentrada usa uma flag explícita de intenção (`isVisible`) em vez de ler a opacidade corrente — ler `gsap.getProperty(el, 'opacity')` no meio de um fade devolve valores intermediários e deixa o guard passar indevidamente. |
| 3. Promise handling | **Não aplicável** | Ver acima. |
| 4. Hover intent (debounce de saída) | **Implementada** | `HOVER_DEBOUNCE_MS = 80` em `src/components/ui/VideoHoverTrigger/VideoHoverTrigger.astro`. |

*18/11/2026 (#550):* o GSAP do player global é baixado sob demanda (`lib/lazy-gsap.ts`). O primeiro `video-play` espera o GSAP chegar, em paralelo com a imagem, e confere de novo a intenção (`currentSrc`/`isVisible`) antes do fade; depois disso o caminho volta a ser síncrono, como nas decisões acima.

### Correção aplicada na auditoria

O timer de debounce era declarado **por trigger**, dentro do `forEach`. Isso reabria a race condition que o ADR pretendia fechar: ao mover o cursor diretamente de um card para o vizinho, o `mouseleave` do primeiro agendava um `video-stop` que era entregue *depois* do `video-play` do segundo, apagando o vídeo recém-solicitado. O timer passou a ser compartilhado por todos os triggers da página, de modo que qualquer `mouseenter` cancela a saída pendente de qualquer outro card.

Além disso, os listeners de hover passaram a ser idempotentes (marca `data-hover-bound`), porque a inicialização roda a cada `astro:page-load` e podia registrar o mesmo par de listeners mais de uma vez no mesmo nó.
