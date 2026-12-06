import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type DirectoryManifest,
  isHexColor,
  listDirectoryEntries,
  parseDirectoryManifest,
  parseHexColorInput,
} from '../src/index';
import { type ProjectSource, planProjects } from '../src/ingest/plan-projects.ts';

/**
 * #720 — cor da fonte de cada case nas listas de Branding e Trabalhos: campo opcional do item do
 * Directory, um hex de 6 algarismos conferido pelo mesmo schema no save do admin (navegador e
 * Function) e na leitura do site, que o põe numa variável CSS.
 */

const DB = join(import.meta.dirname, '..', 'db');
const read = (name: string) => JSON.parse(readFileSync(join(DB, name), 'utf8'));

function manifest(textColor?: unknown): DirectoryManifest {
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
        ...(textColor === undefined ? {} : { textColor }),
      },
    },
  } as DirectoryManifest;
}

describe('cor da fonte do case no Directory (#720)', () => {
  it('o manifesto sem cor (o do R2 de antes do campo) continua válido', () => {
    const parsed = parseDirectoryManifest(manifest());
    expect(parsed.items['a-leste'].textColor).toBeUndefined();
    expect(listDirectoryEntries(parsed)[0]).not.toHaveProperty('textColor');
  });

  it('aceita um hex de 6 algarismos e o leva para a entrada da lista', () => {
    for (const color of ['#000000', '#ffffff', '#Ae90bA', '#95b7b7']) {
      const parsed = parseDirectoryManifest(manifest(color));
      expect(parsed.items['a-leste'].textColor).toBe(color);
      expect(listDirectoryEntries(parsed)[0].textColor).toBe(color);
    }
  });

  it('recusa o que não é hex de 6 algarismos, inclusive tentativa de injeção de CSS', () => {
    for (const color of [
      '#fff',
      '#ffffff80',
      'ffffff',
      '#gggggg',
      'red',
      'rgb(0, 0, 0)',
      ' #ffffff',
      '#ffffff ',
      '#ffffff\n',
      '#ffffff; background: url(https://x.test/a.png)',
      'var(--x)',
      '',
      null,
      0xffffff,
    ]) {
      expect(() => parseDirectoryManifest(manifest(color)), String(color)).toThrow();
      expect(isHexColor(color), String(color)).toBe(false);
    }
  });

  it('o campo do admin: vazio é sem cor; o # é opcional; sai em minúsculas', () => {
    expect(parseHexColorInput('')).toBeNull();
    expect(parseHexColorInput('  ')).toBeNull();
    expect(parseHexColorInput('#AE90BA')).toBe('#ae90ba');
    expect(parseHexColorInput(' ae90ba ')).toBe('#ae90ba');
    for (const value of ['#fff', '#ae90b', '#ae90bag', 'red', '##ae90ba', '#ae90ba;x']) {
      expect(parseHexColorInput(value), value).toBeUndefined();
    }
  });

  it('o fixture tem um case com cor em cada listagem e os outros sem', () => {
    const colors = (name: string) =>
      listDirectoryEntries(parseDirectoryManifest(read(name))).map((e) => e.textColor);
    expect(colors('branding.manifest.json')).toEqual([undefined, undefined, '#ffd166']);
    expect(colors('trabalhos.manifest.json')).toEqual([undefined, undefined, '#9ad1d4']);
  });

  it('o ingest mantém a cor salva no admin, mesmo quando a pasta troca de listagem', () => {
    const folder = (dirName: string, category?: 'trabalhos'): ProjectSource => ({
      dirName,
      relPath: dirName,
      files: [{ relPath: 'capa.jpg', fileName: 'capa.jpg', width: 10, height: 10 }],
      ...(category ? { category } : {}),
    });
    const plan = planProjects({
      projects: [folder('A Leste'), folder('Portra', 'trabalhos')],
      previous: { trabalhos: manifest('#9ad1d4') },
    });
    expect(plan.manifests.branding.items['a-leste'].textColor).toBe('#9ad1d4');
    expect(plan.manifests.trabalhos.items.portra).not.toHaveProperty('textColor');
    expect(parseDirectoryManifest(plan.manifests.branding)).toBeTruthy();
  });
});
