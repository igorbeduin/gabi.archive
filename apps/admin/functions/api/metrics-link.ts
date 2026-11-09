import { metricsHref } from '../../src/lib/metrics-link';
import { json } from '../lib/bucket';

/**
 * URL do painel de métricas para o item "Métricas" do menu (#162). Passa pelo Access do
 * `_middleware.ts` como as outras rotas. `url: null` = item escondido.
 */
export function onRequestGet(context: { env: { METRICS_URL?: string } }): Response {
  return json({ url: metricsHref(context.env.METRICS_URL) });
}
