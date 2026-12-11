import { DEFAULT_R2_MEDIA_BASE } from '@gabi/catalog/resolve-url';

/**
 * O host e o padrão da URL pública do bucket de mídia (ADR 010, ADR 020), num módulo sem o
 * Playwright, para o unitário `tests/unit/e2e-r2-fixture.test.ts` conferir que casam com o
 * `DEFAULT_R2_MEDIA_BASE`.
 */
const origin = new URL(DEFAULT_R2_MEDIA_BASE).origin;

/** O host da mídia, para seletores e `toContain` das specs. */
export const R2_MEDIA_HOST = new URL(DEFAULT_R2_MEDIA_BASE).host;

/** Qualquer URL do bucket de mídia, pela origem pública dele. */
export const R2_PUBLIC = new RegExp(`^${origin.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}/`);
