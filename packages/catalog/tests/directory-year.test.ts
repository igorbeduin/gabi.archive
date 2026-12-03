import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DIRECTORY_YEAR_MAX,
  DIRECTORY_YEAR_MIN,
  type DirectoryManifest,
  listDirectoryEntries,
  parseDirectoryManifest,
  parseDirectoryYearInput,
} from '../src/index';
import { type ProjectSource, planProjects } from '../src/ingest/plan-projects.ts';

/**
 * #721 — ano de cada case nas listas de Branding e Trabalhos: campo opcional do item do Directory,
 * conferido no save do admin e na leitura do site pelo mesmo schema.
 */

const DB = join(import.meta.dirname, '..', 'db');
const read = (name: string) => JSON.parse(readFileSync(join(DB, name), 'utf8'));

function manifest(year?: unknown): DirectoryManifest {
  return {
    version: 1,
    catalog: 'directory',
    category: 'trabalhos',
    order: ['a-leste'],
    items: {
      'a-leste': {
        id: 'a-leste',
        slug: 'a-leste',
        title: 'A Leste',
        category: 'trabalhos',
        hover: { key: 'hover/a-leste.jpg' },
        ...(year === undefined ? {} : { year }),
      },
    },
  } as DirectoryManifest;
}

describe('ano do case no Directory (#721)', () => {
  it('o manifesto sem ano (o do R2 de antes do campo) continua válido', () => {
    const parsed = parseDirectoryManifest(manifest());
    expect(parsed.items['a-leste'].year).toBeUndefined();
    expect(listDirectoryEntries(parsed)[0]).not.toHaveProperty('year');
  });

  it('aceita um ano inteiro na faixa e o leva para a entrada da lista', () => {
    for (const year of [DIRECTORY_YEAR_MIN, 2025, 2026, DIRECTORY_YEAR_MAX]) {
      const parsed = parseDirectoryManifest(manifest(year));
      expect(parsed.items['a-leste'].year).toBe(year);
      expect(listDirectoryEntries(parsed)[0].year).toBe(year);
    }
  });

  it('recusa ano fora da faixa, fracionário, em texto ou nulo (admin e site)', () => {
    for (const year of [
      DIRECTORY_YEAR_MIN - 1,
      DIRECTORY_YEAR_MAX + 1,
      26,
      20260,
      2025.5,
      Number.NaN,
      '2026',
      '<b>2026</b>',
      null,
    ]) {
      expect(() => parseDirectoryManifest(manifest(year)), String(year)).toThrow();
    }
  });

  it('o campo do admin: vazio é sem ano; só algarismos na faixa viram o ano', () => {
    expect(parseDirectoryYearInput('')).toBeNull();
    expect(parseDirectoryYearInput('   ')).toBeNull();
    expect(parseDirectoryYearInput('2026')).toBe(2026);
    expect(parseDirectoryYearInput(' 2025 ')).toBe(2025);
    for (const value of ['1899', '2101', '26', '2025.5', '2e3', '-2026', '20 26', 'abc', '0x7EA']) {
      expect(parseDirectoryYearInput(value), value).toBeUndefined();
    }
  });

  it('o fixture traz os anos do Figma e o case sem ano no Figma fica sem ano', () => {
    const trabalhos = parseDirectoryManifest(read('trabalhos.manifest.json'));
    const branding = parseDirectoryManifest(read('branding.manifest.json'));
    expect(
      Object.fromEntries(listDirectoryEntries(trabalhos).map((e) => [e.title, e.year]))
    ).toEqual({ 'Fylhas do Dragão': 2026, 'A Leste': 2026, 'Djs Gostosas': 2026 });
    expect(
      Object.fromEntries(listDirectoryEntries(branding).map((e) => [e.title, e.year]))
    ).toEqual({
      Langart: 2025,
      'Leticila Piercer': 2025,
      'Catarine Camargo': undefined,
    });
  });

  it('o ingest mantém o ano salvo no admin, mesmo quando a pasta troca de listagem', () => {
    const folder = (dirName: string, category?: 'trabalhos'): ProjectSource => ({
      dirName,
      relPath: dirName,
      files: [{ relPath: 'capa.jpg', fileName: 'capa.jpg', width: 10, height: 10 }],
      ...(category ? { category } : {}),
    });
    const previous = manifest(2026);
    const plan = planProjects({
      projects: [folder('A Leste'), folder('Portra', 'trabalhos')],
      previous: { trabalhos: previous },
    });
    // "A Leste" foi para o Branding (categoria padrão): o ano vai junto.
    expect(plan.manifests.branding.items['a-leste'].year).toBe(2026);
    expect(plan.manifests.trabalhos.items.portra).not.toHaveProperty('year');
    expect(parseDirectoryManifest(plan.manifests.branding)).toBeTruthy();
  });
});
