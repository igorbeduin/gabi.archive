# `@gabi/admin`

Astro app for the media dashboard (Acervo, Branding, Trabalhos). Routes stay under `/admin`. Production hostname: `https://gabi-archive-admin.pages.dev/admin`.

Auth is **Cloudflare Access + Google**, not this app. See [`docs/deploy/cloudflare-access-admin.md`](../../docs/deploy/cloudflare-access-admin.md) and [ADR 009](../../docs/architecture/009-admin-monorepo-and-cloudflare-access.md).

This app is one of the two writers of the media database ([ADR 010](../../docs/architecture/010-r2-media-database.md)); the other is `npm run db:ingest`. APIs, all behind Access:

| Endpoint | Escreve |
| :--- | :--- |
| `POST /api/media/upload` / `DELETE /api/media` | Binários sob os prefixos de mídia |
| `PUT /api/catalogs/:name` | `catalogs/{archive,branding,trabalhos}.manifest.json` |
| `PUT /api/showcase/:slug` / `DELETE /api/showcase/:slug` | `catalogs/showcase/<slug>.json` |
| `GET` / `PUT /api/config/site` | `catalogs/site.json` |
| `POST /api/db/reindex` | `catalogs/db.json` |

Saving a board rebuilds the index, and that matters: the public build enumerates the cases through `db.json`, so a save without reindex writes to the bucket and shows up nowhere. Reindex needs the R2 binding because it **lists** the bucket — the public site only has HTTP.

The site still needs a rebuild to pick anything up. Bring what you edited here back into git with `npm run db:pull`.

```bash
# from repo root
npm run dev:admin
npm run pages:deploy:admin
```

Fonts and favicon are copied from `@gabi/web` on `predev` / `prebuild` (`scripts/sync-brand-assets.mjs`). Do not commit `public/`.
