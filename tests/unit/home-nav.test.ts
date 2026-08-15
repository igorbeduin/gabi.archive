import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NAV_HALO_COLOR,
  defaultHomeNavItems,
  haloColorForNavHref,
} from '../../src/components/HomeNav/home-nav';

describe('haloColorForNavHref', () => {
  it('maps each HomeNav item to its haloColor', () => {
    for (const item of defaultHomeNavItems) {
      expect(haloColorForNavHref(item.href)).toBe(item.haloColor);
    }
  });

  it('uses the default drawer pink for Home (not on the HomeNav board)', () => {
    expect(haloColorForNavHref('/')).toBe(DEFAULT_NAV_HALO_COLOR);
    expect(DEFAULT_NAV_HALO_COLOR.toLowerCase()).toBe('#fdc5f6');
  });

  it('falls back to the default pink for unknown hrefs', () => {
    expect(haloColorForNavHref('/nope')).toBe(DEFAULT_NAV_HALO_COLOR);
  });
});
