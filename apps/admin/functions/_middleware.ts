import { denyIfAccessJwtMissing } from './lib/access-gate';

interface Env {
  REQUIRE_CF_ACCESS?: string;
}

export async function onRequest(context: {
  request: Request;
  next: () => Promise<Response>;
  env: Env;
}): Promise<Response> {
  const denied = denyIfAccessJwtMissing(context.request, context.env);
  if (denied) {
    return denied;
  }
  return context.next();
}
