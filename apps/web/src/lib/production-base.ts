/**
 * Bases do banco e da mídia que um build de produção aceita (#193). Desde a #191, os E2E buildam
 * o site com o banco em `http://localhost:4399/catalogs`; a mesma variável num build de produção
 * publicaria um site que lê a máquina local. Em produção, cada base definida tem de ser `https:` e
 * fora do loopback; uma ausente cai no bucket público (`resolve-url.ts`).
 */
export const PRODUCTION_BASE_VARS = [
  'PUBLIC_MEDIA_BASE_URL',
  'PUBLIC_MEDIA_MANIFEST_BASE',
] as const;

/**
 * O host é a máquina local? O `URL` já normaliza IP decimal, hexa e IPv6 por extenso; sobram o
 * ponto final e o mapeado. Também usado pela origem anunciada do site (`site-origin.ts`, #653).
 */
export function isLoopback(hostname: string): boolean {
  const host = hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    /^127\./.test(host) ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    // IPv4 mapeado em IPv6: `[::ffff:127.0.0.1]` vira `[::ffff:7f00:1]`.
    /^::ffff:(7f[0-9a-f]{2}:|0:)/.test(host)
  );
}

/** Os problemas das bases de produção; vazio quando o build pode seguir. */
export function productionBaseProblems(env: Record<string, string | undefined>): string[] {
  return PRODUCTION_BASE_VARS.flatMap((name) => {
    const value = env[name]?.trim();
    if (!value) {
      return [];
    }
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      // Sem o valor: sem esquema, nem dá para separar a origem de um usuário ou de uma query.
      return [`${name} não é uma URL absoluta`];
    }
    // Só a origem: um usuário ou uma query na URL não vão para o log do build.
    if (url.protocol !== 'https:') {
      return [`${name} precisa ser https em produção: ${url.origin}`];
    }
    if (isLoopback(url.hostname)) {
      return [`${name} aponta para a máquina local em produção: ${url.origin}`];
    }
    return [];
  });
}
