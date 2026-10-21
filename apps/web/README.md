# `@gabi/web`

Public portfolio SSG. No `/admin` routes, no R2 write binding and no Pages Functions. Pre-launch protection is Cloudflare Access, configured in the dashboard: [`docs/deploy/cloudflare-access-web.md`](../../docs/deploy/cloudflare-access-web.md).

```bash
# from repo root
npm run dev:web
npm run deploy:web   # Worker gabi-archive (ADR 011); o CI faz isso na main
```

Everything this app renders that is not layout comes from the media database in R2 — catalogs, Showcase cases and the site configuration ([ADR 010](../../docs/architecture/010-r2-media-database.md)). `packages/catalog/db/` mirrors it and answers when the bucket does not, so a build without network still works.

`GABI_DB_SOURCE=remote` makes a stale bucket fail the build instead of silently publishing the mirror. Operating the database: [`docs/deploy/media-database.md`](../../docs/deploy/media-database.md).
