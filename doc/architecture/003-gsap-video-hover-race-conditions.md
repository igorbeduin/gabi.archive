# ADR 003: GSAP Video Hover e Race Conditions

## Contexto
Durante a PoC do sistema de hover em listagens de projetos (ex: rotas `branding.astro` e `trabalhos.astro`), foi identificada uma vulnerabilidade severa envolvendo **Race Conditions** no player de vídeo.
O modelo arquitetural propõe um componente central `GlobalBackgroundVideo` que reage aos eventos disparados pelos componentes `VideoHoverTrigger` quando o usuário passa o cursor do mouse sobre o nome de um projeto.
Como a interface reage muito rapidamente aos movimentos do mouse, eventos contínuos e velozes de `mouseenter` e `mouseleave` sobre múltiplos triggers acionam solicitações simultâneas ou sobrepostas de `.play()` e `.pause()` na API nativa do HTML5 Video, bem como interrupções em animações GSAP de `opacity`. Isso gera exceções do navegador ("The play() request was interrupted by a call to pause()") e deixa a opacidade do vídeo presa em estados intermediários.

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
