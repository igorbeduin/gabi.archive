import type { Route } from '@playwright/test';

/**
 * PNG 1×1 dos E2E do admin: miniaturas, fundos de hover e uploads de teste (#651).
 * É a única cópia do base64 no admin; `scripts/ci/tiny-png-fixture.test.mjs` só aceita
 * o PNG 1×1 neste arquivo e na fixture do catálogo.
 */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

type RouteHandler = (route: Route) => unknown;

/**
 * Interceptação de leitura (mídia, `catalogs/*.json`, APIs de leitura): responde só ao `GET`
 * (#651). Qualquer outro método vai com `route.fallback()` para o próximo handler que casa
 * com a URL (o Playwright tenta do mais recente ao mais antigo), e só chega à rede se nenhum
 * outro o atender. É o mesmo encadeamento das rotas de escrita das specs: um mock de PUT
 * registrado antes continua recebendo o PUT, e uma escrita futura numa URL parecida não
 * ganha um 200 falso desta rota. `scripts/ci/e2e-read-routes.test.mjs` reprova rota de
 * leitura sem este filtro.
 */
export function getOnly(handler: RouteHandler): (route: Route) => Promise<void> {
  return async (route) => {
    if (route.request().method() !== 'GET') {
      await route.fallback();
      return;
    }
    await handler(route);
  };
}

/** Responde a imagem pedida com o PNG 1×1 (só no `GET`): a miniatura não depende do R2. */
export const fulfillTinyImage = getOnly((route) =>
  route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG })
);
