import { type AccessJwtConfig, verifyAccessJwt } from './access-jwt';

export interface AccessGateEnv {
  REQUIRE_CF_ACCESS?: string;
  /** `<team>.cloudflareaccess.com` */
  CF_ACCESS_TEAM_DOMAIN?: string;
  /** Application Audience (AUD) tag of the admin's Access app. */
  CF_ACCESS_AUD?: string;
}

function deny(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/**
 * Second lock behind Cloudflare Access (#47). With `REQUIRE_CF_ACCESS` on,
 * the request needs a valid Access JWT for this app; a missing team domain or
 * AUD fails closed instead of letting everything through.
 */
export async function denyIfAccessJwtInvalid(
  request: Request,
  env: AccessGateEnv,
  options: Pick<AccessJwtConfig, 'now' | 'fetchCerts'> = {}
): Promise<Response | null> {
  if (env.REQUIRE_CF_ACCESS !== '1' && env.REQUIRE_CF_ACCESS !== 'true') {
    return null;
  }
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!jwt) {
    return deny(401, 'Access JWT ausente.');
  }
  if (!env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) {
    return deny(500, 'Configuração do Access ausente (CF_ACCESS_TEAM_DOMAIN / CF_ACCESS_AUD).');
  }
  const valid = await verifyAccessJwt(jwt, {
    teamDomain: env.CF_ACCESS_TEAM_DOMAIN,
    aud: env.CF_ACCESS_AUD,
    ...options,
  });
  return valid ? null : deny(403, 'Access JWT inválido.');
}
