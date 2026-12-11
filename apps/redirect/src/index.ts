/**
 * Worker de redirecionamento 301 (#682): o endereço antigo do site
 * (`gabi-archive.beduinigor.workers.dev`, na conta antiga) responde a toda requisição com 301
 * para o domínio novo, com o mesmo caminho e a mesma query, para não quebrar links nem o que o
 * Google indexou. Sem bindings: não lê o R2 nem grava métricas. A lógica está em `redirect.ts`.
 */
import { redirectResponse } from './redirect';

export default {
  fetch(request: Request): Response {
    return redirectResponse(request);
  },
};
