import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { getOnly } from './fixtures/read-route';

const SILENCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../web/tests/e2e/fixtures/silence.mp3')
);

/** As 3 faixas do R2 em 13/11/2026 (#413), com as durações gravadas pelo admin. */
const musicFixture = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['happy-lullaby', 'kawaii-8bit', 'happy-clappy-loop'],
  items: {
    'happy-lullaby': {
      id: 'happy-lullaby',
      key: 'music/happy-lullaby-abc.mp3',
      ext: 'mp3',
      title: 'Happy Lullaby',
      artist: 'cynicmusic',
      duration: 39.6,
      credit: 'CC0 — opengameart.org/content/happy-lullaby-song17',
    },
    'kawaii-8bit': {
      id: 'kawaii-8bit',
      key: 'music/kawaii-8bit-abc.mp3',
      ext: 'mp3',
      title: 'Kawaii 8bit',
      artist: 'haruta',
      duration: 67.3,
      credit: 'CC0 — opengameart.org/content/kawaii-8bit',
    },
    'happy-clappy-loop': {
      id: 'happy-clappy-loop',
      key: 'music/happy-clappy-loop-abc.mp3',
      ext: 'mp3',
      title: 'Happy Clappy Loop',
      artist: 'OwlishMedia',
      duration: 17.5,
    },
  },
};

type Calls = { puts: unknown[]; deletes: string[]; uploads: string[]; reindex: number };

async function mockMusicApi(page: Page, manifest: unknown | null): Promise<Calls> {
  const calls: Calls = { puts: [], deletes: [], uploads: [], reindex: 0 };
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await page.route('**/api/catalogs/music', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      calls.puts.push(request.postDataJSON());
      await route.fulfill(ok);
      return;
    }
    await route.fulfill(
      manifest
        ? { status: 200, contentType: 'application/json', body: JSON.stringify(manifest) }
        : {
            status: 404,
            contentType: 'application/json',
            body: '{"error":"Catálogo não encontrado."}',
          }
    );
  });
  await page.route('**/api/media/upload', async (route) => {
    const key = /name="key"\r\n\r\n([^\r]+)/.exec(route.request().postData() || '')?.[1] || '';
    calls.uploads.push(key);
    await route.fulfill({ ...ok, body: JSON.stringify({ success: true, key }) });
  });
  await page.route('**/api/media?key=*', async (route) => {
    calls.deletes.push(new URL(route.request().url()).searchParams.get('key') || '');
    await route.fulfill(ok);
  });
  await page.route('**/api/db/reindex', async (route) => {
    calls.reindex += 1;
    await route.fulfill(ok);
  });
  await page.route(
    '**/music/*.mp3',
    getOnly((route) => route.fulfill({ status: 200, contentType: 'audio/mpeg', body: SILENCE }))
  );
  return calls;
}

const rows = (page: Page) => page.locator('[data-list] tr[data-item]');
const dialog = (page: Page) => page.locator('[data-track-dialog]');
const saveBtn = (page: Page) => page.locator('[data-action="save"]');
const modeSelect = (page: Page) => page.locator('select[data-field="mode"]');

test.describe('Admin Música (/admin/music), tabela + modal (#413)', () => {
  test('starts empty when no playlist was saved yet', async ({ page }) => {
    await mockMusicApi(page, null);
    await page.goto('/admin/music');

    await expect(page.locator('[data-admin-nav] [data-nav="music"]')).toHaveClass(/is-active/);
    await expect(page.locator('h1')).toHaveText('Música');
    await expect(page.locator('[data-list] .data-table__empty')).toContainText('Nenhuma faixa');
    await expect(page.locator('[data-total-count]')).toHaveText('0');
    await expect(saveBtn(page)).toBeDisabled();
  });

  test('tabela com Nº, Faixa, Duração e Crédito; as 3 faixas com a duração certa', async ({
    page,
  }) => {
    await mockMusicApi(page, musicFixture);
    await page.goto('/admin/music');

    await expect(page.locator('[data-list] th[scope="col"]')).toHaveText([
      'Nº',
      'Faixa',
      'Duração',
      'Crédito',
    ]);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.locator('[data-total-count]')).toHaveText('3');
    const kawaii = page.locator('[data-item="kawaii-8bit"] td');
    await expect(kawaii.nth(0)).toHaveText('2');
    await expect(kawaii.nth(1).locator('[data-item-title]')).toHaveText('Kawaii 8bit');
    await expect(kawaii.nth(1).locator('.data-table__id')).toHaveText('haruta');
    await expect(kawaii.nth(2)).toHaveText('1:07');
    await expect(kawaii.nth(2)).toHaveCSS('font-variant-numeric', 'tabular-nums');
    await expect(kawaii.nth(3)).toHaveText('CC0 — opengameart.org/content/kawaii-8bit');
    await expect(page.locator('[data-item="happy-lullaby"] td').nth(2)).toHaveText('0:40');
    await expect(page.locator('[data-item="happy-clappy-loop"] td').nth(2)).toHaveText('0:18');
    await expect(page.locator('[data-item="happy-clappy-loop"] td').nth(3)).toHaveText(
      'Sem crédito'
    );
    // Sem a lista de cartões nem a ficha na coluna da direita.
    await expect(page.locator('.board__card')).toHaveCount(0);
    await expect(page.locator('.board__inspector')).toHaveCount(0);

    await expect(page.locator('.board__field')).toContainText('Reprodução');
    await expect(modeSelect(page)).toHaveValue('loop');
    await expect(page.locator('[data-r2-status]')).toHaveText('R2 conectado');
    await expect(page.locator('[data-save-status]')).toHaveAttribute('role', 'status');
    await expect(page.locator('[data-save-status]')).toHaveText('Sem alterações.');
    await expect(saveBtn(page)).toBeDisabled();
  });

  test('trocar o modo de reprodução conta como alteração e é salvo', async ({ page }) => {
    const calls = await mockMusicApi(page, musicFixture);
    await page.goto('/admin/music');
    await expect(rows(page)).toHaveCount(3);

    await modeSelect(page).selectOption('single');
    await expect(saveBtn(page)).toHaveText('Salvar 1 alteração');
    await expect(page.locator('[data-save-status]')).toHaveText('1 alteração não salva');
    await expect(rows(page).first().locator('.data-table__id')).toContainText('toca sozinha');

    // Voltar ao modo carregado desfaz a alteração.
    await modeSelect(page).selectOption('loop');
    await expect(saveBtn(page)).toHaveText('Salvar');
    await expect(saveBtn(page)).toBeDisabled();

    await modeSelect(page).selectOption('shuffle');
    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect((calls.puts[0] as { mode: string }).mode).toBe('shuffle');
    expect(calls.reindex).toBe(1);
    await expect(page.locator('[data-save-status]')).toHaveText('Alterações salvas.');
    await expect(saveBtn(page)).toBeDisabled();
  });

  test('edita o crédito de uma faixa no modal e salva', async ({ page }) => {
    const calls = await mockMusicApi(page, musicFixture);
    await page.goto('/admin/music');
    await page.locator('[data-action="select"][data-id="kawaii-8bit"]').click();

    const modal = dialog(page);
    await expect(modal).toBeVisible();
    await expect(modal).toHaveAttribute('aria-modal', 'true');
    await expect(modal.getByRole('heading', { name: 'Kawaii 8bit' })).toBeVisible();
    await expect(modal.locator('[data-position]')).toHaveText('Posição 2 de 3');
    await expect(modal.getByRole('button', { name: 'Tirar faixa' })).toBeVisible();
    await expect(modal.locator('[data-field="title"]')).toHaveValue('Kawaii 8bit');
    await expect(modal.locator('[data-field="artist"]')).toHaveValue('haruta');
    await expect(modal.getByText('Duração 1:07')).toBeVisible();
    await expect(modal.getByLabel('Trocar arquivo')).toBeAttached();

    await modal.getByLabel('Crédito / licença').fill('CC-BY 4.0 — haruta');
    await expect(page.locator('[data-item="kawaii-8bit"] td').nth(3)).toHaveText(
      'CC-BY 4.0 — haruta'
    );
    await expect(saveBtn(page)).toHaveText('Salvar 1 alteração');

    // Esc fecha e o foco volta para a linha.
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();
    await expect(page.locator('[data-item="kawaii-8bit"] [data-action="select"]')).toBeFocused();

    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    const saved = calls.puts[0] as { items: Record<string, Record<string, unknown>> };
    expect(saved.items['kawaii-8bit']).toMatchObject({
      title: 'Kawaii 8bit',
      artist: 'haruta',
      credit: 'CC-BY 4.0 — haruta',
      duration: 67.3,
    });
    expect(calls.deletes).toEqual([]);
  });

  test('digitar no modal troca só o texto da linha aberta (#593)', async ({ page }) => {
    await mockMusicApi(page, musicFixture);
    await page.goto('/admin/music');
    const open = page.locator('[data-item="kawaii-8bit"]');
    await open.locator('[data-action="select"]').click();
    await expect(dialog(page)).toBeVisible();
    // Depois de abrir: abrir redesenha a tabela para marcar a linha.
    const rowsBefore = await rows(page).elementHandles();

    const artist = dialog(page).locator('[data-field="artist"]');
    await artist.press('End');
    await artist.pressSequentially(' & co');
    await expect(open.locator('.data-table__id')).toHaveText('haruta & co');
    expect(
      await rows(page).evaluateAll(
        (els, before) => els.length === before.length && els.every((el, i) => el === before[i]),
        rowsBefore
      )
    ).toBe(true);
  });

  test('"Trocar arquivo" no modal devolve o foco ao campo de arquivo (#459)', async ({ page }) => {
    await mockMusicApi(page, musicFixture);
    await page.goto('/admin/music');
    await page.locator('[data-action="select"][data-id="kawaii-8bit"]').click();

    // Quem usa o teclado chega ao campo com Tab e escolhe o arquivo; o modal é redesenhado.
    const field = dialog(page).locator('[data-field="file"]');
    await field.focus();
    await field.setInputFiles({ name: 'troca.mp3', mimeType: 'audio/mpeg', buffer: SILENCE });
    await expect(page.locator('[data-toast]')).toContainText('Arquivo trocado');
    await expect(field).toBeFocused();
  });

  test('"Enviar faixa" pelo teclado: Tab chega ao envio, com foco visível, e Enter abre o seletor (#466)', async ({
    page,
  }) => {
    await mockMusicApi(page, musicFixture);
    // A espera pelo seletor entra antes de tudo: o Playwright liga a interceptação do seletor de
    // arquivo de forma assíncrona ao ganhar o primeiro ouvinte, e um Enter logo depois ainda podia
    // abrir o seletor nativo, sem o evento (1 em 15 rodadas).
    const chooser = page.waitForEvent('filechooser');
    await page.goto('/admin/music');
    // Quadro pronto: faixas na tabela, R2 lido e nada pendente (como nos outros testes da Música).
    await expect(rows(page)).toHaveCount(3);
    await expect(page.locator('[data-r2-status]')).toHaveText('R2 conectado');
    await expect(page.locator('[data-save-status]')).toHaveText('Sem alterações.');
    const input = page.locator('[data-upload-input]');
    await expect(input).toBeEnabled();

    // Do "Reprodução", o próximo Tab é o envio (o Salvar sem alterações está desabilitado).
    await modeSelect(page).focus();
    await page.keyboard.press('Tab');
    // O campo é visualmente oculto: o contorno do foco aparece no rótulo, que é o botão visível.
    await expect(page.locator('label.board__upload')).toHaveCSS('outline-style', 'solid');

    await expect(input).toBeFocused();
    await page.keyboard.press('Enter');
    await (await chooser).setFiles({ name: 'nova.mp3', mimeType: 'audio/mpeg', buffer: SILENCE });
    await expect(rows(page)).toHaveCount(4);
  });

  test('uploads tracks, reads the duration and saves the playlist', async ({ page }) => {
    const calls = await mockMusicApi(page, null);
    await page.goto('/admin/music');
    await expect(page.locator('[data-upload-input]')).toBeEnabled();

    await page.locator('[data-upload-input]').setInputFiles({
      name: 'happy-lullaby.mp3',
      mimeType: 'audio/mpeg',
      buffer: SILENCE,
    });
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().locator('[data-item-title]')).toHaveText('Happy lullaby');
    await expect(rows(page).first().locator('td').nth(2)).toHaveText('0:01');
    expect(calls.uploads[0]).toMatch(/^music\/happy-lullaby-[a-z0-9]+\.mp3$/);

    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(calls.reindex).toBe(1);
    const saved = calls.puts[0] as { order: string[]; items: Record<string, { key: string }> };
    expect(saved.order).toEqual(['happy-lullaby']);
    expect(saved.items['happy-lullaby']?.key).toBe(calls.uploads[0]);
    await expect(saveBtn(page)).toBeDisabled();
  });

  test('trocar o modo durante o envio de uma faixa não se perde quando o envio termina', async ({
    page,
  }) => {
    const calls = await mockMusicApi(page, musicFixture);
    // Segura o envio até o modo ser trocado (a rota mais nova vale primeiro).
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started = () => {};
    const uploadStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    await page.route('**/api/media/upload', async (route) => {
      started();
      await held;
      await route.fallback();
    });
    await page.goto('/admin/music');
    await expect(rows(page)).toHaveCount(3);

    await page.locator('[data-upload-input]').setInputFiles({
      name: 'nova-faixa.mp3',
      mimeType: 'audio/mpeg',
      buffer: SILENCE,
    });
    await uploadStarted;
    await modeSelect(page).selectOption('shuffle');
    release();

    await expect(rows(page)).toHaveCount(4);
    await expect(rows(page).last().locator('[data-item-title]')).toHaveText('Nova faixa');
    await expect(modeSelect(page)).toHaveValue('shuffle');
    await expect(saveBtn(page)).toHaveText('Salvar 2 alterações');

    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    const saved = calls.puts[0] as { mode: string; order: string[] };
    expect(saved.mode).toBe('shuffle');
    expect(saved.order).toEqual([
      'happy-lullaby',
      'kawaii-8bit',
      'happy-clappy-loop',
      'nova-faixa',
    ]);
  });

  test('reorders in the modal and deletes a removed track only after saving', async ({ page }) => {
    const calls = await mockMusicApi(page, musicFixture);
    await page.goto('/admin/music');
    await expect(rows(page)).toHaveCount(3);

    await page.locator('[data-action="select"][data-id="happy-lullaby"]').click();
    await dialog(page).getByRole('button', { name: 'Mover para baixo' }).click();
    await expect(dialog(page).locator('[data-position]')).toHaveText('Posição 2 de 3');
    await expect(rows(page).first().locator('[data-item-title]')).toHaveText('Kawaii 8bit');

    page.once('dialog', (confirm) => void confirm.accept());
    await dialog(page).getByRole('button', { name: 'Tirar faixa' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(rows(page)).toHaveCount(2);
    expect(calls.deletes).toEqual([]);

    await saveBtn(page).click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect((calls.puts[0] as { order: string[] }).order).toEqual([
      'kawaii-8bit',
      'happy-clappy-loop',
    ]);
    expect(calls.deletes).toEqual(['music/happy-lullaby-abc.mp3']);
  });
});
