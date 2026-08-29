# `@gabi/admin`

Astro app for the media dashboard (Acervo, Branding, Trabalhos). Routes stay under `/admin`. Production hostname: `https://gabi-archive-admin.pages.dev/admin`.

Auth is **Cloudflare Access + Google**, not this app. See [`docs/deploy/cloudflare-access-admin.md`](../../docs/deploy/cloudflare-access-admin.md) and [ADR 009](../../docs/architecture/009-admin-monorepo-and-cloudflare-access.md).

Write APIs (behind Access): `POST /api/media/upload`, `DELETE /api/media`, `PUT /api/catalogs/:name`, `PUT /api/showcase/:slug`. Catalog JSON is stored at `catalogs/*.manifest.json` on R2. The admin loads those files at runtime; the public site needs `PUBLIC_MEDIA_MANIFEST_BASE` plus a rebuild.

```bash
# from repo root
npm run dev:admin
npm run pages:deploy:admin
```

Fonts and favicon are copied from `@gabi/web` on `predev` / `prebuild` (`scripts/sync-brand-assets.mjs`). Do not commit `public/`.
