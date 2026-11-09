/**
 * Link "Métricas" do menu do admin (#162): o painel do Grafana na var `METRICS_URL`
 * (`apps/admin/wrangler.toml`). Como no link da trama, a URL só vira link se for `https`
 * de um host da allowlist; senão, o item fica escondido.
 */

/** Hosts aceitos para o painel: o Grafana Cloud. Outro host entra aqui, num PR. */
export const METRICS_HOSTS: readonly string[] = ['*.grafana.net'];

function hostAllowed(hostname: string): boolean {
  return METRICS_HOSTS.some((pattern) =>
    pattern.startsWith('*.') ? hostname.endsWith(pattern.slice(1)) : hostname === pattern
  );
}

/** A URL do painel, normalizada, ou `null` se vazia, inválida, sem `https` ou fora da allowlist. */
export function metricsHref(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null;
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    return null;
  }
  return hostAllowed(url.hostname) ? url.href : null;
}
