# `@gabi/admin`

Astro app for Archive / Branding / Showcase managers. Routes stay under `/admin`. Production hostname: `https://gabi-archive-admin.pages.dev/admin`.

Auth is **Cloudflare Access + Google**, not this app. See [`docs/deploy/cloudflare-access-admin.md`](../../docs/deploy/cloudflare-access-admin.md) and [ADR 009](../../docs/architecture/009-admin-monorepo-and-cloudflare-access.md).

```bash
# from repo root
npm run dev:admin
npm run pages:deploy:admin
```

Fonts and favicon are copied from `@gabi/web` on `predev` / `prebuild` (`scripts/sync-brand-assets.mjs`). Do not commit `public/`.
