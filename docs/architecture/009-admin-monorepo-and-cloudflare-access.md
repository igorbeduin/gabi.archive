# ADR 009: Two Apps, Two Origins, Access on Admin

> Architecture decision (29/08/2026). Splits the public portfolio from the media admin into two Astro apps in the same git repo, published to two Cloudflare Pages projects. Supercedes treating `/admin` as a route of the public SSG.

> **Atualizado pelo [ADR 020](./020-conta-e-dominio-da-gabi.md) (11/12/2026):** na conta da Gabi, o projeto Pages do admin é `s2gabbriela-admin`, com a produção em `admin.s2gabbriela.com` (e `s2gabbriela-admin.pages.dev`); o app do Access continua `gabi-archive-admin`.

## Context

The Archive / Branding / Showcase managers lived as `src/pages/admin/**` on the same Astro SSG as the portfolio. Anyone who could load the public hostname could request those routes (and any write Functions colocated with them). Pre-launch `CFP_PASSWORD` is a shared courtesy gate, not an identity system, and must not be the admin lock.

Requirements for this round:

- The public site must not generate or serve `/admin`.
- Writes to R2 (`gabi-archive-media`) happen only on a second origin, after Cloudflare Access.
- Login is Google (allowlist), not an OAuth implementation inside Astro.
- One git repository. Isolation is **app + origin**, not a `BUILD_TARGET` flag.

## Options considered

| Option | Pros | Cons | Verdict |
| :--- | :--- | :--- | :--- |
| **A. npm workspaces: `apps/web` + `apps/admin` + `packages/catalog`** | Two deploys, shared Zod/manifests, no flag soup, Access sits in front of one hostname | Two `package.json` / two `astro.config`; some UI copied into admin | **Chosen** |
| B. Same app, `BUILD_TARGET=admin` | One codebase | Easy to leak admin into the public build; Functions still share the origin | Rejected (more complex than a small monorepo) |
| C. Two git repositories | Hard isolation | Duplicate catalog contract, two histories | Rejected |
| D. Admin as a CMS / Workers app | Stronger product | Out of scope; CRUD rewrite not this round | Rejected |

## Decision

### 1. Workspace layout

```text
apps/web          @gabi/web     — public SSG (no /admin, no R2 write binding)
apps/admin        @gabi/admin   — Admin* pages + write Functions
packages/catalog  @gabi/catalog — Zod, fetchCatalog, resolveMediaUrl, manifests
packages/styles                 — _variables.scss / _typography.scss
```

Root scripts: `dev:web`, `dev:admin`, `deploy:web` (Worker, ADR 011), `pages:deploy:admin`.

### 2. Two Pages projects

```mermaid
flowchart LR
  subgraph repo [Same git]
    web["apps/web Astro SSG"]
    admin["apps/admin Astro + Functions"]
    catalog["packages/catalog"]
    web --> catalog
    admin --> catalog
  end
  subgraph cf [Cloudflare]
    pagesWeb["Pages gabi-archive"]
    pagesAdmin["Pages gabi-archive-admin"]
    access["Access + Google"]
    r2["R2 gabi-archive-media"]
  end
  web --> pagesWeb
  admin --> pagesAdmin
  pagesAdmin --> access
  pagesWeb -->|"GET public media"| r2
  pagesAdmin -->|"GET/PUT catalogs after Access"| r2
```

- **`gabi-archive`**: artifact `apps/web/dist`. No `[[r2_buckets]]`. No Pages Functions since 20/10/2026 (see update below).
- **`gabi-archive-admin`**: artifact `apps/admin/dist` + `apps/admin/functions/`. Binding `R2_BUCKET` → `gabi-archive-media`. Env `REQUIRE_CF_ACCESS=1`. No `CFP_PASSWORD`.

Admin routes stay `/admin/...`. Bookmark: `https://gabi-archive-admin.pages.dev/admin`.

### 3. Auth is not in Astro

Cloudflare Access runs **before** `dist/` and Functions. Google is the IdP; the Allow policy lists emails (this round: the operator Gmail). Instant authentication skips the extra Cloudflare picker.

Functions additionally refuse requests when `REQUIRE_CF_ACCESS=1` and `Cf-Access-Jwt-Assertion` is missing (defense if the `pages.dev` host ever leaves the policy). Since 20/10/2026 (#47) the `_middleware` also verifies that JWT: RS256 signature against the team's certs (`https://<team>/cdn-cgi/access/certs`, cached 10 min, refetched on an unknown `kid`), `aud` = `CF_ACCESS_AUD`, `iss` = the team domain, and expiry; missing config fails closed (500). The media routes only accept media prefixes, so `catalogs/*` documents can only be written through the schema-validating routes.

### 4. Shared contract, split UI

`packages/catalog` owns manifests and `fetchCatalog` (Node-only subpath `@gabi/catalog/fetch`). Browser code imports `@gabi/catalog` (URLs, Zod, keys). Showcase JSON stays in `apps/web/src/content/showcase`.

Admin uses `AdminLayout.astro` (noindex, no NavMenu / GSAP / locked viewport). Links such as “Ver Acervo” use `PUBLIC_SITE_ORIGIN`.

## Consequences

- Public e2e asserts `GET /admin` → 404.
- ~~Git connect on `gabi-archive` must build from the repo root (`npm run pages:build`) and publish `apps/web/dist`.~~ Superseded by ADR 011: the public site is the Worker `gabi-archive`, deployed by `deploy-web.yml`.
- Admin deploys from GitHub Actions (`.github/workflows/deploy-admin.yml`, since 20/10/2026), called by `CI` on pushes to `main` that touch the admin, after `quality` and `e2e` pass: the project was created by Direct Upload, which Cloudflare cannot switch to Git integration.
- Out of scope: custom domain, Gabi’s email on the policy, complete Access JWT JWKS validation.

## Status of implementation

Delivered on `feat/admin-monorepo`: workspace split, two Wrangler projects, Access docs, write Functions only on admin.

CRUD against R2 (Acervo, Branding, Trabalhos) lives on the admin dashboard: sidebar shell, Zod-validated `GET`/`PUT /api/catalogs/:name` against the `R2_BUCKET` binding, versioned object keys. The panel **does not** read public CDN manifests and has **no local/SSG catalog fallback**. `data-r2-status` reflects that authenticated GET.

The three objects must exist in `gabi-archive-media` before the dashboard can open:

- `catalogs/archive.manifest.json`
- `catalogs/branding.manifest.json`
- `catalogs/trabalhos.manifest.json`

Push the repo copies with `npm run catalogs:push` (`wrangler r2 object put … --remote`; removed on 18/11/2026, see the update below). If they are missing, production admin renders an actionable error (retry) and mounts zero cards. The public site still reads media (and, when configured, public manifest URLs) via `PUBLIC_MEDIA_BASE_URL` / `PUBLIC_MEDIA_MANIFEST_BASE` and needs a rebuild to pick up new manifests.

## Update 20/10/2026 — public site protection moves to Access (#43)

The public portfolio used a shared-password gate in Pages Functions (`apps/web/functions/`, `CFP_PASSWORD`). It failed open: with the variable unset, as it was in production, the site was public with no warning. Pre-launch protection is now a Cloudflare Access application on `gabi-archive.pages.dev` and `*.gabi-archive.pages.dev` (`docs/deploy/cloudflare-access-web.md`), removed at launch. The Functions, `.dev.vars` files and the copy step in `pages:build` were deleted.

## Update 11/11/2026 — the public Pages project is gone (#82)

Since ADR 011 (21/10/2026) the public site is the Worker `gabi-archive`, not a Pages project. The old Pages project `gabi-archive` (`gabi-archive.pages.dev`), kept as a reference for the SSR × SSG comparison (#69), was deleted together with its Git connect and its Access destinations. Section 2 above is historical for the public site: only `gabi-archive-admin` remains a Pages project; the static setup is recorded in `docs/deploy/site-estatico-pages.md` and in the git tag `ssg-pages-final`.

## Update 18/11/2026 — `catalogs:push` is gone (#476)

The root script `catalogs:push` uploaded the four manifests of `packages/catalog/db/` to the real bucket with `wrangler r2 object put … --remote`. That folder is now only the test fixture, with made-up text in real cases, and no script may take it to R2 (#476, ADR 010, update of 18/11/2026). The script was removed. The bucket already holds the manifests, and the admin writes them. To fix one document in the bucket, the owner uses the R2 copy: `npm run db:pull`, edit the document in `packages/catalog/.r2-copy/`, then `npm run db:push -- --only=<path> --push` (see `docs/deploy/media-database.md`). `packages/catalog/tests/fixture-never-pushed.test.ts` fails if any `package.json` script in the monorepo cites `packages/catalog/db` together with `wrangler`, `r2` or `--remote`.
