import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page, Route } from '@playwright/test';

const MANIFESTS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../packages/catalog/db'
);

export type CatalogMockOverrides = Record<string, unknown>;

function loadLocalManifests(): Record<string, unknown> {
  const manifests: Record<string, unknown> = {};
  for (const file of readdirSync(MANIFESTS_DIR)) {
    const match = file.match(/^(.+)\.manifest\.json$/);
    if (!match) {
      continue;
    }
    manifests[match[1]] = JSON.parse(readFileSync(join(MANIFESTS_DIR, file), 'utf8'));
  }
  return manifests;
}

function catalogNameFromUrl(url: string): string | null {
  try {
    const { pathname } = new URL(url);
    const apiMatch = pathname.match(/\/api\/catalogs\/([^/]+)$/);
    if (apiMatch) {
      return decodeURIComponent(apiMatch[1]);
    }
    const fileMatch = pathname.match(/\/catalogs\/([^/]+)\.manifest\.json$/);
    if (fileMatch) {
      return decodeURIComponent(fileMatch[1]);
    }
  } catch {
    return null;
  }
  return null;
}

/** Intercept public R2 manifests and the authenticated catalog API with local JSON. */
export async function mockCatalogApi(
  page: Page,
  overrides: CatalogMockOverrides = {}
): Promise<void> {
  const manifests = { ...loadLocalManifests(), ...overrides };

  const fulfillCatalog = async (route: Route) => {
    if (route.request().method() !== 'GET') {
      await route.continue();
      return;
    }

    const name = catalogNameFromUrl(route.request().url());
    if (!name || !(name in manifests)) {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: `Catálogo ${name ?? 'desconhecido'} não encontrado.` }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(manifests[name]),
    });
  };

  await page.route('**/catalogs/*.manifest.json', fulfillCatalog);
  await page.route('**/api/catalogs/*', fulfillCatalog);
  // Conferência de versão do save de Branding/Trabalhos (#93): nada mudou no R2.
  await page.route('**/api/db/check', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"stale":[]}' })
  );
}
