import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEDIA_CACHE_CONTROL, putObject } from '../scripts/lib/r2.ts';

/**
 * O PUT pela API REST (`putViaRest`, usado com token por `db:ingest`, `db:push`, `db:reindex`,
 * `db:copies` e `db:migrate-locales`) manda o `Cache-Control` padrão. A API ignora o
 * `cf-r2-cache-control` sem erro, e o objeto ficava sem o metadado (#829).
 */
describe('putObject over the REST API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the standard Cache-Control header, never cf-r2-cache-control (#829)', async () => {
    const sent: { url: string; headers: Headers }[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
      sent.push({ url: String(input), headers: new Headers(init.headers) });
      return new Response('{"success":true}', { status: 200 });
    });

    await putObject(
      { bucket: 'gabi-archive-media', accountId: 'conta', token: 'token' },
      'archive/peca.jpg',
      new Uint8Array([1, 2, 3]),
      'image/jpeg'
    );

    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/conta/r2/buckets/gabi-archive-media/objects/archive/peca.jpg'
    );
    expect(sent[0].headers.get('cache-control')).toBe(MEDIA_CACHE_CONTROL);
    expect(sent[0].headers.get('content-type')).toBe('image/jpeg');
    expect(sent[0].headers.has('cf-r2-cache-control')).toBe(false);
  });
});
