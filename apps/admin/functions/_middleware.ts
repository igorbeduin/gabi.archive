import { type AccessGateEnv, denyIfAccessJwtInvalid } from './lib/access-gate';
import { type MetricsDataset, opOf, withAdminMetrics } from './lib/metrics';

export async function onRequest(context: {
  request: Request;
  next: () => Promise<Response>;
  env: AccessGateEnv & { GABI_BACKEND?: MetricsDataset };
  waitUntil?: (promise: Promise<unknown>) => void;
}): Promise<Response> {
  const denied = await denyIfAccessJwtInvalid(context.request, context.env);
  if (denied) {
    return denied;
  }
  // Métricas das operações que gravam ou apagam (#160, ADR 015), só depois do Access.
  const op = opOf(context.request.method, new URL(context.request.url).pathname);
  if (!op) {
    return context.next();
  }
  return withAdminMetrics(
    op,
    context.env.GABI_BACKEND,
    () => context.next(),
    context.waitUntil?.bind(context)
  );
}
