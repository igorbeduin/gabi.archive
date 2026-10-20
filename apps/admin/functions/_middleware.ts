import { type AccessGateEnv, denyIfAccessJwtInvalid } from './lib/access-gate';

export async function onRequest(context: {
  request: Request;
  next: () => Promise<Response>;
  env: AccessGateEnv;
}): Promise<Response> {
  const denied = await denyIfAccessJwtInvalid(context.request, context.env);
  if (denied) {
    return denied;
  }
  return context.next();
}
