# `@gabi/web`

Public portfolio SSG. No `/admin` routes and no R2 write binding. Pre-launch password gate (`CFP_PASSWORD`) is documented in [`docs/deploy/cloudflare-pages-password.md`](../../docs/deploy/cloudflare-pages-password.md) — it does **not** protect the admin app.

```bash
# from repo root
npm run dev:web
npm run pages:deploy:web
```

Everything this app renders that is not layout comes from the media database in R2 — catalogs, Showcase cases and the site configuration ([ADR 010](../../docs/architecture/010-r2-media-database.md)). `packages/catalog/db/` mirrors it and answers when the bucket does not, so a build without network still works.

`GABI_DB_SOURCE=remote` makes a stale bucket fail the build instead of silently publishing the mirror. Operating the database: [`docs/deploy/media-database.md`](../../docs/deploy/media-database.md).
