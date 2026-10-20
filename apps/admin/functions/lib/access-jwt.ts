/**
 * Verifies the Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`) the edge
 * attaches to every request that passed the Access policy (#47): RS256
 * signature against the team's public keys, `aud` (the app's AUD tag), `iss`
 * (the team domain) and expiry. Web Crypto only, so it runs in Pages Functions
 * and in Node tests without dependencies.
 */

type AccessJwk = JsonWebKey & { kid?: string };

export type AccessJwtConfig = {
  /** `gabi-archive.cloudflareaccess.com` */
  teamDomain: string;
  /** Application Audience (AUD) tag of the Access app. */
  aud: string;
  /** Seconds since epoch; injectable for tests. */
  now?: number;
  /** Loads `https://<team>/cdn-cgi/access/certs`; injectable for tests. */
  fetchCerts?: (url: string) => Promise<{ keys: AccessJwk[] }>;
};

const CLOCK_SKEW_SECONDS = 60;
const CERTS_TTL_MS = 10 * 60 * 1000;

let certsCache: { url: string; keys: AccessJwk[]; at: number } | null = null;

export function resetAccessCertsCache(): void {
  certsCache = null;
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlToBytes(part))) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function defaultFetchCerts(url: string): Promise<{ keys: AccessJwk[] }> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Access certs: ${res.status}`);
  }
  return (await res.json()) as { keys: AccessJwk[] };
}

async function loadKeys(config: AccessJwtConfig, force = false): Promise<AccessJwk[]> {
  const url = `https://${config.teamDomain}/cdn-cgi/access/certs`;
  const fresh = certsCache && certsCache.url === url && Date.now() - certsCache.at < CERTS_TTL_MS;
  if (fresh && !force && certsCache) {
    return certsCache.keys;
  }
  const { keys } = await (config.fetchCerts || defaultFetchCerts)(url);
  certsCache = { url, keys: Array.isArray(keys) ? keys : [], at: Date.now() };
  return certsCache.keys;
}

/** `true` only for a token signed by the team, for this app, not expired. */
export async function verifyAccessJwt(token: string, config: AccessJwtConfig): Promise<boolean> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return false;
  }
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  const header = decodeJson(headerPart);
  const payload = decodeJson(payloadPart);
  if (!header || !payload || header.alg !== 'RS256' || typeof header.kid !== 'string') {
    return false;
  }

  const now = config.now ?? Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(config.aud)) {
    return false;
  }
  if (payload.iss !== `https://${config.teamDomain}`) {
    return false;
  }
  if (typeof payload.exp !== 'number' || payload.exp < now - CLOCK_SKEW_SECONDS) {
    return false;
  }
  if (typeof payload.nbf === 'number' && payload.nbf > now + CLOCK_SKEW_SECONDS) {
    return false;
  }

  let keys: AccessJwk[];
  try {
    keys = await loadKeys(config);
    if (!keys.some((key) => key.kid === header.kid)) {
      keys = await loadKeys(config, true); // keys rotate
    }
  } catch {
    return false;
  }
  const jwk = keys.find((key) => key.kid === header.kid);
  if (!jwk) {
    return false;
  }

  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    return await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      base64UrlToBytes(signaturePart),
      new TextEncoder().encode(`${headerPart}.${payloadPart}`)
    );
  } catch {
    return false;
  }
}
