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
  }
}

/** Bindings of the site's Worker (`wrangler.jsonc`). Only `production` binds the bucket. */
declare module 'cloudflare:workers' {
  export const env: {
    R2_BUCKET?: import('@gabi/catalog/fetch').DbBucket;
  };
}
