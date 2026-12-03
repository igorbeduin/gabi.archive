import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #712 — o fim dos rótulos da `/contato` aparecia cortado ("Instagram do estúdio", o site, o
 * e-mail). O rótulo tem `overflow: hidden` (para as reticências de um rótulo longo demais) e o
 * −7,5 % de espaçamento do PDF: o navegador soma o espaçamento negativo também depois da última
 * letra, a caixa termina antes da tinta dela, e o `overflow` corta a ponta da letra. O
 * `scrollWidth` não vê isso (só conta a caixa das letras, não a tinta); por isso esta guarda mede a
 * tinta de cada letra das pontas (`measureText` no canvas, com a fonte já carregada) contra a caixa
 * que corta (a caixa de preenchimento do rótulo), sem o giro, nas telas do aceite.
 */

const VIEWPORTS = [
  { name: 'quadro 1280×720', width: 1280, height: 720 },
  { name: 'MacBook 14" 1512×982', width: 1512, height: 982 },
  { name: 'celular 390×844', width: 390, height: 844 },
  { name: 'celular deitado 844×390', width: 844, height: 390 },
] as const;

type LabelClip = {
  label: string;
  /** O texto passa da caixa (sairia com reticências). */
  overflow: number;
  /** Quanto a tinta passa da caixa que corta, em px, de cada lado. */
  left: number;
  right: number;
  top: number;
  bottom: number;
};

for (const viewport of VIEWPORTS) {
  for (const path of ['/contato', '/en/contato']) {
    test(`${path} em ${viewport.name}: nenhum rótulo cortado (#712)`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(path);
      await settlePage(page);
      await expect(page.locator('.contato-card__label').first()).toBeVisible();

      const clips = await page.evaluate((): LabelClip[] => {
        const context = document.createElement('canvas').getContext('2d');
        if (!context) {
          throw new Error('sem canvas 2d');
        }
        const labels = [...document.querySelectorAll<HTMLElement>('.contato-card__label')];
        // Mede sem o giro do link e sem o `translateY` do rótulo (a estrela fica como está): as
        // contas ficam na horizontal.
        const unrotated = [
          ...document.querySelectorAll<HTMLElement>('.contato-card__link, .contato-card__label'),
        ];
        const saved = unrotated.map((el) => el.style.transform);
        for (const el of unrotated) {
          el.style.transform = 'none';
        }
        try {
          return labels.map((label) => {
            const text = label.firstChild;
            if (!(text instanceof Text) || !text.data) {
              throw new Error('rótulo sem texto');
            }
            const style = getComputedStyle(label);
            context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            const charBox = (index: number) => {
              const range = document.createRange();
              range.setStart(text, index);
              range.setEnd(text, index + 1);
              return range.getBoundingClientRect();
            };
            const data = text.data;
            const first = context.measureText(data[0]);
            const last = context.measureText(data[data.length - 1]);
            const whole = context.measureText(data);
            // Linha de base: uma caixa vazia alinhada a ela no fim do texto, só para medir.
            const probe = document.createElement('span');
            probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
            label.append(probe);
            const baseline = probe.getBoundingClientRect().top;
            probe.remove();

            const box = label.getBoundingClientRect();
            const clipLeft = box.left + label.clientLeft;
            const clipTop = box.top + label.clientTop;
            const clipRight = clipLeft + label.clientWidth;
            const clipBottom = clipTop + label.clientHeight;
            const inkLeft = charBox(0).left - first.actualBoundingBoxLeft;
            const inkRight = charBox(data.length - 1).left + last.actualBoundingBoxRight;
            const round = (value: number) => Math.round(value * 100) / 100;
            return {
              label: data,
              overflow: label.scrollWidth - label.clientWidth,
              left: round(clipLeft - inkLeft),
              right: round(inkRight - clipRight),
              top: round(clipTop - (baseline - whole.actualBoundingBoxAscent)),
              bottom: round(baseline + whole.actualBoundingBoxDescent - clipBottom),
            };
          });
        } finally {
          unrotated.forEach((el, i) => {
            el.style.transform = saved[i];
          });
        }
      });

      expect(clips.length).toBeGreaterThan(0);
      // Meio pixel de tolerância: o arredondamento do antisserrilhado não é corte que se veja.
      const cut = clips.filter(
        (clip) =>
          clip.overflow > 1 ||
          clip.left > 0.5 ||
          clip.right > 0.5 ||
          clip.top > 0.5 ||
          clip.bottom > 0.5
      );
      expect(cut, JSON.stringify(clips)).toEqual([]);
    });
  }
}
