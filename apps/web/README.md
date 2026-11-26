# `@gabi/web`

Public portfolio, rendered on request by the Worker `gabi-archive` (Astro SSR, ADR 011), which reads the database from R2. No `/admin` routes and no R2 writes. Pre-launch protection is Cloudflare Access, configured in the dashboard: [`docs/deploy/cloudflare-access-web.md`](../../docs/deploy/cloudflare-access-web.md).

```bash
# from repo root
npm run dev:web
# deploy: o CI envia ao beta (upload:beta); a produção só pela promoção do dono (promote:web, ADR 018)
```

Everything this app renders that is not layout comes from the media database in R2 — catalogs, Showcase cases and the site configuration ([ADR 010](../../docs/architecture/010-r2-media-database.md)) — read on every request ([ADR 011](../../docs/architecture/011-ssr-edge-r2-runtime.md)). There is no local fallback: `packages/catalog/db/` is a test fixture. Deploy and variables: [`docs/deploy/README.md`](../../docs/deploy/README.md). Operating the database: [`docs/deploy/media-database.md`](../../docs/deploy/media-database.md).
