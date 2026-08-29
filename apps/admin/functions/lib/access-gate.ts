export function denyIfAccessJwtMissing(
  request: Request,
  env: { REQUIRE_CF_ACCESS?: string }
): Response | null {
  if (env.REQUIRE_CF_ACCESS !== '1' && env.REQUIRE_CF_ACCESS !== 'true') {
    return null;
  }
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  if (jwt) {
    return null;
  }
  return new Response(JSON.stringify({ error: 'Access JWT ausente.' }), {
    status: 401,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
