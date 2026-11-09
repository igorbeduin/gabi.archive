import { describe, expect, it } from 'vitest';
import { onRequestGet } from '../../functions/api/metrics-link';
import { metricsHref } from '../../src/lib/metrics-link';

// Item "Métricas" do menu (#162): só `https` de um host da allowlist vira link.

const GRAFANA = 'https://gabi.grafana.net/d/gabi-archive/gabi-archive';

describe('metricsHref', () => {
  it('aceita https do Grafana Cloud', () => {
    expect(metricsHref(GRAFANA)).toBe(GRAFANA);
    expect(metricsHref(`  ${GRAFANA}  `)).toBe(GRAFANA);
  });

  it.each([
    ['vazia', ''],
    ['só espaços', '   '],
    ['ausente', undefined],
    ['não é texto', 42],
    ['inválida', 'não é url'],
    ['http', 'http://gabi.grafana.net/d/x'],
    ['javascript:', 'javascript:alert(1)'],
    ['fora da allowlist', 'https://evil.example/d/x'],
    ['sufixo sem ponto', 'https://evilgrafana.net/d/x'],
    ['o domínio raiz', 'https://grafana.net/d/x'],
    ['allowlist no meio do host', 'https://gabi.grafana.net.evil.example/d/x'],
    ['com credenciais', 'https://user:pass@gabi.grafana.net/d/x'],
    ['com porta', 'https://gabi.grafana.net:8443/d/x'],
  ])('recusa URL %s', (_, raw) => {
    expect(metricsHref(raw)).toBeNull();
  });
});

describe('GET /api/metrics-link', () => {
  async function urlFor(env: { METRICS_URL?: string }): Promise<unknown> {
    const res = onRequestGet({ env });
    expect(res.status).toBe(200);
    return ((await res.json()) as { url: unknown }).url;
  }

  it('devolve a METRICS_URL válida', async () => {
    expect(await urlFor({ METRICS_URL: GRAFANA })).toBe(GRAFANA);
  });

  it('sem METRICS_URL, ou fora da allowlist, devolve null', async () => {
    expect(await urlFor({})).toBeNull();
    expect(await urlFor({ METRICS_URL: '' })).toBeNull();
    expect(await urlFor({ METRICS_URL: 'https://evil.example/d/x' })).toBeNull();
  });
});
