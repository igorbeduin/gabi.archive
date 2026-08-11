/// <reference types="astro/client" />

interface ImportMetaEnv {
  /**
   * Build-time default for Home collage editor + scroll HUD.
   * Runtime override: localStorage `gabi-debug` (`1`/`0`) via the Debug button.
   * Set `PUBLIC_DEBUG=true` in `.env` / launch env. Default: unset/false.
   */
  readonly PUBLIC_DEBUG?: string;
  /** Optional CDN/base for media keys (`key` → `${base}/${key}`). Empty ⇒ `/images/${key}`. */
  readonly PUBLIC_MEDIA_BASE_URL?: string;
  /** Optional remote base for catalog manifests (`${base}/archive.manifest.json`, …). */
  readonly PUBLIC_MEDIA_MANIFEST_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
