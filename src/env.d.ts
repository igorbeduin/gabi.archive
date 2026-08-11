/// <reference types="astro/client" />

interface ImportMetaEnv {
  /**
   * Build-time default for Home collage editor + scroll HUD.
   * Runtime override: localStorage `gabi-debug` (`1`/`0`) via the Debug button.
   * Set `PUBLIC_DEBUG=true` in `.env` / launch env. Default: unset/false.
   */
  readonly PUBLIC_DEBUG?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
