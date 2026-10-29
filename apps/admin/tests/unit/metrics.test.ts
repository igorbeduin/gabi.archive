import { describe, expect, it } from 'vitest';
import { onRequest } from '../../functions/_middleware';
import { adminPoint, type DataPoint, itemsOf, opOf } from '../../functions/lib/metrics';

// Métricas de back do admin (#160, ADR 015): operações que gravam ou apagam, nada sensível.
const sink = () => {
  const points: DataPoint[] = [];
  return { points, dataset: { writeDataPoint: (p: DataPoint) => points.push(p) } };
};

describe('opOf e itemsOf', () => {
  it('só operações que gravam ou apagam; leituras não', () => {
    expect(opOf('POST', '/api/media/prune')).toBe('prune');
    expect(opOf('POST', '/api/media/upload')).toBe('upload');
    expect(opOf('POST', '/api/db/reindex')).toBe('reindex');
    expect(opOf('PUT', '/api/catalogs/archive')).toBe('save');
    expect(opOf('PUT', '/api/config/site')).toBe('save');
    expect(opOf('DELETE', '/api/showcase/x')).toBe('delete');
    expect(opOf('DELETE', '/api/media')).toBe('delete');
    // Rota que não existe não vira operação.
    expect(opOf('DELETE', '/api/catalogs/archive')).toBeNull();
    expect(opOf('GET', '/api/catalogs/archive')).toBeNull();
    expect(opOf('POST', '/api/db/check')).toBeNull();
  });

  it('itens afetados pela resposta', () => {
    expect(itemsOf('prune', { deleted: ['a', 'b'], kept: [], failed: [] })).toBe(2);
    expect(itemsOf('reindex', { success: true, projects: 4, archive: 10 })).toBe(14);
    expect(itemsOf('save', null)).toBe(1);
    expect(itemsOf('prune', {})).toBe(-1);
    expect(itemsOf('reindex', { success: true })).toBe(-1);
  });

  it('o evento segue o ADR e não leva chave de objeto, e-mail nem IP', () => {
    expect(adminPoint('prune', 200, 30, 2)).toEqual({
      indexes: ['prune'],
      blobs: ['admin', 'prune', 'ok'],
      doubles: [30, 200, 2],
    });
    expect(adminPoint('upload', 500, 5, 1).blobs[2]).toBe('erro');
    // Prune com falha parcial (200 com `failed`) conta como erro.
    expect(adminPoint('prune', 200, 5, 0, true).blobs[2]).toBe('erro');
  });
});

describe('_middleware com métricas', () => {
  const call = async (
    method: string,
    path: string,
    response: () => Promise<Response>,
    dataset?: { writeDataPoint(p: DataPoint): void },
    extraEnv: Record<string, string> = {}
  ) => {
    const pending: Promise<unknown>[] = [];
    const result = await onRequest({
      request: new Request(`https://admin.example${path}`, {
        method,
        headers: { 'cf-access-authenticated-user-email': 'gabi@example.com' },
      }),
      next: response,
      env: { ...(dataset ? { GABI_BACKEND: dataset } : {}), ...extraEnv },
      waitUntil: (p) => pending.push(p),
    });
    await Promise.all(pending);
    return result;
  };

  it('prune grava os itens apagados depois de responder, sem mexer no corpo', async () => {
    const { points, dataset } = sink();
    const result = await call(
      'POST',
      '/api/media/prune',
      async () => Response.json({ deleted: ['media/a.jpg', 'media/b.jpg'], kept: [], failed: [] }),
      dataset
    );
    expect(await result.json()).toEqual({
      deleted: ['media/a.jpg', 'media/b.jpg'],
      kept: [],
      failed: [],
    });
    expect(points).toHaveLength(1);
    expect(points[0]?.blobs).toEqual(['admin', 'prune', 'ok']);
    expect(points[0]?.doubles[2]).toBe(2);
    expect(JSON.stringify(points)).not.toContain('media/');
  });

  it('leitura não grava; WAE que falha não derruba a operação', async () => {
    const { points, dataset } = sink();
    await call('GET', '/api/catalogs/archive', async () => Response.json({}), dataset);
    expect(points).toHaveLength(0);
    const broken = {
      writeDataPoint: () => {
        throw new Error('WAE fora');
      },
    };
    const result = await call(
      'PUT',
      '/api/config/site',
      async () => Response.json({ ok: true }),
      broken
    );
    expect(result.status).toBe(200);
  });

  it('erro na operação grava status 500 e o erro segue', async () => {
    const { points, dataset } = sink();
    await expect(
      call(
        'POST',
        '/api/db/reindex',
        async () => {
          throw new Error('quebrou');
        },
        dataset
      )
    ).rejects.toThrow('quebrou');
    expect(points[0]?.doubles[1]).toBe(500);
  });

  it('prune com falha parcial grava erro; o e-mail do Access nunca vai para o ponto', async () => {
    const { points, dataset } = sink();
    await call(
      'POST',
      '/api/media/prune',
      async () => Response.json({ deleted: [], kept: [], failed: ['media/a.jpg'] }),
      dataset
    );
    expect(points[0]?.blobs).toEqual(['admin', 'prune', 'erro']);
    expect(JSON.stringify(points)).not.toMatch(/gabi@|example\.com/);
  });

  it('requisição negada pelo Access não grava nada', async () => {
    const { points, dataset } = sink();
    const result = await call(
      'POST',
      '/api/media/prune',
      async () => Response.json({ deleted: ['x'] }),
      dataset,
      { REQUIRE_CF_ACCESS: '1' }
    );
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(points).toHaveLength(0);
  });
});
