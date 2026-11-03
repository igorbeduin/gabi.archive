/// <reference types="astro/client" />

interface ImportMetaEnv {
  /**
   * Build-time default for Home collage editor + scroll HUD.
   * Runtime override: localStorage `gabi-debug` (`1`/`0`) via the Debug button.
   * Set `PUBLIC_DEBUG=true` in `.env` / launch env. Default: unset/false.
   */
  readonly PUBLIC_DEBUG?: string;
  /**
   * Build-time default for Home performance marks / console report.
   * Runtime override: `?perf=1` or localStorage `gabi-perf` (`1`/`0`).
   * Set `PUBLIC_PERF=true` in `.env` / launch env. Default: unset/false.
   */
  readonly PUBLIC_PERF?: string;
  /** Optional CDN/base for media keys (`key` → `${base}/${key}`). Default: the public R2 bucket. */
  readonly PUBLIC_MEDIA_BASE_URL?: string;
  /** Base of the database documents (`${base}/db.json`, …). Default: `${media}/catalogs`. */
  readonly PUBLIC_MEDIA_MANIFEST_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare namespace App {
  interface Locals {
    /** Media database for this request (ADR 011). */
    db: import('@gabi/catalog/fetch').Db;
    /** Locale of this request (ADR 013); read bilingual documents with `localizeDocument`. */
    locale: import('@gabi/catalog').Locale;
    /** Leituras do R2 medidas nesta requisição (#160); presente = o middleware já mede (rewrite). */
    metricsStats?: import('./lib/metrics').R2Stats;
    /** RUM do site (#161, ADR 015): amostragem das visitas, ou `null` com `RUM_ENABLED` desligado. */
    rumSample?: number | null;
  }
}

/** Bindings of the site's Worker (`wrangler.jsonc`). Only `production` binds the bucket. */
declare module 'cloudflare:workers' {
  export const env: {
    R2_BUCKET?: import('@gabi/catalog/fetch').DbBucket;
    /** Métricas de back no Analytics Engine (#160, ADR 015); ausente = desligadas. */
    GABI_BACKEND?: import('./lib/metrics').MetricsDataset;
    /** Taxa de amostragem das métricas de back, de 0 a 1 (ADR 015); ausente = 1. */
    GABI_METRICS_SAMPLE?: string;
    /** RUM do site (#161, ADR 015): só `true` liga a coleta e a rota `/api/rum`. */
    RUM_ENABLED?: string;
    /** Fração das visitas que mandam beacon, de 0 a 1 (ausente ou inválida = 0,1). */
    RUM_SAMPLE?: string;
    /** Só o E2E local: aceitar beacons sem o `RUM_LIMITER` (em produção, sem ele a rota recusa). */
    RUM_ALLOW_NO_LIMIT?: string;
    /** Dataset `gabi_rum` do Analytics Engine; ausente = nada gravado. */
    GABI_RUM?: import('./lib/metrics').MetricsDataset;
    /** Binding de rate limiting do Workers (20 beacons por 60 s por IP); ausente = 503 (falha fechada), salvo `RUM_ALLOW_NO_LIMIT`. */
    RUM_LIMITER?: import('./lib/rum').RateLimiter;
  };
}
