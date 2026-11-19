// @vitest-environment node
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import BetaBadge from '../../src/components/ui/BetaBadge/BetaBadge.astro';

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

describe('BetaBadge (#515)', () => {
  it('no host de beta mostra o selo', async () => {
    const html = await container.renderToString(BetaBadge, {
      props: { host: 'beta-gabi-archive.beduinigor.workers.dev', label: 'beta' },
    });
    expect(html).toContain('data-beta-badge');
    // A classe é o que o E2E `beta-badge.spec.ts` copia no `injectBadge`.
    expect(html).toMatch(/class="beta-badge"/);
    expect(html).toMatch(/>beta</);
  });

  it('na produção e no local, nada', async () => {
    for (const host of ['gabi-archive.beduinigor.workers.dev', 'localhost']) {
      const html = await container.renderToString(BetaBadge, { props: { host, label: 'beta' } });
      expect(html).not.toContain('data-beta-badge');
    }
  });
});
