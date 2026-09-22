import { describe, expect, it } from 'vitest';
import {
  compareNatural,
  isOpaqueName,
  parseTitleAndDate,
  prettifyName,
  slugify,
  stripOrderPrefix,
  uniqueKey,
} from '../src/ingest/names.ts';

describe('slugify', () => {
  it('strips accents, case and punctuation', () => {
    expect(slugify('Fylhas do Dragão')).toBe('fylhas-do-dragao');
    expect(slugify('Leticila Piercer!')).toBe('leticila-piercer');
  });

  it('never returns an empty or dangling slug', () => {
    expect(slugify('   ')).toBe('item');
    expect(slugify('—')).toBe('item');
    expect(slugify('a'.repeat(80))).toHaveLength(72);
  });
});

describe('stripOrderPrefix', () => {
  it('reads the manual position out of the folder name', () => {
    expect(stripOrderPrefix('01-langart')).toEqual({ order: 1, rest: 'langart' });
    expect(stripOrderPrefix('02_A Leste')).toEqual({ order: 2, rest: 'A Leste' });
    expect(stripOrderPrefix('3. Djs Gostosas')).toEqual({ order: 3, rest: 'Djs Gostosas' });
    expect(stripOrderPrefix('10 - Catarine')).toEqual({ order: 10, rest: 'Catarine' });
  });

  it('leaves names that only look numbered alone', () => {
    expect(stripOrderPrefix('Langart')).toEqual({ order: null, rest: 'Langart' });
    expect(stripOrderPrefix('2024')).toEqual({ order: null, rest: '2024' });
  });
});

describe('prettifyName', () => {
  it('title-cases machine-ish names', () => {
    expect(prettifyName('langart_studio')).toBe('Langart Studio');
    expect(prettifyName('fylhas-do-dragao')).toBe('Fylhas do Dragao');
  });

  it('keeps names that are already written', () => {
    expect(prettifyName('Leticila Piercer')).toBe('Leticila Piercer');
    expect(prettifyName('A Leste.png')).toBe('A Leste');
  });
});

describe('parseTitleAndDate', () => {
  it('splits a trailing year', () => {
    expect(parseTitleAndDate('Zine Soft and Gentle, 2026.jpg')).toEqual({
      title: 'Zine Soft and Gentle',
      date: '2026',
    });
    expect(parseTitleAndDate('Cavalo — 2024.png')).toEqual({ title: 'Cavalo', date: '2024' });
    expect(parseTitleAndDate('serpente_2019.jpg')).toEqual({ title: 'Serpente', date: '2019' });
    expect(parseTitleAndDate('Gravura (2020).webp')).toEqual({ title: 'Gravura', date: '2020' });
  });

  it('leaves the date empty when the name has none', () => {
    expect(parseTitleAndDate('cianotipia.jpg')).toEqual({ title: 'Cianotipia', date: '' });
  });

  it('only reads plausible years, so camera names stay whole', () => {
    expect(parseTitleAndDate('IMG_0099.jpg')).toEqual({ title: 'IMG 0099', date: '' });
    expect(parseTitleAndDate('DSC_3141.jpg')).toEqual({ title: 'DSC 3141', date: '' });
    expect(parseTitleAndDate('Gravura_1890.jpg')).toEqual({ title: 'Gravura', date: '1890' });
  });
});

describe('uniqueKey', () => {
  it('suffixes collisions and reserves what it hands out', () => {
    const taken = new Set<string>();
    expect(uniqueKey('flor', taken)).toBe('flor');
    expect(uniqueKey('flor', taken)).toBe('flor-2');
    expect(uniqueKey('flor', taken)).toBe('flor-3');
  });
});

describe('compareNatural', () => {
  it('orders like a file manager', () => {
    expect(['img10.jpg', 'img2.jpg'].sort(compareNatural)).toEqual(['img2.jpg', 'img10.jpg']);
  });
});

describe('isOpaqueName', () => {
  it('spots names with no editorial meaning', () => {
    expect(isOpaqueName('IMG_2043.jpg')).toBe(true);
    expect(isOpaqueName('01.png')).toBe(true);
    expect(isOpaqueName('DSC0001.jpg')).toBe(true);
    expect(isOpaqueName('cartao-fidelidade.png')).toBe(false);
  });
});
