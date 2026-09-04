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
  /** Optional CDN/base for media keys (`key` → `${base}/${key}`). Empty ⇒ `/images/${key}`. */
  readonly PUBLIC_MEDIA_BASE_URL?: string;
  /** Base of the database documents (`${base}/db.json`, …). Default: `${media}/catalogs`. */
  readonly PUBLIC_MEDIA_MANIFEST_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
