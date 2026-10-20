import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { denyIfAccessJwtInvalid } from '../../functions/lib/access-gate';
import { resetAccessCertsCache, verifyAccessJwt } from '../../functions/lib/access-jwt';

const TEAM = 'gabi-archive.cloudflareaccess.com';
const AUD = 'aud-admin';
const NOW = 1_800_000_000;

let privateKey: CryptoKey;
let publicJwk: JsonWebKey & { kid: string };
let otherPrivateKey: CryptoKey;

function b64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let binary = '';
  for (const byte of raw) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sign(
  payload: Record<string, unknown>,
  { key = privateKey, kid = 'k1' }: { key?: CryptoKey; kid?: string } = {}
): Promise<string> {
  const head = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(`${head}.${body}`)
  );
  return `${head}.${body}.${b64url(new Uint8Array(signature))}`;
}

const validClaims = () => ({
  aud: [AUD],
  iss: `https://${TEAM}`,
  exp: NOW + 3600,
  iat: NOW - 10,
  email: 'beduinigor@gmail.com',
});

const fetchCerts = async () => ({ keys: [publicJwk] });
const config = { teamDomain: TEAM, aud: AUD, now: NOW, fetchCerts };

beforeAll(async () => {
  const algorithm = {
    name: 'RSASSA-PKCS1-v1_5',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  };
  const pair = (await crypto.subtle.generateKey(algorithm, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  privateKey = pair.privateKey;
  publicJwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  const other = (await crypto.subtle.generateKey(algorithm, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  otherPrivateKey = other.privateKey;
});

beforeEach(() => resetAccessCertsCache());

describe('verifyAccessJwt', () => {
  it('accepts a token signed by the team for this app', async () => {
    expect(await verifyAccessJwt(await sign(validClaims()), config)).toBe(true);
  });

  it('accepts a string aud', async () => {
    expect(await verifyAccessJwt(await sign({ ...validClaims(), aud: AUD }), config)).toBe(true);
  });

  it('rejects another app, another issuer and an expired token', async () => {
    expect(await verifyAccessJwt(await sign({ ...validClaims(), aud: ['other'] }), config)).toBe(
      false
    );
    expect(
      await verifyAccessJwt(
        await sign({ ...validClaims(), iss: 'https://evil.cloudflareaccess.com' }),
        config
      )
    ).toBe(false);
    expect(await verifyAccessJwt(await sign({ ...validClaims(), exp: NOW - 3600 }), config)).toBe(
      false
    );
  });

  it('rejects a forged signature, an unknown kid and garbage', async () => {
    expect(await verifyAccessJwt(await sign(validClaims(), { key: otherPrivateKey }), config)).toBe(
      false
    );
    expect(await verifyAccessJwt(await sign(validClaims(), { kid: 'nope' }), config)).toBe(false);
    const token = await sign(validClaims());
    const [h, , s] = token.split('.');
    const tampered = `${h}.${b64url(JSON.stringify({ ...validClaims(), email: 'x@y.z' }))}.${s}`;
    expect(await verifyAccessJwt(tampered, config)).toBe(false);
    expect(await verifyAccessJwt('not-a-jwt', config)).toBe(false);
  });

  it('fails closed when the certs cannot be loaded', async () => {
    const down = async () => {
      throw new Error('down');
    };
    expect(await verifyAccessJwt(await sign(validClaims()), { ...config, fetchCerts: down })).toBe(
      false
    );
  });
});

describe('denyIfAccessJwtInvalid', () => {
  const env = { REQUIRE_CF_ACCESS: '1', CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: AUD };
  const request = (jwt?: string) =>
    new Request('https://admin.test/api/catalogs/archive', {
      headers: jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {},
    });

  it('lets everything through when Access is off (local dev)', async () => {
    expect(await denyIfAccessJwtInvalid(request(), {})).toBeNull();
  });

  it('401 without the header, 403 for a header that does not verify', async () => {
    expect((await denyIfAccessJwtInvalid(request(), env, { now: NOW, fetchCerts }))?.status).toBe(
      401
    );
    expect(
      (await denyIfAccessJwtInvalid(request('anything'), env, { now: NOW, fetchCerts }))?.status
    ).toBe(403);
  });

  it('fails closed (500) when team domain or AUD is missing', async () => {
    const res = await denyIfAccessJwtInvalid(request(await sign(validClaims())), {
      REQUIRE_CF_ACCESS: '1',
    });
    expect(res?.status).toBe(500);
  });

  it('passes a valid token', async () => {
    expect(
      await denyIfAccessJwtInvalid(request(await sign(validClaims())), env, {
        now: NOW,
        fetchCerts,
      })
    ).toBeNull();
  });
});
