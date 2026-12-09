#!/usr/bin/env node
import { R2_PUBLIC_ORIGIN } from '../src/cloudflare-account.ts';
/**
 * Cópia única das mídias que já estão no bucket (#698): as peças do Acervo (a principal) e das
 * colagens (inclusive o fundo) sem `copies` ganham cópias menores em WebP, geradas do original, em
 * chaves novas, e o documento do catálogo ganha o campo `copies` (#696). Detalhes e larguras em
 * `scripts/lib/copies.ts`; quando rodar, em `docs/deploy/media-database.md`.
 *
 * Lê o banco e os originais do R2 (a URL pública), nunca do fixture. Simulação por padrão: só grava
 * com `--push` (invariante 3), e o `--push` só vale com `--696-em-producao`, a confirmação de que o
 * site **e** o admin de produção já leem `copies` (ADR 010, ADR 018): um admin antigo descartaria
 * as cópias ao salvar e as apagaria como órfãs.
 *
 * Usage: npm run db:copies -- [--only=archive|colagens] [--push --696-em-producao] [--bucket=NAME]
 */
import { mimeOf } from '../src/ingest/media-kind.ts';
import { getManifestBaseUrl, getMediaBaseUrl, resolveMediaUrl } from '../src/resolve-url.ts';
import {
  type CopyBucket,
  type CopyCatalog,
  copyExistingMedia,
  formatReport,
} from './lib/copies.ts';
import {
  DEFAULT_BUCKET,
  DOCUMENT_CACHE_CONTROL,
  describeTransport,
  MEDIA_CACHE_CONTROL,
  putObject,
  type R2Target,
  resolveTarget,
} from './lib/r2.ts';

/** A confirmação de que a #696 está em produção no site e no admin. */
const PRODUCTION_FLAG = '--696-em-producao';

const READ_TIMEOUT_MS = 30_000;

function flag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

/** O bucket de verdade: leitura pela URL pública (sem credencial), escrita por `lib/r2.ts`. */
function r2Bucket(target: R2Target): CopyBucket {
  const manifestBase = getManifestBaseUrl();
  const read = async (url: string, method: 'GET' | 'HEAD'): Promise<Response | null> => {
    const res = await fetch(url, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`${method} ${url}: HTTP ${res.status}`);
    }
    return res;
  };
  return {
    async readDocument(documentPath) {
      // O documento é relido logo antes do `put`: nenhum cache no caminho pode responder por ele.
      const res = await read(`${manifestBase}/${documentPath}?t=${Date.now()}`, 'GET');
      return res === null ? null : res.text();
    },
    async writeDocument(documentPath, text) {
      const body = new TextEncoder().encode(text);
      await putObject(
        target,
        `catalogs/${documentPath}`,
        body,
        mimeOf('json'),
        DOCUMENT_CACHE_CONTROL
      );
    },
    async readObject(key) {
      const res = await read(resolveMediaUrl(key), 'GET');
      return res === null ? null : new Uint8Array(await res.arrayBuffer());
    },
    async hasObject(key) {
      return (await read(resolveMediaUrl(key), 'HEAD')) !== null;
    },
    async putObject(key, body, contentType) {
      await putObject(target, key, body, contentType, MEDIA_CACHE_CONTROL);
    },
  };
}

/**
 * Com `--push`, o bucket que recebe as cópias tem de ser o mesmo de onde o banco e os originais
 * foram lidos. O de produção (`gabi-archive-media`) só com as URLs públicas dele: uma
 * `PUBLIC_MEDIA_MANIFEST_BASE` ou `PUBLIC_MEDIA_BASE_URL` exportada (o mirror do git em
 * `localhost:4399`, por exemplo) gravaria no R2 cópias e documentos montados a partir de outro
 * banco. Outro bucket (o `--bucket` ou o `R2_BUCKET_NAME`) só com as duas URLs dele, explícitas e
 * diferentes das de produção.
 */
function assertSameBucket(bucket: string): void {
  const productionManifest = `${R2_PUBLIC_ORIGIN}/catalogs`;
  const manifest = getManifestBaseUrl();
  const media = getMediaBaseUrl();
  if (bucket === DEFAULT_BUCKET) {
    if (manifest !== productionManifest || media !== R2_PUBLIC_ORIGIN) {
      throw new Error(
        `--push no bucket de produção (${bucket}) só lendo dele: o banco veio de ${manifest} e a mídia de ${media}. Tire PUBLIC_MEDIA_MANIFEST_BASE e PUBLIC_MEDIA_BASE_URL do ambiente. Nada foi gravado.`
      );
    }
    return;
  }
  const own =
    process.env.PUBLIC_MEDIA_MANIFEST_BASE?.trim() &&
    process.env.PUBLIC_MEDIA_BASE_URL?.trim() &&
    manifest !== productionManifest &&
    media !== R2_PUBLIC_ORIGIN;
  if (!own) {
    throw new Error(
      `--push no bucket ${bucket} exige PUBLIC_MEDIA_MANIFEST_BASE e PUBLIC_MEDIA_BASE_URL apontando para esse bucket, não para o de produção. Nada foi gravado.`
    );
  }
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const push = argv.includes('--push');
  const only = flag(argv, 'only');
  if (only !== undefined && only !== 'archive' && only !== 'colagens') {
    throw new Error(`--only=${only}: use --only=archive ou --only=colagens.`);
  }
  if (push && !argv.includes(PRODUCTION_FLAG)) {
    throw new Error(
      `--push só com ${PRODUCTION_FLAG}: confirme antes que a #696 está em produção no site **e** no admin (comentário do /promover), senão o admin antigo descarta e apaga as cópias (ADR 010, ADR 018). Nada foi gravado.`
    );
  }
  const target = resolveTarget(flag(argv, 'bucket'));
  if (push) {
    assertSameBucket(target.bucket);
  }

  console.log('Cópia única das mídias (#698)');
  console.log(`  banco: R2 (${getManifestBaseUrl()})`);
  console.log(
    push
      ? `  gravando em ${target.bucket} via ${describeTransport(target)}`
      : '  simulação: nada é gravado (use --push --696-em-producao para gravar)'
  );

  const report = await copyExistingMedia(r2Bucket(target), {
    push,
    only: only as CopyCatalog | undefined,
    log: (line) => console.log(line),
  });
  console.log(`\n${formatReport(report)}`);
  if (report.failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error(`\nFalha na cópia: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
