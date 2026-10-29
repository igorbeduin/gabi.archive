import { describe, expect, it } from 'vitest';
import { checkMediaUpload, keyExtension, MEDIA_TYPES } from '../../functions/lib/media-types';
import {
  archiveExtFromFile,
  extFromFile,
  FILE_EXT_ALIASES,
  musicExtFromFile,
} from '../../src/lib/media-keys';

// A tabela da rota de upload (#207) aceita todo par (extensão, tipo) que o admin manda, e o
// cliente recusa antes o que o servidor recusaria.

/** O tipo que o navegador manda para cada extensão de arquivo que o admin conhece. */
const BROWSER_TYPE: Record<string, string> = {
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
};

describe('MEDIA_TYPES', () => {
  it('aceita o par que o admin manda para cada extensão que ele conhece', () => {
    for (const name of Object.keys(FILE_EXT_ALIASES)) {
      const type = BROWSER_TYPE[name];
      expect(type, `${name}: falta o tipo do navegador neste teste`).toBeDefined();
      const file = new File(['x'], `arquivo.${name}`, { type });
      const ext = extFromFile(file);
      expect(checkMediaUpload(`showcase/x-abc.${ext}`, file), name).toEqual({
        contentType: MEDIA_TYPES.get(ext)?.contentType,
      });
    }
    for (const [name, type] of [
      ['faixa.mp3', 'audio/mpeg'],
      ['faixa.ogg', 'audio/ogg'],
      ['faixa.mp3', ''],
      // O Firefox manda `video/ogg` para `.ogg`.
      ['faixa.ogg', 'video/ogg'],
    ] as const) {
      const file = new File(['x'], name, { type });
      const ext = musicExtFromFile(file);
      expect('error' in checkMediaUpload(`music/x-abc.${ext}`, file), name).toBe(false);
    }
    // O WebP do `uploadStill` (#196).
    expect(checkMediaUpload('colagens/x-abc.webp', { type: 'image/webp', size: 1 })).toEqual({
      contentType: 'image/webp',
    });
  });

  it('o Acervo e as Colagens recusam antes o que não é JPG, PNG, WebP ou AVIF', () => {
    for (const [name, type] of [
      ['x.gif', 'image/gif'],
      ['x.heic', 'image/heic'],
      ['x.svg', 'image/svg+xml'],
      ['x.png', 'image/gif'],
    ] as const) {
      const file = new File(['x'], name, { type });
      let ext: string;
      try {
        ext = archiveExtFromFile(file);
      } catch (err) {
        expect((err as Error).message, name).toMatch(/use JPG, PNG, WebP ou AVIF/);
        continue;
      }
      // Passou pela extensão do nome: o par vai para a tabela (no `uploadMedia`), que recusa.
      expect(checkMediaUpload(`archive/x-abc.${ext}`, file), name).toHaveProperty('error');
    }
  });

  it('tipo desconhecido passa e grava o da tabela; tipo errado é recusado', () => {
    for (const type of ['', 'application/octet-stream']) {
      expect(checkMediaUpload('music/x-abc.mp3', { type, size: 1 }), type).toEqual({
        contentType: 'audio/mpeg',
      });
    }
    expect(checkMediaUpload('music/x-abc.mp3', { type: 'audio/x-mpeg', size: 1 })).toEqual({
      contentType: 'audio/mpeg',
    });
    expect(checkMediaUpload('colagens/x-abc.png', { type: 'text/html', size: 1 })).toEqual({
      error: 'Arquivo text/html não pode ser enviado como .png.',
    });
  });

  it('uma propriedade herdada não vale como extensão', () => {
    for (const ext of ['constructor', '__proto__', 'tostring', 'hasownproperty']) {
      expect(checkMediaUpload(`colagens/x.${ext}`, { type: '', size: 1 }), ext).toEqual({
        error: `Extensão .${ext} não aceita.`,
      });
    }
  });

  it('keyExtension lê só a extensão do nome', () => {
    expect(keyExtension('colagens/x-abc.PNG')).toBe('png');
    expect(keyExtension('colagens/x-abc')).toBeNull();
    expect(keyExtension('colagens/.png')).toBeNull();
    expect(keyExtension('colagens/x.')).toBeNull();
  });
});
