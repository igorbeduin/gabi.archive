import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { growthRatio, LINEAR_RATIO_MAX } from '../../../scripts/test-support/linear-time.ts';
import {
  localizeDocument,
  parseShowcaseCase,
  type ResolvedShowcaseCase,
  SHOWCASE_SEO_DESCRIPTION_MAX_CODE_UNITS,
  SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH,
  showcaseSeoDescription,
} from '../src/index';

/** Descrição de SEO do case gerada do primeiro bloco de texto (#385). */

type SeoInput = Pick<ResolvedShowcaseCase, 'description' | 'media'>;

const image = { type: 'image' as const, src: 'showcase/a-leste-01.jpg' };
const text = (value: string, title?: string) => ({ type: 'text' as const, text: value, title });
const PLACEHOLDER =
  'Case selecionado — conteúdo editorial pendente da Gabi (stub M6-06 / item 7.1).';

describe('showcaseSeoDescription (#385)', () => {
  it('com bloco de texto: a primeira frase do primeiro bloco, mesmo com description real', () => {
    const input: SeoInput = {
      description: 'Descrição antiga do case.',
      media: [
        image,
        text('Uma identidade para o festival. Segunda frase que não entra.\n\nOutro parágrafo.'),
        text('Segundo bloco, ignorado.'),
      ],
    };
    expect(showcaseSeoDescription(input)).toBe('Uma identidade para o festival.');
  });

  it('a frase não passa da primeira linha e não corta em ponto de número', () => {
    expect(
      showcaseSeoDescription({ media: [text('Direção: Gabi\nFotografia: Ana', 'FICHA')] })
    ).toBe('Direção: Gabi');
    expect(showcaseSeoDescription({ media: [text('São 1.200 peças! E mais.')] })).toBe(
      'São 1.200 peças!'
    );
  });

  it('pula o bloco de texto vazio e usa o próximo', () => {
    expect(showcaseSeoDescription({ media: [text('   '), text('Texto real.')] })).toBe(
      'Texto real.'
    );
  });

  it('corta em ~160 caracteres no fim de uma palavra, com "…"', () => {
    const words = Array.from({ length: 60 }, (_, i) => `palavra${i}`).join(' ');
    const result = showcaseSeoDescription({ media: [text(`${words}.`)] }) ?? '';
    expect(result.length).toBeLessThanOrEqual(SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH);
    expect(result.length).toBeGreaterThan(SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH - 15);
    expect(result.endsWith('…')).toBe(true);
    // Termina numa palavra inteira do texto original.
    const lastWord = result.slice(0, -1).split(' ').at(-1);
    expect(words.split(' ')).toContain(lastWord);
  });

  it('não corta (nem põe "…") uma frase de até 160 caracteres', () => {
    const sentence = `${'a'.repeat(SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH - 1)}.`;
    expect(showcaseSeoDescription({ media: [text(sentence)] })).toBe(sentence);
  });

  it('não termina a frase numa abreviação (Sr., Dr., e.g., p. ex.)', () => {
    expect(
      showcaseSeoDescription({
        media: [text('O Sr. Fulano e a Dra. Ana criaram a marca. Depois.')],
      })
    ).toBe('O Sr. Fulano e a Dra. Ana criaram a marca.');
    expect(
      showcaseSeoDescription({
        media: [text('Peças gráficas, p. ex. cartazes (e.g. o do festival). Fim.')],
      })
    ).toBe('Peças gráficas, p. ex. cartazes (e.g. o do festival).');
  });

  it('não termina a frase numa inicial de nome ou sigla com pontos (#479)', () => {
    expect(
      showcaseSeoDescription({ media: [text('J. K. Rowling desenhou a capa. Depois.')] })
    ).toBe('J. K. Rowling desenhou a capa.');
    expect(
      showcaseSeoDescription({ media: [text('Com (J.K. Rowling) e Édipo É. Silva. Fim.')] })
    ).toBe('Com (J.K. Rowling) e Édipo É. Silva.');
    expect(showcaseSeoDescription({ media: [text('Turnê pelos E.U.A. em 2024. Fim.')] })).toBe(
      'Turnê pelos E.U.A. em 2024.'
    );
    // Sigla sem pontos internos e minúscula sozinha seguem terminando a frase.
    expect(showcaseSeoDescription({ media: [text('Turnê pelos EUA. Fim.')] })).toBe(
      'Turnê pelos EUA.'
    );
    expect(showcaseSeoDescription({ media: [text('Item a. Fim.')] })).toBe('Item a.');
  });

  it('lê a linha uma vez só, mesmo com milhares de iniciais seguidas (#479)', () => {
    // Antes, cada inicial pulada partia a linha inteira até ela: 10 mil iniciais levavam segundos
    // (quadrático). A prova compara tamanhos, e não um teto em ms, que reprova com a máquina
    // carregada (#746): dez vezes mais iniciais não custam mais que dez linhas menores.
    const line = (initials: number) => ({ media: [text(`${'A. '.repeat(initials)}Fim. Depois.`)] });
    expect(showcaseSeoDescription(line(10_000))).toBe(`${'A. '.repeat(52)}A…`);
    const ratio = growthRatio((size) => {
      const input = line(size);
      return () => showcaseSeoDescription(input);
    }, 1000);
    expect(ratio).toBeLessThan(LINEAR_RATIO_MAX);
  });

  it('aceita o fim de frase antes de aspas ou parêntese de fechamento', () => {
    expect(showcaseSeoDescription({ media: [text('Ela disse "fim." E seguiu.')] })).toBe(
      'Ela disse "fim."'
    );
    expect(showcaseSeoDescription({ media: [text('Uma marca “viva.” Outra frase.')] })).toBe(
      'Uma marca “viva.”'
    );
    expect(showcaseSeoDescription({ media: [text('(Texto entre parênteses.) Depois.')] })).toBe(
      '(Texto entre parênteses.)'
    );
  });

  it('não parte um emoji ao cortar uma "palavra" maior que o limite', () => {
    const emojis = '😀'.repeat(SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH + 20);
    const result = showcaseSeoDescription({ media: [text(emojis)] }) ?? '';
    expect(result.endsWith('…')).toBe(true);
    // Sem surrogate solto: só emojis inteiros antes do "…".
    expect(result.slice(0, -1)).toMatch(/^(?:😀)+$/u);
    expect(result).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
    );
  });

  describe('não parte um grafema composto numa "palavra" maior que o limite (#479)', () => {
    const max = SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH;
    // Em cada caso, o grafema composto ocupa a última posição antes do "…" (a de número max - 1).
    const family = '\u{1F469}\u200D\u{1F469}\u200D\u{1F467}';
    const flag = '\u{1F1E7}\u{1F1F7}';
    // "q" com acento agudo não tem forma composta: segue com duas unidades mesmo em NFC.
    const combining = 'q\u0301';
    const cases = [
      ['emoji com ZWJ', family],
      ['bandeira', flag],
      ['acento combinante', combining],
    ] as const;

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it.each(cases)('%s', (_name, grapheme) => {
      const head = `${'a'.repeat(max - 2)}${grapheme}`;
      const result = showcaseSeoDescription({ media: [text(`${head}${'b'.repeat(40)}`)] });
      expect(result).toBe(`${head}…`);
    });

    it('texto em NFD sai em NFC, dentro do limite', () => {
      const nfd = 'Coração de ação.'.normalize('NFD');
      expect(showcaseSeoDescription({ media: [text(nfd)] })).toBe('Coração de ação.');
      const long = 'é'.normalize('NFD').repeat(max + 20);
      const result = showcaseSeoDescription({ media: [text(long)] }) ?? '';
      expect(result).toBe(`${'é'.repeat(max - 1)}…`);
      expect(result.length).toBe(max);
    });

    it('inicial acentuada em NFD também é inicial', () => {
      const nfd = 'Com Édipo É. Silva. Fim.'.normalize('NFD');
      expect(showcaseSeoDescription({ media: [text(nfd)] })).toBe('Com Édipo É. Silva.');
    });

    it('acentos empilhados (zalgo) param no teto em unidades UTF-16, sem partir grafema', () => {
      // 100 grafemas de 21 unidades: cabe nos 160 grafemas, mas passa muito do teto.
      // Já em NFC (a normalização reordena acentos de classes diferentes).
      const zalgo = `x${'\u0350\u0351\u0352\u0353\u0354'.repeat(4)}`.normalize('NFC');
      expect(zalgo.length).toBe(21);
      const result = showcaseSeoDescription({ media: [text(zalgo.repeat(100))] }) ?? '';
      expect(result.length).toBeLessThanOrEqual(SHOWCASE_SEO_DESCRIPTION_MAX_CODE_UNITS);
      expect(result).toBe(`${zalgo.repeat(15)}…`);
    });

    it('sem Intl.Segmenter, cai no corte por code point sem partir surrogate', () => {
      vi.stubGlobal('Intl', Object.assign(Object.create(Intl), { Segmenter: undefined }));
      const result = showcaseSeoDescription({ media: [text('😀'.repeat(max + 20))] }) ?? '';
      expect(result).toBe(`${'😀'.repeat(max - 1)}…`);
    });
  });

  it('mantém a última palavra quando o corte cai logo antes de um espaço', () => {
    const max = SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH;
    // `head` tem max - 1 caracteres e termina numa palavra inteira; o caractere seguinte é espaço.
    const head = `${'a'.repeat(max - 7)} final`;
    expect(head.length).toBe(max - 1);
    const result = showcaseSeoDescription({ media: [text(`${head} resto da frase.`)] });
    expect(result).toBe(`${head}…`);
  });

  it('sem bloco de texto: a description real do case', () => {
    expect(
      showcaseSeoDescription({ description: '  Identidade visual completa.  ', media: [image] })
    ).toBe('Identidade visual completa.');
  });

  it('sem bloco de texto: description provisória ou vazia conta como nada', () => {
    expect(showcaseSeoDescription({ description: PLACEHOLDER, media: [image] })).toBeUndefined();
    expect(
      showcaseSeoDescription({
        description: 'Case de branding — Conteúdo Editorial Pendente da Gabi…',
        media: [],
      })
    ).toBeUndefined();
    expect(showcaseSeoDescription({ description: '', media: [image] })).toBeUndefined();
    expect(showcaseSeoDescription({ media: [image] })).toBeUndefined();
  });

  it('usa o texto do idioma da página (localizeDocument)', () => {
    const doc = parseShowcaseCase(
      JSON.parse(readFileSync(new URL('../db/showcase/a-leste.json', import.meta.url), 'utf8'))
    );
    expect(showcaseSeoDescription(localizeDocument(doc, 'pt'))).toBe(
      'Texto de exemplo do case (fixture da #348).'
    );
    expect(showcaseSeoDescription(localizeDocument(doc, 'en'))).toBe(
      'Sample case text (fixture for #348).'
    );
  });
});
