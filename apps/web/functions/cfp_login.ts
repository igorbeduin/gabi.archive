import { CFP_COOKIE_MAX_AGE } from './constants';
import { getCookieKeyValue, sha256 } from './utils';

export async function onRequestPost(context: {
  request: Request;
  env: { CFP_PASSWORD?: string };
}): Promise<Response> {
  const { request, env } = context;
  if (!env.CFP_PASSWORD) {
    return new Response('Password protection not configured', { status: 503 });
  }

  const body = await request.formData();
  const password = body.get('password')?.toString() ?? '';
  const redirect = body.get('redirect')?.toString() || '/';
  const hashedPassword = await sha256(password);
  const hashedCfpPassword = await sha256(env.CFP_PASSWORD);
  const redirectPath = redirect.startsWith('/') ? redirect : '/';

  if (hashedPassword === hashedCfpPassword) {
    const cookieKeyValue = await getCookieKeyValue(env.CFP_PASSWORD);
    return new Response(null, {
      status: 302,
      headers: {
        'Set-Cookie': `${cookieKeyValue}; Max-Age=${CFP_COOKIE_MAX_AGE}; Path=/; HttpOnly; Secure; SameSite=Lax`,
        'Cache-Control': 'no-cache',
        Location: redirectPath,
      },
    });
  }

  return new Response(null, {
    status: 302,
    headers: {
      'Cache-Control': 'no-cache',
      Location: `${redirectPath}?error=1`,
    },
  });
}
