// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ADMIN_PAGES_HOST,
  ADMIN_PRODUCTION_HOST,
  applyBetaNotice,
  BETA_ADMIN_NOTICE,
  isBetaAdminHost,
} from '../../src/lib/admin-env';

const layout = readFileSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/layouts/AdminLayout.astro'),
  'utf8'
);

describe('isBetaAdminHost (#517)', () => {
  it('o preview do Pages (beta e qualquer id) é beta', () => {
    expect(isBetaAdminHost('beta.s2gabbriela-admin.pages.dev')).toBe(true);
    expect(isBetaAdminHost('5a92db5a.s2gabbriela-admin.pages.dev')).toBe(true);
    expect(isBetaAdminHost('BETA.S2Gabbriela-Admin.pages.dev.')).toBe(true);
  });

  it('produção, local, E2E e outros hosts não são beta', () => {
    expect(isBetaAdminHost(ADMIN_PRODUCTION_HOST)).toBe(false);
    // O host do projeto Pages, sem subdomínio, é a produção do Pages (ADR 020).
    expect(isBetaAdminHost(ADMIN_PAGES_HOST)).toBe(false);
    expect(isBetaAdminHost('localhost')).toBe(false);
    expect(isBetaAdminHost('127.0.0.1')).toBe(false);
    expect(isBetaAdminHost('s2gabbriela.com')).toBe(false);
    expect(isBetaAdminHost('evils2gabbriela-admin.pages.dev')).toBe(false);
    expect(isBetaAdminHost('s2gabbriela-admin.pages.dev.example')).toBe(false);
  });
});

describe('aviso do admin beta (#517)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  /** O aviso como o `AdminLayout.astro` o renderiza: escondido no HTML. */
  function mountNotice() {
    const match = layout.match(/<p class="admin-beta-notice"[^>]*>\{BETA_ADMIN_NOTICE\}<\/p>/);
    expect(match).not.toBeNull();
    document.body.innerHTML = (match?.[0] ?? '').replace('{BETA_ADMIN_NOTICE}', BETA_ADMIN_NOTICE);
    return document.querySelector<HTMLElement>('[data-beta-notice]') as HTMLElement;
  }

  it('o layout renderiza o aviso escondido e o mostra pelo host', () => {
    expect(layout).toContain('applyBetaNotice(document, window.location.hostname)');
    const notice = mountNotice();
    expect(notice.hidden).toBe(true);
    expect(notice.getAttribute('role')).toBe('status');
  });

  it('no host de beta o aviso aparece, com o texto da decisão', () => {
    const notice = mountNotice();
    applyBetaNotice(document, 'beta.s2gabbriela-admin.pages.dev');
    expect(notice.hidden).toBe(false);
    expect(notice.textContent).toBe('Admin beta: as mudanças valem para o site oficial.');
  });

  it('na produção e no local o aviso continua escondido', () => {
    const notice = mountNotice();
    applyBetaNotice(document, ADMIN_PRODUCTION_HOST);
    expect(notice.hidden).toBe(true);
    applyBetaNotice(document, 'localhost');
    expect(notice.hidden).toBe(true);
  });
});
