import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { UPLOAD_DONE_TIMEOUT } from './fixtures/upload';

/**
 * #41 — uma imagem enviada pelo admin vira fallback + `.webp` (canvas do
 * navegador, aqui o Chromium de verdade) no mesmo stem, e o documento salvo
 * declara em `formats` só o que subiu.
 */
interface Upload {
  key: string;
  type: string;
}

interface Writes {
  uploads: Upload[];
  puts: Record<string, unknown>;
}

/** 1×1 PNG. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

function parseUpload(body: string): Upload {
  const key = body.match(/name="key"\r\n\r\n([^\r\n]+)/)?.[1] ?? '';
  const type = body.match(/name="file"; filename="[^"]*"\r\nContent-Type: ([^\r\n]+)/)?.[1] ?? '';
  return { key, type };
}

async function openBoard(page: Page, path: string): Promise<Writes> {
  await mockCatalogApi(page);
  const writes: Writes = { uploads: [], puts: {} };
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };

  await page.route('**/api/media/upload', async (route) => {
    writes.uploads.push(parseUpload(route.request().postDataBuffer()?.toString('latin1') ?? ''));
    await route.fulfill(ok);
  });
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  // O case público vem do R2; aqui fica sem documento remoto.
  await page.route('**/catalogs/showcase/*.json*', (route) =>
    route.fulfill({ status: 404, body: '' })
  );
  const capturePut = async (route: import('@playwright/test').Route) => {
    if (route.request().method() === 'PUT') {
      writes.puts[new URL(route.request().url()).pathname] = route.request().postDataJSON();
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  };
  await page.route('**/api/catalogs/*', capturePut);
  await page.route('**/api/showcase/*', capturePut);

  await page.goto(path);
  await expect(page.locator('[data-list] [data-action="select"]').first()).toBeVisible();
  return writes;
}

async function save(page: Page) {
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
}

test.describe('Admin still upload (#41, #196)', () => {
  test('Acervo: replacing a file uploads fallback + webp under an extension-less key', async ({
    page,
  }) => {
    const writes = await openBoard(page, '/admin');
    // A prévia pede ao R2 o arquivo recém-enviado: sem resposta, o fallback de imagem
    // quebrada troca o <picture> antes da conferência das <source> (corrida no teste).
    await page.route(/\/archive\/[^/?#]+\.(webp|png)(\?.*)?$/, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: TINY_PNG })
    );
    const id = await page
      .locator('[data-list] [data-action="select"]')
      .first()
      .getAttribute('data-id');
    await page.locator('[data-list] [data-action="select"]').first().click();
    await page
      .locator('[data-field="file"]')
      .setInputFiles({ name: 'troca.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado', {
      timeout: UPLOAD_DONE_TIMEOUT,
    });

    // Preview: só a fonte que existe.
    const preview = page.locator('.dialog-form__preview picture');
    await expect(preview.locator('source[type="image/webp"]')).toHaveCount(1);
    await expect(preview.locator('source[type="image/avif"]')).toHaveCount(0);

    // O Acervo edita num modal (#379): fecha antes de salvar.
    await page.keyboard.press('Escape');
    await save(page);
    const manifest = writes.puts['/api/catalogs/archive'] as {
      items: Record<string, { key: string; ext?: string; formats?: string[] }>;
    };
    const item = manifest.items[id ?? ''];
    expect(item.key).toMatch(new RegExp(`^archive/${id}-[a-z0-9]+$`));
    expect(item.ext).toBe('png');
    expect(item.formats).toEqual(['webp']);
    expect(writes.uploads).toEqual([
      { key: `${item.key}.png`, type: 'image/png' },
      { key: `${item.key}.webp`, type: 'image/webp' },
    ]);
  });

  test('Colagens: replacing a piece uploads fallback + webp under an extension-less key (#196)', async ({
    page,
  }) => {
    const writes = await openBoard(page, '/admin/colagens');
    const id = await page
      .locator('[data-list] [data-action="select"]')
      .first()
      .getAttribute('data-id');
    await page.locator('[data-list] [data-action="select"]').first().click();
    await page
      .locator('[data-field="file"]')
      .setInputFiles({ name: 'peca.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado', {
      timeout: UPLOAD_DONE_TIMEOUT,
    });
    // As Colagens editam num modal (#411): fecha antes de salvar.
    await page.getByRole('button', { name: 'Concluir' }).click();

    await save(page);
    const manifest = writes.puts['/api/catalogs/colagens'] as {
      items: Record<string, { key: string; ext?: string; formats?: string[] }>;
    };
    const item = manifest.items[id ?? ''];
    // Antes: `colagens/<id>-<stamp>.png`, sem derivado. Agora o stem, e o WebP declarado.
    expect(item.key).toMatch(new RegExp(`^colagens/${id}-[a-z0-9]+$`));
    expect(item.ext).toBe('png');
    expect(item.formats).toEqual(['webp']);
    expect(writes.uploads).toEqual([
      { key: `${item.key}.png`, type: 'image/png' },
      { key: `${item.key}.webp`, type: 'image/webp' },
    ]);
  });

  test('Trabalhos: a page image gets a webp derivative and declares it', async ({ page }) => {
    const writes = await openBoard(page, '/admin/trabalhos');
    const address = (await page.locator('[data-list] .data-table__id').first().textContent()) ?? '';
    const slug = address.trim().replace('/showcase/', '');
    await page.locator('[data-list] [data-action="select"]').first().click();
    await page
      .locator('[data-action="add-media"]')
      .setInputFiles({ name: 'secao.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.locator('[data-toast]')).toContainText('Anexo enviado', {
      timeout: UPLOAD_DONE_TIMEOUT,
    });
    // Branding e Trabalhos editam num modal (#412): fecha antes de salvar.
    await page.getByRole('button', { name: 'Concluir' }).click();

    await save(page);
    const showcase = writes.puts[`/api/showcase/${slug}`] as {
      media: { type: string; src: string; formats?: string[] }[];
    };
    const added = showcase.media.at(-1);
    expect(added?.type).toBe('image');
    expect(added?.src).toMatch(new RegExp(`^showcase/${slug}-[a-z0-9]+\\.png$`));
    expect(added?.formats).toEqual(['webp']);
    const stem = added?.src.replace(/\.png$/, '');
    expect(writes.uploads).toEqual([
      { key: `${stem}.png`, type: 'image/png' },
      { key: `${stem}.webp`, type: 'image/webp' },
    ]);
  });
});

/**
 * #459 — o upload redesenha o modal (Colagens, Branding, Trabalhos), e o foco caía no `body`.
 * Quem usa o teclado chega ao campo de arquivo com Tab (aqui `focus()`) e escolhe o arquivo; depois
 * do aviso de fim, o foco tem de estar de novo nesse campo, dentro do modal aberto.
 */
test.describe('Admin: o foco volta ao campo de arquivo depois do upload no modal (#459)', () => {
  const boards = [
    {
      name: 'Colagens',
      path: '/admin/colagens',
      field: '[data-field="file"]',
      done: 'Arquivo enviado',
    },
    {
      name: 'Branding, hover',
      path: '/admin/branding',
      field: '[data-field="hover-file"]',
      done: 'Hover enviado',
    },
    {
      name: 'Trabalhos, anexo',
      path: '/admin/trabalhos',
      field: '[data-action="add-media"]',
      done: 'Anexo enviado',
    },
  ];
  for (const board of boards) {
    test(board.name, async ({ page }) => {
      await openBoard(page, board.path);
      await page.locator('[data-list] [data-action="select"]').first().click();
      const field = page.locator(`dialog[open] ${board.field}`);
      await field.focus();
      await field.setInputFiles({ name: 'foco.png', mimeType: 'image/png', buffer: TINY_PNG });
      await expect(page.locator('[data-toast]')).toContainText(board.done, {
        timeout: UPLOAD_DONE_TIMEOUT,
      });
      await expect(field).toBeFocused();
    });
  }
});
