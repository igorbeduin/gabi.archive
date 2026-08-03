/**
 * Baixa placeholders de domínio público da API do Art Institute of Chicago para
 * as rotas que ainda não têm arte definitiva (Acervo, Branding e Trabalhos).
 *
 * Os temas de busca foram escolhidos para se aproximar do mockup do Illustrator
 * (cavalos, flores, botânica, cianotipia, gravura), e não como imagem genérica.
 *
 * Uso: npm run assets:placeholders
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

const API = 'https://api.artic.edu/api/v1/artworks/search';
const IIIF = 'https://www.artic.edu/iiif/2';

// Sem este header o IIIF responde 403. Está documentado na API do museu e é o
// canal pelo qual eles pedem identificação de quem consome o acervo.
const HEADERS = {
  'AIC-User-Agent': 'gabi.archive portfolio (placeholder assets)',
  'User-Agent': 'gabi.archive/0.0.1',
};

/**
 * O acervo da Gabi é feito de zines, pôsteres e impressos. Objeto tridimensional
 * (vaso, escultura, mobiliário) destoa e é o que a busca textual mais devolve,
 * então o tipo da obra é filtrado no cliente.
 */
const ALLOWED_TYPES = new Set([
  'Print',
  'Drawing and Watercolor',
  'Photograph',
  'Painting',
  'Textile',
  'Book',
]);

/**
 * `dir` é relativo a `public/`; `name` vira o nome-base dos arquivos.
 * A ordem do array é a ordem em que os itens entram na página.
 */
const WANTED = [
  // --- Acervo: duas fileiras, dez peças ---
  { name: 'ph-cavalo-01', dir: 'images/archive', query: 'Muybridge animal locomotion horse' },
  { name: 'ph-cavalo-02', dir: 'images/archive', query: 'horse racing print' },
  { name: 'ph-flor-01', dir: 'images/archive', query: 'flowers still life painting' },
  { name: 'ph-flor-02', dir: 'images/archive', query: 'botanical plant study drawing' },
  { name: 'ph-cianotipia-01', dir: 'images/archive', query: 'blue print pattern indigo' },
  { name: 'ph-serpente-01', dir: 'images/archive', query: 'serpent snake engraving' },
  { name: 'ph-gravura-01', dir: 'images/archive', query: 'japanese woodblock flowers' },
  { name: 'ph-gravura-02', dir: 'images/archive', query: 'etching landscape trees' },
  { name: 'ph-textura-01', dir: 'images/archive', query: 'floral wallpaper pattern' },
  { name: 'ph-livro-01', dir: 'images/archive', query: 'photograph portrait study' },

  // --- Branding: mídia de fundo do hover ---
  { name: 'langart', dir: 'images/hover', query: 'abstract watercolor composition' },
  { name: 'leticia-piercer', dir: 'images/hover', query: 'red rose flower print' },
  { name: 'catarine-camargo', dir: 'images/hover', query: 'geometric abstraction painting' },

  // --- Trabalhos Selecionados: mídia de fundo do hover ---
  { name: 'fylhas-do-dragao', dir: 'images/hover', query: 'dragon japanese woodblock' },
  { name: 'a-leste', dir: 'images/hover', query: 'japanese landscape woodblock mountain' },
  { name: 'djs-gostosas', dir: 'images/hover', query: 'dancers ballet painting' },
];

async function search(query, used) {
  const url = new URL(API);
  url.searchParams.set('q', query);
  url.searchParams.set('query[term][is_public_domain]', 'true');
  url.searchParams.set(
    'fields',
    'id,title,date_display,artist_title,image_id,is_public_domain,artwork_type_title'
  );
  url.searchParams.set('limit', '40');

  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) {
    throw new Error(`Busca falhou para "${query}": HTTP ${res.status}`);
  }

  const { data } = await res.json();
  const usable = data.filter((a) => a.image_id && a.is_public_domain && !used.has(a.image_id));

  // Candidatos em ordem de preferência: o tipo certo primeiro, o resto como
  // reserva para quando o IIIF recusa a imagem escolhida.
  return [
    ...usable.filter((a) => ALLOWED_TYPES.has(a.artwork_type_title)),
    ...usable.filter((a) => !ALLOWED_TYPES.has(a.artwork_type_title)),
  ];
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * O IIIF do museu limita a taxa de requisições e devolve 403 quando incomodado.
 * Espaçar as tentativas resolve; insistir sem pausa, não.
 */
async function download(imageId, attempts = 3) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const res = await fetch(`${IIIF}/${imageId}/full/843,/0/default.jpg`, {
      headers: HEADERS,
    });

    if (res.ok) {
      return Buffer.from(await res.arrayBuffer());
    }

    if (attempt === attempts) {
      throw new Error(`HTTP ${res.status}`);
    }

    await sleep(attempt * 2000);
  }
}

async function run() {
  const used = new Set();
  const credits = [];

  for (const item of WANTED) {
    const candidates = await search(item.query, used);

    if (candidates.length === 0) {
      console.warn(`Nenhum resultado em domínio público para "${item.query}" (${item.name})`);
      continue;
    }

    const destDir = path.join(PUBLIC_DIR, item.dir);
    await fs.mkdir(destDir, { recursive: true });

    let saved = false;

    for (const artwork of candidates.slice(0, 5)) {
      let buffer;

      try {
        buffer = await download(artwork.image_id);
      } catch (err) {
        console.warn(`  ${artwork.title}: ${err.message} — tentando o próximo`);
        continue;
      }

      used.add(artwork.image_id);

      await fs.writeFile(path.join(destDir, `${item.name}.jpg`), buffer);
      await sharp(buffer)
        .webp({ quality: 80 })
        .toFile(path.join(destDir, `${item.name}.webp`));
      // ResponsiveImage.astro tenta AVIF antes do WebP (item 7.20/M6-03); sem
      // o arquivo, <picture> não recua para a próxima fonte sozinho.
      await sharp(buffer)
        .avif({ quality: 60 })
        .toFile(path.join(destDir, `${item.name}.avif`));

      const { width, height } = await sharp(buffer).metadata();

      credits.push({
        name: item.name,
        dir: item.dir,
        width,
        height,
        title: artwork.title,
        artist: artwork.artist_title ?? 'Autoria não identificada',
        date: artwork.date_display ?? 's.d.',
        sourceUrl: `https://www.artic.edu/artworks/${artwork.id}`,
      });

      console.log(`${item.name}: ${artwork.title} — ${artwork.artist_title ?? 'anônimo'}`);
      saved = true;
      break;
    }

    if (!saved) {
      console.warn(`Nenhum candidato de "${item.query}" pôde ser baixado (${item.name})`);
    }

    await sleep(500);
  }

  await writeManifest(credits);
  await writeCredits(credits);

  console.log(`\n${credits.length} placeholders baixados.`);
}

async function writeManifest(credits) {
  const manifest = credits.map((c) => ({
    src: `/${c.dir}/${c.name}`,
    name: c.name,
    title: c.title,
    artist: c.artist,
    date: c.date,
    width: c.width,
    height: c.height,
  }));

  const dest = path.join(ROOT, 'src/data/placeholders.json');
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, `${JSON.stringify(manifest, null, 2)}\n`);
}

async function writeCredits(credits) {
  const rows = credits
    .map((c) => `| \`${c.name}\` | [${c.title}](${c.sourceUrl}) | ${c.artist} | ${c.date} |`)
    .join('\n');

  const body = `# Créditos dos placeholders

> Gerado por \`npm run assets:placeholders\`. **Não editar à mão.**

As imagens de \`public/images/archive/ph-*\` e \`public/images/hover/\` são
**placeholders temporários**, não são trabalho da Gabi e devem sair do projeto
assim que a arte real for entregue.

Todas vêm da coleção do [Art Institute of Chicago](https://www.artic.edu/),
filtradas por \`is_public_domain: true\`. Os metadados da API são CC0; as
imagens estão em domínio público.

| Arquivo | Obra | Autoria | Data |
| :--- | :--- | :--- | :--- |
${rows}
`;

  await fs.writeFile(path.join(ROOT, 'doc/placeholders-credits.md'), body);
}

run().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
