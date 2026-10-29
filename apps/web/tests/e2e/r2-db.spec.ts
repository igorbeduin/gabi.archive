import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_R2_MEDIA_BASE } from '@gabi/catalog';
import { expect, test } from './fixtures/test';

// Smoke do banco real (#191): os E2E leem o mirror do git (`packages/catalog/db/`), então este
// teste confere que o banco vivo no R2 responde e tem o mesmo formato. Fora da CI obrigatória:
// roda sob demanda, com `E2E_R2_DB=1 npx playwright test --project=chromium --grep @r2-db`.

const BASE = `${DEFAULT_R2_MEDIA_BASE}/catalogs`;
const MIRROR = join(import.meta.dirname, '..', '..', '..', '..', 'packages', 'catalog', 'db');

test.describe('banco real no R2 (#191)', { tag: '@r2-db' }, () => {
  for (const name of ['db.json', 'site.json']) {
    test(`${name} responde e tem o formato do mirror`, async ({ request }) => {
      const response = await request.get(`${BASE}/${name}`, { timeout: 30_000 });
      expect(response.status()).toBe(200);
      const live = (await response.json()) as Record<string, unknown>;
      const mirror = JSON.parse(readFileSync(join(MIRROR, name), 'utf8')) as Record<
        string,
        unknown
      >;
      expect(Object.keys(live).sort()).toEqual(Object.keys(mirror).sort());
      expect(live.version).toBe(mirror.version);
    });
  }
});
