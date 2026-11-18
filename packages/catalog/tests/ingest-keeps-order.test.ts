import { describe, expect, it } from 'vitest';
import { planArchive } from '../src/ingest/plan-archive.ts';
import { planColagens } from '../src/ingest/plan-colagens.ts';
import { type ProjectSource, planProjects } from '../src/ingest/plan-projects.ts';
import type { SourceFile } from '../src/ingest/types.ts';

// #408: a ordem que o admin arrumou no R2 sobrevive ao `db:ingest`.

function file(relPath: string): SourceFile {
  return { relPath, fileName: relPath, width: 1600, height: 1200 };
}

function project(dirName: string): ProjectSource {
  return { dirName, relPath: dirName, files: [file('capa.jpg')] };
}

/** O estado do R2 depois de o admin reordenar (↑ ↓): só a `order` muda. */
function reordered<T extends { order: string[] }>(manifest: T, order: string[]): T {
  return { ...manifest, order };
}

const folder = [file('cartaz.jpg'), file('cartaz2.jpg'), file('cartaz3.jpg')];

describe('planArchive mantém a ordem do R2 (#408)', () => {
  const previous = reordered(planArchive({ files: folder }).manifest, [
    'cartaz3',
    'cartaz',
    'cartaz2',
  ]);

  for (const mode of ['replace', 'merge'] as const) {
    it(`mantém a ordem anterior e põe o novo no fim (${mode})`, () => {
      const plan = planArchive({ files: [file('cartaz4.jpg'), ...folder], previous, mode });

      expect(plan.manifest.order).toEqual(['cartaz3', 'cartaz', 'cartaz2', 'cartaz4']);
    });
  }

  it('no merge, o item que só o R2 tem fica na posição dele', () => {
    const plan = planArchive({
      files: [file('cartaz.jpg'), file('cartaz3.jpg'), file('novo.jpg')],
      previous,
      mode: 'merge',
    });

    expect(plan.manifest.order).toEqual(['cartaz3', 'cartaz', 'cartaz2', 'novo']);
  });

  it('no replace, o removido sai e o resto mantém a ordem anterior', () => {
    const plan = planArchive({ files: [file('cartaz.jpg'), file('cartaz3.jpg')], previous });

    expect(plan.manifest.order).toEqual(['cartaz3', 'cartaz']);
    expect(plan.removedItems).toEqual(['cartaz2']);
  });

  it('itens novos entram no fim na ordem natural da pasta', () => {
    const plan = planArchive({
      files: [file('z-10.jpg'), file('z-2.jpg'), ...folder],
      previous,
    });

    expect(plan.manifest.order).toEqual(['cartaz3', 'cartaz', 'cartaz2', 'z-2', 'z-10']);
  });

  it('o order explícito do archive.json vence a ordem anterior', () => {
    const plan = planArchive({
      files: folder,
      previous,
      sidecar: { order: ['cartaz2.jpg', 'cartaz.jpg', 'cartaz3.jpg'] },
    });

    expect(plan.manifest.order).toEqual(['cartaz2', 'cartaz', 'cartaz3']);
  });

  it('o que o archive.json não lista segue a ordem anterior, depois dos listados', () => {
    const plan = planArchive({
      files: folder,
      previous,
      sidecar: { order: ['cartaz2.jpg'] },
    });

    expect(plan.manifest.order).toEqual(['cartaz2', 'cartaz3', 'cartaz']);
  });
});

describe('planProjects mantém a ordem do R2 (#408)', () => {
  const folders = [project('Aurora'), project('Brisa'), project('Coral')];
  const previous = planProjects({ projects: folders }).manifests;
  const branding = reordered(previous.branding, ['coral', 'aurora', 'brisa']);

  for (const mode of ['replace', 'merge'] as const) {
    it(`mantém a ordem anterior e põe a pasta nova no fim (${mode})`, () => {
      const plan = planProjects({
        projects: [project('Abacaxi'), ...folders],
        previous: { branding },
        mode,
      });

      expect(plan.manifests.branding.order).toEqual(['coral', 'aurora', 'brisa', 'abacaxi']);
    });
  }

  it('o prefixo numérico da pasta vence a ordem anterior', () => {
    const plan = planProjects({
      projects: [project('01-Brisa'), project('Aurora'), project('Coral')],
      previous: { branding },
    });

    expect(plan.manifests.branding.order).toEqual(['brisa', 'coral', 'aurora']);
  });

  it('no merge, o item só do admin fica na posição dele', () => {
    const adminItem = { ...branding.items.coral, id: 'projeto-x', slug: 'xis' };
    const plan = planProjects({
      projects: [project('Aurora'), project('Brisa')],
      previous: {
        branding: {
          ...branding,
          order: ['aurora', 'projeto-x', 'brisa'],
          items: {
            aurora: branding.items.aurora,
            'projeto-x': adminItem,
            brisa: branding.items.brisa,
          },
        },
      },
      mode: 'merge',
    });

    expect(plan.manifests.branding.order).toEqual(['aurora', 'projeto-x', 'brisa']);
  });

  it('a pasta herda a posição do item do admin com o mesmo slug', () => {
    const adminItem = { ...branding.items.coral, id: 'projeto-abc' };
    const plan = planProjects({
      projects: folders,
      previous: {
        branding: {
          ...branding,
          order: ['projeto-abc', 'aurora', 'brisa'],
          items: {
            'projeto-abc': adminItem,
            aurora: branding.items.aurora,
            brisa: branding.items.brisa,
          },
        },
      },
      mode: 'merge',
    });

    expect(plan.manifests.branding.order).toEqual(['coral', 'aurora', 'brisa']);
  });
});

describe('planColagens mantém a ordem do R2 (#496)', () => {
  const pieces = [file('flor.png'), file('flor2.png'), file('flor3.png')];
  const previous = reordered(planColagens({ files: pieces }).manifest, ['flor3', 'flor', 'flor2']);

  for (const mode of ['replace', 'merge'] as const) {
    it(`mantém a ordem anterior e põe a peça nova no fim (${mode})`, () => {
      const plan = planColagens({ files: [file('flor4.png'), ...pieces], previous, mode });

      expect(plan.manifest.order).toEqual(['flor3', 'flor', 'flor2', 'flor4']);
    });
  }

  it('no merge, a peça que só o R2 tem fica na posição dela', () => {
    const plan = planColagens({
      files: [file('flor.png'), file('flor3.png'), file('nova.png')],
      previous,
      mode: 'merge',
    });

    expect(plan.manifest.order).toEqual(['flor3', 'flor', 'flor2', 'nova']);
  });

  it('no replace, a removida sai e o resto mantém a ordem anterior', () => {
    const plan = planColagens({ files: [file('flor.png'), file('flor3.png')], previous });

    expect(plan.manifest.order).toEqual(['flor3', 'flor']);
    expect(plan.removedItems).toEqual(['flor2']);
  });

  it('manifesto antigo com `background`: o céu migrado fica depois das peças, antes das novas (#34)', () => {
    const legacy = {
      ...reordered(planColagens({ files: [file('colagem1.png'), file('colagem2.png')] }).manifest, [
        'colagem2',
        'colagem1',
      ]),
      background: { key: 'colagens/colagem12', width: 1600, height: 900 },
    };
    const plan = planColagens({
      files: [
        file('colagem1.png'),
        file('colagem2.png'),
        file('colagem12.png'),
        file('colagem3.png'),
      ],
      previous: legacy as never,
    });

    expect(plan.manifest.order).toEqual(['colagem2', 'colagem1', 'colagem12', 'colagem3']);
    expect(plan.manifest).not.toHaveProperty('background');
  });

  it('peças novas entram no fim na ordem natural da pasta', () => {
    const plan = planColagens({
      files: [file('z-10.png'), file('z-2.png'), ...pieces],
      previous,
    });

    expect(plan.manifest.order).toEqual(['flor3', 'flor', 'flor2', 'z-2', 'z-10']);
  });
});
