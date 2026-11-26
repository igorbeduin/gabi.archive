# `@gabi/admin`

Astro app for the media dashboard (Acervo, Branding, Trabalhos). Routes stay under `/admin`. Production hostname: `https://gabi-archive-admin.pages.dev/admin`.

Auth is **Cloudflare Access + Google**, not this app. See [`docs/deploy/cloudflare-access-admin.md`](../../docs/deploy/cloudflare-access-admin.md) and [ADR 009](../../docs/architecture/009-admin-monorepo-and-cloudflare-access.md).

This app is one of the two writers of the media database ([ADR 010](../../docs/architecture/010-r2-media-database.md)); the other is `npm run db:ingest`. APIs, all behind Access:

| Endpoint | Escreve |
| :--- | :--- |
| `POST /api/media/upload` / `DELETE /api/media` | Binários sob os prefixos de mídia |
| `PUT /api/catalogs/:name` | `catalogs/{archive,branding,trabalhos}.manifest.json` |
| `PUT /api/showcase/:slug` / `DELETE /api/showcase/:slug` | `catalogs/showcase/<slug>.json` |
| `GET` / `PUT /api/config/site` | `catalogs/site.json` (tela `/admin/site`, #130) |
| `POST /api/db/reindex` | `catalogs/db.json` |

Saving a board rebuilds the index, and that matters: the public build enumerates the cases through `db.json`, so a save without reindex writes to the bucket and shows up nowhere. Reindex needs the R2 binding because it **lists** the bucket — the public site only has HTTP.

The site still needs a rebuild to pick anything up. What you edit here lives only in the bucket: `packages/catalog/db/` is a test fixture, not a mirror of R2, so nothing comes back into git (#476).

Saving never deletes media bytes (#42). A replaced or removed file stays in the bucket, because the live site keeps pointing at the old keys until the next build; versioned keys (`<id>-<stamp>`) keep the new upload from colliding with it. Neither a save nor a deploy removes those orphans: cleaning them up is a separate step. The boards no longer call `DELETE /api/media`. Removing a project still deletes its `catalogs/showcase/<slug>.json` through `DELETE /api/showcase/:slug`, which the live site does not read at runtime.

Uploading a still (an Acervo item or a Showcase page image) writes the fallback plus a `.webp` re-encoded in the browser (canvas, at most 2400px wide) under the same extension-less stem, and the item records in `formats` the derivatives that really went up (#41): the public `<picture>` only asks for those. AVIF stays with `npm run db:ingest`.

```bash
# from repo root
npm run dev:admin
# deploy: CI publishes the beta branch (pages:deploy:beta); production only through the owner's promotion (promote:web, ADR 018)
```

The site's fonts (Archivo Narrow with its OFL license, and PF Pixel Script), the brand images the "Colagem" theme uses (the pearl "Gabi" logo and the active-item star, #541) and the favicon from `@gabi/web` are copied to `public/` on `predev` / `prebuild` (`scripts/sync-brand-assets.mjs`). Do not commit `public/`. Visual rules live in `DESIGN.md`.
