import type { Page } from '@playwright/test';

/**
 * Acrescenta cópias da última linha da lista de Branding ou Trabalhos (`.directory`) até ela ter
 * `count` linhas. A lista é só CSS, então as cópias valem como cases a mais (#469, #540).
 */
export async function growList(page: Page, count: number): Promise<void> {
  await page.locator('.directory').evaluate((list, n) => {
    const rows = list.querySelectorAll(':scope > .video-hover-trigger');
    const last = rows[rows.length - 1];
    for (let i = rows.length; i < n; i++) {
      list.appendChild(last.cloneNode(true));
    }
  }, count);
}
