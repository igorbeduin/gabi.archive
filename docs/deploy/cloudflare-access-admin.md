# Cloudflare Access + Google on the admin Pages project

Protects `gabi-archive-admin.pages.dev` (and preview `*.gabi-archive-admin.pages.dev`, which includes the beta alias `beta.gabi-archive-admin.pages.dev`, ADR 018). The Astro admin app does **not** implement OAuth. Access runs in front of `dist/` and Pages Functions.

Google as IdP (official): [Google as an identity provider](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/).

Self-hosted public app (official): [Publish a self-hosted application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/).

This round: **no custom domain**. Allowlist: the operator Gmail and Gabi's Gmail (policies below).

## What already exists in Cloudflare

| Resource | Name |
| :--- | :--- |
| Worker (public, ADR 011) | `gabi-archive` → `https://gabi-archive.beduinigor.workers.dev` |
| Pages (admin) | `gabi-archive-admin` → `https://gabi-archive-admin.pages.dev` (production, branch `main`) and the beta alias `https://beta.gabi-archive-admin.pages.dev` (branch `beta`, ADR 018) |
| R2 bucket | `gabi-archive-media` (public read via `https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev`) |
| Zero Trust team | `gabi-archive` — login host `https://gabi-archive.cloudflareaccess.com` |
| Access app | `gabi-archive-admin` covering `gabi-archive-admin.pages.dev` and `*.gabi-archive-admin.pages.dev` (which covers the beta alias `beta.gabi-archive-admin.pages.dev`) |
| Allow policies | Legacy app policy `Allow operator Gmail` (`beduinigor@gmail.com`) plus the reusable policy `Igor + Gabi` (the operator's and Gabi's Gmail, shared with the site app). Session 24h |
| Identity provider | `Google` only, Instant authentication on (since 11/11/2026, #334) |
| Google OAuth client | Project `gabi-archive-sso`, Web client `cloudflare-access`. Secret in the owner's Bitwarden, item `gabi.archive - Google OAuth (Cloudflare Access)` |

Google has been the only login method of both apps (`gabi-archive-admin` and the site's `gabi-archive`) since 11/11/2026 (#334). Before that they used the **Cloudflare** login method, which only admits members of the Cloudflare account, so Gabi could not log in even though she was on the allowlist. The Cloudflare method still exists in the organization.

Admin env, declared in `apps/admin/wrangler.toml` (`[vars]`, published by `wrangler pages deploy`) and, for the `PUBLIC_*` build values, in `.github/workflows/deploy-admin.yml`. Build × runtime details: [`README.md`](./README.md#admin-pages-gabi-archive-admin).

| Name | Value |
| :--- | :--- |
| `PUBLIC_MEDIA_BASE_URL` | `https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev` |
| `PUBLIC_SITE_ORIGIN` | `https://gabi-archive.beduinigor.workers.dev` |
| `REQUIRE_CF_ACCESS` | `1` |
| `CF_ACCESS_TEAM_DOMAIN` | `gabi-archive.cloudflareaccess.com` |
| `CF_ACCESS_AUD` | AUD tag of the `gabi-archive-admin` Access app (Zero Trust → Applications → app → Additional settings) |
| Binding `R2_BUCKET` | bucket `gabi-archive-media` |

The public site renders every page per request in its Worker and reads these documents through its R2 binding (ADR 011): a save in the admin shows up on the next visit, without a rebuild.

The admin loads those same JSON files at runtime (no rebuild needed to see a save). Write APIs: `POST /api/media/upload`, `DELETE /api/media`, `POST /api/media/prune`, `PUT /api/catalogs/:name`, `PUT /api/showcase/:slug`, `DELETE /api/showcase/:slug`, `PUT /api/config/site`, `POST /api/db/reindex`; read-only `GET /api/catalogs/:name`, `GET /api/config/site` and `GET /api/media/orphans`. All sit behind Access. Deploy topology and variables: [`README.md`](./README.md).

## 1. Pages project and deploy

From the repo root (npm workspaces):

```bash
npm run pages:project:create:admin   # once
# deploys: CI publishes the beta branch; the production admin (branch main) only changes through the owner's promotion (`npm run promote:web`, ADR 018)
```

`wrangler.toml` in `apps/admin` already declares `name = "gabi-archive-admin"` and the R2 binding. Wrangler applies the binding on deploy.

## 2. Google Cloud OAuth client (manual — cannot be done from this repo)

Access’s Google connector needs a **Web application** OAuth client. While the OAuth app is in Testing (see step 2), only its test users get past Google; of those, only emails in the Access Allow policies enter the panel.

1. Open [Google Cloud Console](https://console.cloud.google.com/), create a project (or reuse one). In use: `gabi-archive-sso`.
2. **Google Auth Platform → Branding / Audience**: Audience **External**. App name in use: `gabi.archive`. The app stays in **Testing**, because publishing requires a privacy policy URL the site does not have. In Testing, **only the listed test users can sign in at Google**: today the operator's and Gabi's Gmail. Anyone added to the Access policy must also be added there (Audience → Test users).
3. **Credentials → Create credentials → OAuth client ID → Web application**.
4. Authorized JavaScript origins:

   ```text
   https://gabi-archive.cloudflareaccess.com
   ```

5. Authorized redirect URIs:

   ```text
   https://gabi-archive.cloudflareaccess.com/cdn-cgi/access/callback
   ```

   Team name is already `gabi-archive` (Zero Trust → Settings → Team name and domain).

6. Copy **Client ID** and **Client secret**.

## 3. Google as identity provider in Zero Trust

1. Zero Trust → **Integrations → Identity providers → Add → Google**.
2. Paste Client ID and Client secret. Save.
3. Click **Test** next to Google.

API shape (after you have the secret):

```json
{
  "name": "Google",
  "type": "google",
  "config": {
    "client_id": "<client id>",
    "client_secret": "<client secret>"
  }
}
```

Until Google is saved, a newly created Zero Trust org may still show the default **Cloudflare** login method. Replace it with Google on the Access application (`allowed_idps` + **Instant authentication**).

## 4. Access application on the Pages hostname

1. Zero Trust → **Access controls → Applications → Add → Self-hosted**.
2. Destinations (public hostnames):
   - `gabi-archive-admin.pages.dev`
   - `*.gabi-archive-admin.pages.dev` (previews, including the beta alias `beta.gabi-archive-admin.pages.dev`; an uncovered preview would bypass isolation)
3. Identity providers: **Google only**. Turn on **Instant authentication**.
4. Policies (Access already denies unmatched requests):
   - Attach the reusable policy **`Igor + Gabi`** (Allow; the operator's and Gabi's Gmail). This one gives Gabi access to the panel (#334).
   - The app also keeps the legacy app policy `Allow operator Gmail` (Allow, Include → **Email** → `Beduinigor@gmail.com`), created before reusable policies. It is redundant with `Igor + Gabi`; a new app does not need it.
5. Session duration: **24 hours**.

## 5. Verify

| Check | Expected |
| :--- | :--- |
| Incognito `https://gabi-archive.beduinigor.workers.dev/admin` | After the public site's Access login (pre-launch, see `cloudflare-access-web.md`), **404** — not the Home fallback. |
| Incognito `https://gabi-archive-admin.pages.dev/admin` | Redirect to Google |
| Incognito `https://beta.gabi-archive-admin.pages.dev/admin` (admin beta, ADR 018) | Redirect to Google |
| Google account **not** in the allowlist | Blocked |
| Logged in as `Beduinigor@gmail.com` | Admin dashboard (Acervo / Branding / Trabalhos) |
| `POST /api/media/upload` without Access cookie | Access login or **401** from `REQUIRE_CF_ACCESS` — never an anonymous R2 `put` |
| Request with a forged or other-app `Cf-Access-Jwt-Assertion` | **403** (signature, `aud`, `iss` and expiry checked in `_middleware`) |
| `POST /api/media/upload` or `DELETE /api/media` with a `catalogs/…` key | **400**: media routes only take media prefixes; documents go through `/api/catalogs`, `/api/showcase`, `/api/config` |

The three `CF_ACCESS_*`/`REQUIRE_CF_ACCESS` values live in `apps/admin/wrangler.toml` (none is a secret). If the Access app is recreated, its AUD changes: update `CF_ACCESS_AUD` or every API call answers 403. With `REQUIRE_CF_ACCESS` on and the team domain or AUD missing, the Functions answer **500** instead of letting requests through.

Local admin (`npm run dev:admin`, port 4322) does **not** use Access. Test uploads with `npm run pages:dev -w @gabi/admin` (Wrangler) when you need Functions.

## Public site deploy

Since ADR 011 the public site is the Worker `gabi-archive`. Since the beta switch (#518, ADR 018), `.github/workflows/deploy-web.yml` (called by `CI` after `quality` + `e2e` on pushes to `main` that touch the site) only uploads a new version behind the `beta` alias; production changes only when the owner promotes a version (`/promover`, `docs/deploy/README.md`). The old Pages project `gabi-archive` (the static build, Git connect) was deleted on 11/11/2026 (#82); what it was is kept in [`docs/deploy/site-estatico-pages.md`](./site-estatico-pages.md).

The admin project was created by **Direct Upload**, and Cloudflare does not let a Direct Upload project switch to Git integration later. Since 20/10/2026 the reusable GitHub Actions workflow `.github/workflows/deploy-admin.yml` plays that role. Since the beta switch (#518) it runs `npm ci` + `npm run pages:deploy:beta -w @gabi/admin`, uploading `dist/` and the Functions to the `beta` branch of `gabi-archive-admin` (`beta.gabi-archive-admin.pages.dev`). The admin beta writes to the production bucket (ADR 018, D3) and says so on screen (#517). The production admin (branch `main`) only changes with the owner's promotion, which rebuilds it from the same sha. Project, URL, Access app, R2 binding and variables stay as they are.

It runs in two ways:

- **From `CI`** (`.github/workflows/ci.yml`, job `deploy-admin`): on a push to `main`, only after `quality` and `e2e` pass, and only if the push changed `apps/admin/`, `packages/`, `apps/web/public/` (brand assets copied by `prebuild`), `package.json`, `package-lock.json`, `.node-version` or one of the two workflows. A push without a usable previous commit (force push) always deploys.
- **Manually** (`workflow_dispatch`): Actions tab → *Deploy admin (beta)* → *Run workflow*, to redeploy the beta without a new commit. It never touches production.

`PUBLIC_SITE_ORIGIN` is read at build time (the "Ver Acervo" links), so the workflow sets it in the step env (the beta site, `https://beta-gabi-archive.beduinigor.workers.dev`, for the admin beta; the promotion sets the production site); the `[vars]` in `wrangler.toml` only reach the Functions. For a manual deploy, keep it in `apps/admin/.env` (see `apps/admin/.env.example`).

Repository secrets (GitHub → Settings → Secrets and variables → Actions):

| Secret | Value |
| :--- | :--- |
| `CLOUDFLARE_API_TOKEN` | API token with Cloudflare **Pages: Edit + Workers Scripts: Edit** on the account, the same secret `deploy-web.yml` and `promote.yml` use (see `docs/deploy/README.md`); not the local `.env` token, which also writes to R2 |
| `CLOUDFLARE_ACCOUNT_ID` | Account id (same as in `.env`) |
