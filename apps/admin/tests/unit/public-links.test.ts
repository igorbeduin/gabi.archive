import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { publicHrefFrom } from '../../src/lib/public-site';

const adminSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');

describe('links para o site sem host fixo (#517)', () => {
  it('publicHrefFrom usa a origem do build, com ou sem barra no fim', () => {
    expect(publicHrefFrom('https://beta-gabi-archive.example.dev/', '/showcase/x')).toBe(
      'https://beta-gabi-archive.example.dev/showcase/x'
    );
    expect(publicHrefFrom('https://site.example.dev', 'about')).toBe(
      'https://site.example.dev/about'
    );
    expect(publicHrefFrom('', '/showcase/x')).toBe('/showcase/x');
  });

  it('nenhum código do admin escreve o host do site (workers.dev) à mão', () => {
    const files = readdirSync(adminSrc, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(ts|astro|js|mjs)$/.test(file))
      .map((file) => path.join(adminSrc, file));
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((file) =>
      /https?:\/\/[\w.-]*gabi-archive[\w.-]*\.workers\.dev/i.test(readFileSync(file, 'utf8'))
    );
    expect(offenders).toEqual([]);
  });
});
