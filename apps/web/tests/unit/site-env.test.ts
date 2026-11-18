import { describe, expect, it } from 'vitest';
import { SITE_PRODUCTION_HOST, siteEnvOf } from '../../src/lib/site-env';

describe('siteEnvOf (#515)', () => {
  it('o alias beta e as URLs de versão são beta', () => {
    expect(siteEnvOf('beta-gabi-archive.beduinigor.workers.dev')).toBe('beta');
    expect(siteEnvOf('a1b2c3d4-gabi-archive.beduinigor.workers.dev')).toBe('beta');
    expect(siteEnvOf('BETA-Gabi-Archive.beduinigor.workers.dev.')).toBe('beta');
  });

  it('produção, domínio próprio e qualquer outro host são produção', () => {
    expect(siteEnvOf(SITE_PRODUCTION_HOST)).toBe('production');
    expect(siteEnvOf('gabiarchive.com')).toBe('production');
    expect(siteEnvOf('www.gabiarchive.com.br')).toBe('production');
    expect(siteEnvOf('localhost')).toBe('production');
    expect(siteEnvOf('127.0.0.1')).toBe('production');
    expect(siteEnvOf('')).toBe('production');
  });

  it('sufixos parecidos não viram beta', () => {
    expect(siteEnvOf('-gabi-archive.beduinigor.workers.dev')).toBe('production');
    expect(siteEnvOf('evilgabi-archive.beduinigor.workers.dev')).toBe('production');
    expect(siteEnvOf('beta-gabi-archive.beduinigor.workers.dev.evil.test')).toBe('production');
  });
});
