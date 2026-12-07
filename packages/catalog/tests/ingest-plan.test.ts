import { describe, expect, it } from 'vitest';
import {
  isShowcaseMedia,
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
  parseShowcaseCase,
  type ShowcaseCase,
} from '../src/index';
import { buildDatabaseIndex } from '../src/ingest/build-index.ts';
import { planArchive } from '../src/ingest/plan-archive.ts';
import { planColagens } from '../src/ingest/plan-colagens.ts';
import { type ProjectSource, planProjects } from '../src/ingest/plan-projects.ts';
import type { SourceFile } from '../src/ingest/types.ts';

/** Só as mídias do case (sem os blocos de texto da #348). */
const mediaOf = (entry: ShowcaseCase) => entry.media.filter(isShowcaseMedia);

function file(relPath: string, width = 1600, height = 1200): SourceFile {
  return { relPath, fileName: relPath.split('/').pop() || relPath, width, height };
}

function project(overrides: Partial<ProjectSource> & { dirName: string }): ProjectSource {
  return {
    relPath: overrides.relPath ?? overrides.dirName,
    files: [],
    ...overrides,
  };
}

describe('planArchive', () => {
  it('publishes exactly what the folder holds, in natural order', () => {
    const plan = planArchive({
      files: [file('cavalo-10.jpg'), file('cavalo-2.jpg'), file('flor, 2024.png')],
    });

    expect(plan.manifest.order).toEqual(['cavalo-2', 'cavalo-10', 'flor']);
    expect(parseArchiveManifest(plan.manifest)).toBeTruthy();
    expect(plan.manifest.items.flor).toMatchObject({
      key: 'archive/flor',
      title: 'Flor',
      date: '2024',
      ext: 'png',
      width: 1600,
      height: 1200,
    });
  });

  it('asks for the three objects ResponsiveImage looks for', () => {
    const plan = planArchive({ files: [file('cavalo.jpg')] });
    const keys = plan.assets.map((asset) => asset.key);

    expect(keys).toEqual(['archive/cavalo.jpg', 'archive/cavalo.webp', 'archive/cavalo.avif']);
    expect(plan.assets[0].action).toBe('copy');
    expect(plan.assets[1].action).toBe('encode');
  });

  it('re-encodes formats the fallback <img> cannot use', () => {
    const plan = planArchive({ files: [file('textura.tiff')] });

    expect(plan.manifest.items.textura.ext).toBe('jpg');
    expect(plan.assets[0]).toEqual({
      source: 'textura.tiff',
      key: 'archive/textura.jpg',
      action: 'encode',
    });
  });

  it('honours the sidecar order and metadata', () => {
    const plan = planArchive({
      files: [file('a.jpg'), file('b.jpg')],
      sidecar: {
        order: ['b.jpg', 'a.jpg'],
        items: { 'b.jpg': { title: 'Bordado', date: '1999', client: 'Ateliê' } },
      },
    });

    // Ids follow the file names, so editing copy never moves an object key.
    expect(plan.manifest.order).toEqual(['b', 'a']);
    expect(plan.manifest.items.b).toMatchObject({
      key: 'archive/b',
      title: 'Bordado',
      date: '1999',
      client: 'Ateliê',
    });
  });

  it('lets the sidecar rename an id', () => {
    const plan = planArchive({
      files: [file('IMG_2043.jpg')],
      sidecar: { items: { 'IMG_2043.jpg': { id: 'zine-soft-and-gentle' } } },
    });

    expect(plan.manifest.order).toEqual(['zine-soft-and-gentle']);
    expect(plan.manifest.items['zine-soft-and-gentle'].key).toBe('archive/zine-soft-and-gentle');
  });

  it('não grava alt: o alt da imagem é sempre o título (#384)', () => {
    const plan = planArchive({
      files: [file('IMG_0099.jpg')],
      sidecar: { items: { 'IMG_0099.jpg': { title: 'Serpente', date: '2019' } } },
    });

    expect(plan.manifest.items['img-0099']).toMatchObject({ title: 'Serpente', date: '2019' });
    expect(plan.manifest.items['img-0099']).not.toHaveProperty('alt');
  });

  it('keeps metadata typed by hand when a file is re-ingested', () => {
    const previous = planArchive({
      files: [file('flor.jpg')],
    }).manifest;
    previous.items.flor.title = 'Flor de Maio';
    previous.items.flor.client = 'Gabi';

    const plan = planArchive({ files: [file('flor.jpg')], previous });

    // O título salvo vence o derivado do nome do arquivo (#91).
    expect(plan.manifest.items.flor).toMatchObject({
      title: 'Flor de Maio',
      client: 'Gabi',
    });
  });

  it('keeps the bilingual title saved in the admin, unless the sidecar declares one (#91)', () => {
    const previous = planArchive({ files: [file('flor.jpg'), file('cavalo.jpg')] }).manifest;
    previous.items.flor.title = { pt: 'Flor de Maio', en: 'May Flower' };
    previous.items.cavalo.title = { pt: 'Cavalo salvo', en: 'Saved horse' };

    const plan = planArchive({
      files: [file('flor.jpg'), file('cavalo.jpg')],
      sidecar: { items: { 'cavalo.jpg': { title: 'Cavalo da pasta' } } },
      previous,
    });

    expect(plan.manifest.items.flor.title).toEqual({ pt: 'Flor de Maio', en: 'May Flower' });
    // O sidecar vence no PT; o EN do admin fica.
    expect(plan.manifest.items.cavalo.title).toEqual({ pt: 'Cavalo da pasta', en: 'Saved horse' });
  });

  it('lists the items a replace takes off the Acervo, and none in merge (#91)', () => {
    const previous = planArchive({ files: [file('velha.jpg'), file('nova.jpg')] }).manifest;
    // Enviado pelo admin: não tem arquivo na pasta.
    previous.items['do-admin'] = {
      ...previous.items.velha,
      id: 'do-admin',
      key: 'archive/do-admin',
    };
    previous.order.push('do-admin');

    const replace = planArchive({ files: [file('nova.jpg')], previous });
    expect(replace.removedItems).toEqual(['velha', 'do-admin']);

    const merge = planArchive({ files: [file('nova.jpg')], previous, mode: 'merge' });
    expect(merge.removedItems).toEqual([]);
  });

  it('reports keys the previous catalog had and the folder dropped', () => {
    const previous = planArchive({ files: [file('velha.jpg'), file('nova.jpg')] }).manifest;
    const plan = planArchive({ files: [file('nova.jpg')], previous });

    expect(plan.manifest.order).toEqual(['nova']);
    expect(plan.droppedKeys).toEqual([
      'archive/velha.jpg',
      'archive/velha.webp',
      'archive/velha.avif',
    ]);
  });

  it('keeps the old items in merge mode, new ones at the end (#408)', () => {
    const previous = planArchive({ files: [file('velha.jpg')] }).manifest;
    const plan = planArchive({ files: [file('nova.jpg')], previous, mode: 'merge' });

    expect(plan.manifest.order).toEqual(['velha', 'nova']);
    expect(plan.droppedKeys).toEqual([]);
  });

  it('turns videos into still posters and leaves the file off the bucket', () => {
    const plan = planArchive({ files: [file('reel.mp4', 1920, 1080), file('flor.jpg')] });

    expect(plan.manifest.order).toEqual(['flor', 'reel']);
    expect(plan.manifest.items.reel).toMatchObject({
      key: 'archive/reel',
      ext: 'jpg',
      width: 1920,
      height: 1080,
    });
    expect(plan.assets.filter((asset) => asset.source === 'reel.mp4')).toEqual([
      { source: 'reel.mp4', key: 'archive/reel.jpg', action: 'encode' },
      { source: 'reel.mp4', key: 'archive/reel.webp', action: 'encode' },
      { source: 'reel.mp4', key: 'archive/reel.avif', action: 'encode' },
    ]);
    expect(plan.assets.some((asset) => asset.key.endsWith('.mp4'))).toBe(false);
    expect(plan.warnings.join(' ')).toContain('reel.mp4');
  });

  it('refuses an empty replace so prune cannot wipe the live gallery', () => {
    const previous = planArchive({ files: [file('flor.jpg')] }).manifest;
    const plan = planArchive({ files: [], previous });

    expect(plan.manifest.order).toEqual(['flor']);
    expect(plan.droppedKeys).toEqual([]);
    expect(plan.assets).toEqual([]);
    expect(plan.warnings.join(' ')).toContain('refusing empty replace');
  });

  it('still skips gifs in the gallery', () => {
    const plan = planArchive({ files: [file('loop.gif'), file('flor.jpg')] });

    expect(plan.manifest.order).toEqual(['flor']);
    expect(plan.warnings.join(' ')).toContain('loop.gif');
  });

  describe('título de item novo pelo nome do arquivo (#292)', () => {
    const directories = {
      trabalhos: parseDirectoryManifest({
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
          },
        },
      }),
    };

    it('tira o prefixo conhecido do título, sem mudar o id', () => {
      const plan = planArchive({
        files: [
          file('aleste-cartazinbloom2-2026.jpg'),
          file('projetopessoal-flores2.png'),
          file('xyz-cartaz.jpg'),
        ],
        directories,
      });

      // Ids e keys seguem o nome do arquivo como antes.
      expect(plan.manifest.order).toEqual([
        'aleste-cartazinbloom2',
        'projetopessoal-flores2',
        'xyz-cartaz',
      ]);
      expect(plan.manifest.items['aleste-cartazinbloom2']).toMatchObject({
        key: 'archive/aleste-cartazinbloom2',
        title: 'Cartazinbloom 2',
        date: '2026',
      });
      expect(plan.manifest.items['projetopessoal-flores2']).toMatchObject({
        title: 'Flores 2',
        date: '',
      });
      expect(plan.manifest.items['xyz-cartaz']).toMatchObject({ title: 'Xyz cartaz' });
    });

    it('não reescreve o título de item que já existe', () => {
      // Como os itens que já estão no R2: título gerado pela regra antiga.
      const previous = planArchive({ files: [file('aleste-cartazinbloom2-2026.jpg')] }).manifest;
      previous.items['aleste-cartazinbloom2'].title = 'ALESTE cartazinbloom2 2026';
      const edited = { ...previous.items['aleste-cartazinbloom2'] };

      const plan = planArchive({
        files: [file('aleste-cartazinbloom2-2026.jpg')],
        previous,
        directories,
      });

      expect(plan.manifest.items['aleste-cartazinbloom2'].title).toBe('ALESTE cartazinbloom2 2026');
      expect(plan.manifest.items['aleste-cartazinbloom2']).toEqual(edited);
    });

    it('um alt antigo salvo no R2 sai na próxima ingestão (#384)', () => {
      const previous = planArchive({
        files: [file('aleste-cartazinbloom2-2026.jpg'), file('xyz-cartaz.jpg')],
        directories,
      }).manifest;
      previous.items['aleste-cartazinbloom2'].title = 'Cartaz In Bloom';
      previous.items['aleste-cartazinbloom2'].alt = 'A Leste — Cartazinbloom 2';
      previous.items['xyz-cartaz'].title = 'Cartaz XYZ';

      const plan = planArchive({
        files: [file('aleste-cartazinbloom2-2026.jpg'), file('xyz-cartaz.jpg')],
        previous,
        directories,
      });

      expect(plan.manifest.items['aleste-cartazinbloom2'].title).toBe('Cartaz In Bloom');
      expect(plan.manifest.items['aleste-cartazinbloom2']).not.toHaveProperty('alt');
      expect(plan.manifest.items['xyz-cartaz'].title).toBe('Cartaz XYZ');
    });

    it('reingerir um item novo sem edição não muda o título', () => {
      const first = planArchive({ files: [file('aleste-cartazinbloom2-2026.jpg')], directories });
      const again = planArchive({
        files: [file('aleste-cartazinbloom2-2026.jpg')],
        previous: first.manifest,
        directories,
      });

      expect(again.manifest).toEqual(first.manifest);
    });

    it('o título do sidecar vence o do nome do arquivo', () => {
      const plan = planArchive({
        files: [file('aleste-cartazinbloom2-2026.jpg')],
        sidecar: { items: { 'aleste-cartazinbloom2-2026.jpg': { title: 'Cartaz Bloom' } } },
        directories,
      });

      expect(plan.manifest.items['aleste-cartazinbloom2'].title).toBe('Cartaz Bloom');
    });
  });
});

describe('planColagens', () => {
  it('keeps stickers in natural order, colagem12 included as a piece', () => {
    const plan = planColagens({
      files: [
        file('colagem10.png', 400, 500),
        file('colagem2.png', 800, 600),
        file('colagem12.png', 1122, 1680),
        file('colagem_02.png', 200, 200),
        file('colagem', 10, 10),
      ],
    });

    // O céu é peça comum desde a #34 (sem `background`).
    expect(plan.manifest.order).toEqual(['colagem-02', 'colagem2', 'colagem10', 'colagem12']);
    expect(plan.manifest.items.colagem2).toMatchObject({
      key: 'colagens/colagem2',
      ext: 'png',
      width: 800,
      height: 600,
    });
    expect(plan.manifest.background).toBeUndefined();
    expect(plan.manifest.items.colagem12).toMatchObject({
      key: 'colagens/colagem12',
      ext: 'png',
      width: 1122,
      height: 1680,
    });
    expect(parseColagensManifest(plan.manifest)).toBeTruthy();
    expect(plan.assets.map((asset) => asset.key)).toEqual(
      expect.arrayContaining([
        'colagens/colagem12.png',
        'colagens/colagem12.webp',
        'colagens/colagem12.avif',
        'colagens/colagem2.png',
        'colagens/colagem2.webp',
        'colagens/colagem2.avif',
      ])
    );
    expect(plan.warnings.join(' ')).toContain('ignoring unsupported file "colagem"');
  });

  it('keeps the edited title when the id stays the same, without z, rotation or scale (#305)', () => {
    const previous = planColagens({ files: [file('colagem1.png')] }).manifest;
    previous.items.colagem1 = { ...previous.items.colagem1, title: 'Envelope' };

    const plan = planColagens({ files: [file('colagem1.png')], previous });

    expect(plan.manifest.items.colagem1).toMatchObject({ title: 'Envelope' });
    expect(plan.manifest.items.colagem1).not.toHaveProperty('rotation');
  });

  it('lists the pieces a replace takes off, and none in merge (#91)', () => {
    const previous = planColagens({ files: [file('colagem1.png'), file('colagem2.png')] }).manifest;

    const replace = planColagens({ files: [file('colagem1.png')], previous });
    expect(replace.removedItems).toEqual(['colagem2']);

    const merge = planColagens({ files: [file('colagem1.png')], previous, mode: 'merge' });
    expect(merge.removedItems).toEqual([]);
  });
});

describe('planProjects', () => {
  it('turns one folder into a listing entry and a page', () => {
    const plan = planProjects({
      projects: [
        project({
          dirName: '01-Langart',
          files: [file('capa.jpg'), file('01-cartao.png'), file('02-papelaria.png')],
        }),
      ],
    });

    expect(plan.manifests.branding.order).toEqual(['langart']);
    expect(parseDirectoryManifest(plan.manifests.branding)).toBeTruthy();
    expect(plan.manifests.branding.items.langart).toMatchObject({
      slug: 'langart',
      title: 'Langart',
      category: 'branding',
      hover: { key: 'hover/langart.jpg', width: 1600, height: 1200 },
    });

    const [showcase] = plan.cases;
    expect(parseShowcaseCase(showcase)).toBeTruthy();
    expect(mediaOf(showcase).map((item) => item.src)).toEqual([
      'showcase/langart-01.png',
      'showcase/langart-02.png',
    ]);
    expect(showcase.videoPreview).toBe('hover/langart.jpg');
  });

  it('reads the category from a grouping folder and from the metadata', () => {
    const plan = planProjects({
      projects: [
        project({
          dirName: 'A Leste',
          relPath: 'trabalhos/A Leste',
          category: 'trabalhos',
          files: [file('capa.jpg')],
        }),
        project({ dirName: 'Portra', files: [file('capa.jpg')], meta: { category: 'trabalhos' } }),
        project({ dirName: 'Catarine', files: [file('capa.jpg')] }),
      ],
    });

    expect(plan.manifests.trabalhos.order).toEqual(['a-leste', 'portra']);
    expect(plan.manifests.branding.order).toEqual(['catarine']);
  });

  it('orders by the folder prefix, then by title', () => {
    const plan = planProjects({
      projects: [
        project({ dirName: 'Zeta', files: [file('capa.jpg')] }),
        project({ dirName: '02-Beta', files: [file('capa.jpg')] }),
        project({ dirName: '01-Gama', files: [file('capa.jpg')] }),
        project({ dirName: 'Alfa', files: [file('capa.jpg')] }),
      ],
    });

    expect(plan.manifests.branding.order).toEqual(['gama', 'beta', 'alfa', 'zeta']);
  });

  it('uses the cover as the only section when the folder has nothing else', () => {
    const plan = planProjects({
      projects: [project({ dirName: 'Catarine', files: [file('capa.jpg')] })],
    });

    expect(plan.cases[0].media).toHaveLength(1);
    expect(mediaOf(plan.cases[0])[0].src).toBe('showcase/catarine-01.jpg');
  });

  it('lets the metadata pick the cover and the order', () => {
    const plan = planProjects({
      projects: [
        project({
          dirName: 'Langart',
          files: [file('a.jpg'), file('b.jpg'), file('c.jpg')],
          meta: {
            title: 'Langart Studio',
            slug: 'langart-studio',
            cover: 'c.jpg',
            description: 'Identidade completa.',
            media: [{ file: 'b.jpg' }, { file: 'a.jpg', fullWidth: false }],
          },
        }),
      ],
    });

    const item = plan.manifests.branding.items['langart-studio'];
    expect(item.title).toBe('Langart Studio');
    expect(item.hover.key).toBe('hover/langart-studio.jpg');
    expect(plan.cases[0].description).toBe('Identidade completa.');
    expect(plan.cases[0].media[0]).toMatchObject({ src: 'showcase/langart-studio-01.jpg' });
    expect(plan.cases[0].media[1]).toMatchObject({ src: 'showcase/langart-studio-02.jpg' });
  });

  it('não grava fullWidth, nem quando o projeto.json o declara: o campo é obsoleto (#374)', () => {
    const plan = planProjects({
      projects: [
        project({
          dirName: 'Langart',
          files: [file('capa.jpg'), file('a.jpg'), file('b.jpg')],
          meta: {
            media: [
              { file: 'a.jpg', fullWidth: false },
              { file: 'b.jpg', fullWidth: true },
            ],
          },
        }),
      ],
    });

    expect(plan.cases[0].media).toHaveLength(2);
    for (const item of plan.cases[0].media) {
      expect(item).not.toHaveProperty('fullWidth');
    }
  });

  it('não grava alt nas mídias nem no hover: o alt é o título do projeto (#384)', () => {
    const plan = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg'), file('IMG_2043.jpg')] })],
    });

    expect(mediaOf(plan.cases[0])[0]).not.toHaveProperty('alt');
    expect(plan.manifests.branding.items.langart.hover).not.toHaveProperty('alt');
  });

  it('skips a folder with no image, since the hover background is an <img>', () => {
    const plan = planProjects({
      projects: [project({ dirName: 'Reel', files: [file('reel.mp4')] })],
    });

    expect(plan.manifests.branding.order).toEqual([]);
    expect(plan.warnings.join(' ')).toContain('no image to use as hover background');
  });

  it('keeps video in the page while the cover stays an image', () => {
    const plan = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg'), file('teaser.mp4')] })],
    });

    expect(plan.cases[0].media).toEqual([
      expect.objectContaining({ type: 'video', src: 'showcase/langart-01.mp4' }),
    ]);
    expect(plan.assets.some((asset) => asset.key === 'showcase/langart-01.webp')).toBe(false);
  });

  it('honours hidden folders and unique slugs', () => {
    const plan = planProjects({
      projects: [
        project({ dirName: 'Rascunho', files: [file('capa.jpg')], meta: { hidden: true } }),
        project({ dirName: 'Langart', relPath: 'a/Langart', files: [file('capa.jpg')] }),
        project({ dirName: 'Langart', relPath: 'b/Langart', files: [file('capa.jpg')] }),
      ],
    });

    expect(plan.manifests.branding.order).toEqual(['langart', 'langart-2']);
  });

  it('moves a folder to the other listing in merge instead of duplicating the slug', () => {
    // Langart moved to trabalhos/: the folder wins over the old Branding entry.
    const previous = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg')] })],
    });
    const plan = planProjects({
      projects: [
        project({
          dirName: 'Langart',
          relPath: 'trabalhos/Langart',
          category: 'trabalhos',
          files: [file('capa.jpg')],
        }),
      ],
      previous: previous.manifests,
      mode: 'merge',
    });
    expect(plan.manifests.trabalhos.order).toEqual(['langart']);
    expect(plan.manifests.branding.order).toEqual([]);
  });

  it('refuses a merge that keeps a slug already in both listings (#61)', () => {
    const branding = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg')] })],
    }).manifests.branding;
    const trabalhos = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg')] })],
      defaultCategory: 'trabalhos',
    }).manifests.trabalhos;
    expect(() =>
      planProjects({ projects: [], previous: { branding, trabalhos }, mode: 'merge' })
    ).toThrow(/duas listagens.*langart/);
  });

  it('allows the same move in replace mode, which drops the old entry', () => {
    const previous = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg')] })],
    });
    const plan = planProjects({
      projects: [
        project({
          dirName: 'Langart',
          relPath: 'trabalhos/Langart',
          category: 'trabalhos',
          files: [file('capa.jpg')],
        }),
      ],
      previous: previous.manifests,
    });
    expect(plan.manifests.trabalhos.order).toEqual(['langart']);
    expect(plan.manifests.branding.order).toEqual([]);
  });

  it('lists the Cases a replace takes off the listings, and none in merge (#46)', () => {
    const previous = planProjects({
      projects: [
        project({ dirName: 'Langart', files: [file('capa.jpg')] }),
        project({ dirName: 'Catarine', files: [file('capa.jpg')] }),
        project({
          dirName: 'A Leste',
          relPath: 'trabalhos/A Leste',
          category: 'trabalhos',
          files: [file('capa.jpg')],
        }),
      ],
    });
    const onlyLangart = [project({ dirName: 'Langart', files: [file('capa.jpg')] })];

    const replace = planProjects({ projects: onlyLangart, previous: previous.manifests });
    expect(replace.removedCases).toEqual(['a-leste', 'catarine']);

    const merge = planProjects({
      projects: onlyLangart,
      previous: previous.manifests,
      mode: 'merge',
    });
    expect(merge.removedCases).toEqual([]);
  });

  it('keeps the title and description edited in the admin for a folder still present (#91)', () => {
    const langart = () =>
      project({ dirName: 'Langart', files: [file('capa.jpg'), file('IMG_0001.jpg')] });
    const before = planProjects({ projects: [langart()] });
    const saved = parseShowcaseCase(before.cases[0]);
    saved.title = { pt: 'Langart Estúdio', en: 'Langart Studio' };
    saved.description = { pt: 'Escrito no admin', en: 'Written in the admin' };
    const previous = before.manifests;
    previous.branding.items.langart.title = 'Langart Estúdio';

    for (const mode of ['replace', 'merge'] as const) {
      const plan = planProjects({
        projects: [langart()],
        previous,
        previousCases: { langart: saved },
        mode,
      });
      expect(plan.cases[0]).toMatchObject({
        title: { pt: 'Langart Estúdio', en: 'Langart Studio' },
        description: { pt: 'Escrito no admin', en: 'Written in the admin' },
      });
      expect(plan.manifests.branding.items.langart.title).toBe('Langart Estúdio');
    }
  });

  it('keeps the text blocks written in the admin after the same media key (#348)', () => {
    const langart = () =>
      project({
        dirName: 'Langart',
        files: [file('capa.jpg'), file('IMG_0001.jpg'), file('IMG_0002.jpg')],
      });
    const before = planProjects({ projects: [langart()] });
    const saved = parseShowcaseCase(before.cases[0]);
    const [first, second] = mediaOf(saved);
    saved.media = [
      first,
      { type: 'text', text: { pt: 'Texto do admin', en: 'Admin text' } },
      second,
    ];

    const plan = planProjects({
      projects: [langart()],
      previous: before.manifests,
      previousCases: { langart: saved },
      mode: 'merge',
    });
    expect(plan.cases[0].media.map((item) => item.type)).toEqual(['image', 'text', 'image']);
    expect(plan.cases[0].media[1]).toEqual({
      type: 'text',
      text: { pt: 'Texto do admin', en: 'Admin text' },
    });
  });

  it('keeps a side-by-side pair from the admin while both media stay neighbours (#725)', () => {
    const files = [
      file('capa.jpg'),
      file('IMG_0001.jpg'),
      file('IMG_0002.jpg'),
      file('IMG_0003.jpg'),
    ];
    const langart = (list = files) => project({ dirName: 'Langart', files: list });
    const before = planProjects({ projects: [langart()] });
    const saved = parseShowcaseCase(before.cases[0]);
    const media = mediaOf(saved);
    const last = media.length - 1;
    saved.media = media.map((item, index) =>
      index === last - 1 ? { ...item, pairWithNext: true } : item
    );

    const kept = planProjects({
      projects: [langart()],
      previous: before.manifests,
      previousCases: { langart: saved },
      mode: 'merge',
    });
    expect(
      kept.cases[0].media.map((item) => item.type !== 'text' && item.pairWithNext === true)
    ).toEqual(media.map((_, index) => index === last - 1));
    expect(kept.warnings.join('\n')).not.toContain('lado a lado');
    expect(() => parseShowcaseCase(kept.cases[0])).not.toThrow();

    // Um arquivo sai da pasta: a última mídia do par some, o par sai com aviso e o case é válido.
    const dropped = planProjects({
      projects: [langart(files.slice(0, -1))],
      previous: before.manifests,
      previousCases: { langart: saved },
      mode: 'merge',
    });
    expect(dropped.cases[0].media.some((item) => item.type !== 'text' && item.pairWithNext)).toBe(
      false
    );
    expect(dropped.warnings.join('\n')).toMatch(/par lado a lado .* desfeito/);
    expect(() => parseShowcaseCase(dropped.cases[0])).not.toThrow();
  });

  it('lets projeto.json and descricao.txt override what the admin saved (#91)', () => {
    const before = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg'), file('IMG_0001.jpg')] })],
    });
    const saved = parseShowcaseCase(before.cases[0]);
    saved.title = { pt: 'Do admin', en: 'From the admin' };
    saved.description = 'Do admin';

    const plan = planProjects({
      projects: [
        project({
          dirName: 'Langart',
          meta: { title: 'Da pasta', media: [{ file: 'IMG_0001.jpg' }] },
          description: 'Do descricao.txt',
          files: [file('capa.jpg'), file('IMG_0001.jpg')],
        }),
      ],
      previous: before.manifests,
      previousCases: { langart: saved },
    });

    // A pasta só declara PT: o EN traduzido no admin fica (ADR 013).
    expect(plan.cases[0]).toMatchObject({
      title: { pt: 'Da pasta', en: 'From the admin' },
      description: 'Do descricao.txt',
    });
    expect(plan.manifests.branding.items.langart.title).toBe('Da pasta');
  });

  it('keeps admin-created Cases (id ≠ slug) in merge (#46)', () => {
    const previous = {
      branding: {
        version: 1 as const,
        catalog: 'directory' as const,
        category: 'branding' as const,
        order: ['projeto-abc'],
        items: {
          'projeto-abc': {
            id: 'projeto-abc',
            slug: 'aurora',
            title: 'Aurora',
            category: 'branding' as const,
            hover: { key: 'hover/aurora.jpg' },
          },
        },
      },
    };
    const previousCases = {
      aurora: {
        title: 'Aurora',
        slug: 'aurora',
        category: 'branding' as const,
        media: [{ type: 'image' as const, src: 'showcase/aurora-01.jpg', alt: 'Aurora' }],
      },
    };
    const plan = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg')] })],
      previous,
      previousCases,
      mode: 'merge',
    });

    expect(plan.manifests.branding.order).toEqual(['projeto-abc', 'langart']);
    expect(plan.cases.map((entry) => entry.slug)).toContain('aurora');
    expect(plan.droppedKeys).not.toContain('showcase/aurora-01.jpg');
    expect(plan.removedCases).toEqual([]);
  });

  it('keeps the R2 item when a folder with the same slug is skipped in merge', () => {
    const previous = planProjects({
      projects: [project({ dirName: 'Aurora', files: [file('capa.jpg')] })],
    }).manifests;
    const adminItem = { ...previous.branding.items.aurora, id: 'projeto-abc' };
    const plan = planProjects({
      // Pasta sem mídia: é pulada e não pode tomar o slug do item do admin.
      projects: [project({ dirName: 'Aurora', files: [] })],
      previous: {
        branding: {
          ...previous.branding,
          order: ['projeto-abc'],
          items: { 'projeto-abc': adminItem },
        },
      },
      mode: 'merge',
    });
    expect(plan.manifests.branding.order).toEqual(['projeto-abc']);
    expect(plan.removedCases).toEqual([]);
  });

  it('lets a folder replace the admin item with the same slug in merge', () => {
    const previous = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg')] })],
    }).manifests;
    const adminItem = { ...previous.branding.items.langart, id: 'projeto-abc' };
    const plan = planProjects({
      projects: [project({ dirName: 'Langart', files: [file('capa.jpg')] })],
      previous: {
        branding: {
          ...previous.branding,
          order: ['projeto-abc'],
          items: { 'projeto-abc': adminItem },
        },
      },
      mode: 'merge',
    });
    expect(plan.manifests.branding.order).toEqual(['langart']);
  });

  it('reports the media of projects the folders no longer describe', () => {
    const first = planProjects({
      projects: [project({ dirName: 'Velho', files: [file('capa.jpg'), file('01.jpg')] })],
    });
    const previousCases = Object.fromEntries(first.cases.map((entry) => [entry.slug, entry]));

    const plan = planProjects({
      projects: [project({ dirName: 'Novo', files: [file('capa.jpg')] })],
      previous: { branding: first.manifests.branding },
      previousCases,
    });

    expect(plan.manifests.branding.order).toEqual(['novo']);
    expect(plan.droppedKeys).toContain('hover/velho.jpg');
    expect(plan.droppedKeys).toContain('showcase/velho-01.jpg');
  });
});

describe('buildDatabaseIndex', () => {
  it('indexes the catalogs and every case', () => {
    const projects = planProjects({
      projects: [
        project({ dirName: 'Langart', files: [file('capa.jpg')] }),
        project({ dirName: 'A Leste', files: [file('capa.jpg')], meta: { category: 'trabalhos' } }),
      ],
    });
    const archive = planArchive({ files: [file('flor.jpg')] });
    const colagens = planColagens({ files: [file('colagem1.png'), file('colagem12.png')] });

    const index = buildDatabaseIndex({
      archive: archive.manifest,
      branding: projects.manifests.branding,
      trabalhos: projects.manifests.trabalhos,
      colagens: colagens.manifest,
      cases: projects.cases,
      generatedAt: '2026-09-04T00:00:00.000Z',
    });

    expect(index.catalogs.archive).toMatchObject({ path: 'archive.manifest.json', count: 1 });
    // colagem12 (céu) conta como peça desde a #34.
    expect(index.catalogs.colagens).toMatchObject({
      path: 'colagens.manifest.json',
      count: 2,
    });
    expect(index.config.path).toBe('site.json');
    expect(index.projects).toEqual([
      expect.objectContaining({
        slug: 'a-leste',
        category: 'trabalhos',
        path: 'showcase/a-leste.json',
      }),
      expect.objectContaining({
        slug: 'langart',
        category: 'branding',
        path: 'showcase/langart.json',
      }),
    ]);
  });
});
