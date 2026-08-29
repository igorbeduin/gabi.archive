# `@gabi/web`

Public portfolio SSG. No `/admin` routes and no R2 write binding. Pre-launch password gate (`CFP_PASSWORD`) is documented in [`docs/deploy/cloudflare-pages-password.md`](../../docs/deploy/cloudflare-pages-password.md) — it does **not** protect the admin app.

```bash
# from repo root
npm run dev:web
npm run pages:deploy:web
```

Catalog manifests live in `packages/catalog/manifests/`. Showcase cases stay in `src/content/showcase/`.
