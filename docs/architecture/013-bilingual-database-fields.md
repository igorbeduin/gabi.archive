# ADR 013: campos bilíngues no banco de mídia

**Status:** aceita (21/10/2026) · Issues: #71 (este formato), #33 (épico PT/EN), #70 (rotas `/en`), #72 (admin), #73 (textos em inglês) · Relacionadas: ADR 010 (banco), ADR 011 (SSR)

## Contexto

O site passa a ser PT/EN (#33). Parte do texto vem do banco no R2 (ADR 010), não do código:

- `site.json`: SEO padrão (`titleTemplate`, `description`, `author.jobTitle`) e o conteúdo de `/about` e `/contato` (manifesto, listas, trajetória, rodapé);
- `archive.manifest.json`: tooltip (`title`) e `alt` de cada peça do Acervo;
- `showcase/<slug>.json`: `title`, `description` e o `alt` de cada mídia.

Restrições:

1. **Nada no R2 pode quebrar.** O site lê o banco a cada requisição (ADR 011): o schema novo precisa aceitar os documentos atuais, que são só PT.
2. **O inglês chega aos poucos** (#73, revisado pela Gabi). Um campo sem tradução precisa mostrar o português.
3. **O admin edita esses documentos** e grava o documento inteiro. Ele só ganha os campos EN na #72; até lá não pode apagar um EN que já esteja no banco.

## Opções consideradas

- **Campo irmão por idioma** (`title` + `titleEn`): não muda o tipo de nenhum campo, mas dobra os nomes, e as listas (`lines`, `media`) precisariam de um paralelo por índice, que quebra ao reordenar.
- **Bloco `en` por documento** (`{ ...pt, en: { title, media: [...] } }`): o PT fica intocado, mas o EN de uma mídia ou de uma peça vive longe dela e depende de posição.
- **Valor local `{ pt, en? }` no próprio campo, aceitando também o valor antigo** (escolhida): o idioma fica junto do campo; uma string sozinha continua válida e significa "só português".

## Decisão

Todo campo traduzível é `Localized<T> = T | { pt: T; en?: T }`, com `T` = `string` ou `string[]`. Fica em `packages/catalog/src/locale.ts`.

```json
{ "title": "Langart" }                                   // antigo: só PT
{ "title": { "pt": "Langart" } }                         // migrado
{ "title": { "pt": "Cartaz da exposição", "en": "Exhibition poster" } }
```

- **Leitura:** `en` ausente ou vazio (`""`, `[]`) cai no `pt`. `localize(value, locale)` lê um campo; `localizeDocument(doc, locale)` devolve o documento inteiro com strings simples (tipo `Resolved<T>`), e é por ele que as páginas e o `SeoHead` leem.
- **Idioma da requisição:** `Astro.locals.locale`, definido no middleware a partir de `Astro.currentLocale` (`toLocale`: o que não for `en` vira `pt`). Hoje é sempre `pt`; a #70 liga o i18n do Astro e `/en/*` passa a ler inglês sem mudar as páginas.
- **Linhas do manifesto** (`about.manifesto[].lines`) são traduzidas **em bloco** (`{ pt: string[], en: string[] }`), não linha a linha: a tradução quase nunca quebra nas mesmas linhas.
- **O que não traduz:** nomes próprios e chaves (`slug`, `key`, `site.name`, título da listagem de Directory, `date`, `client`), e `site.locale`, que a #70 deriva do idioma da página.
- **Mapa dos campos:** `SITE_LOCALIZED_PATHS`, `ARCHIVE_LOCALIZED_PATHS`, `SHOWCASE_LOCALIZED_PATHS` (caminhos com `*` para listas e registros). A leitura não precisa deles (o formato `{ pt, en? }` se reconhece sozinho); a migração precisa, porque uma string não diz se é traduzível.
- **Escrita no admin:** `setLocalized(value, locale, texto)` troca um idioma e mantém o outro; um valor antigo continua string enquanto ninguém traduzir, e apagar o EN volta o campo a `{ pt }`. Desde a #72 o inspector mostra PT e EN lado a lado (`localizedInputs` em `apps/admin/src/lib/board-ui.ts`), com o EN vazio como "usa o PT". O `title` do índice (`db.json`) e o da listagem de Directory são sempre o PT.
- **Migração:** `npm run db:migrate-locales` lê os documentos **do R2** (nunca do mirror), converte cada valor antigo em `{ pt }`, valida antes e depois e mostra quantos campos mudam por documento. Só grava com `--push`. Rodar de novo não muda nada.

## Consequências

- Os documentos atuais seguem válidos sem migração; a migração só uniformiza o formato para o admin da #72, que pode então sempre editar `{ pt, en? }`. Rodar o `--push` é uma ação no R2 e precisa de confirmação humana, de preferência com o admin fechado (o script lê e grava em sequência, sem trava contra um save concorrente).
- Todo código que lê esses campos do banco cru precisa de `localize` / `localizeDocument`: o tipo (`string | { pt, en? }`) obriga, então o `typecheck` aponta quem esqueceu.
- `localizeDocument` reconhece um valor bilíngue pelo formato (objeto só com `pt`/`en` e `pt` texto ou lista). Um campo novo que seja objeto com essas chaves seria confundido; por isso `localized()` só aceita texto e listas de texto.
- O `db:ingest` regrava a partir das pastas de origem os cases que estão nelas (comportamento atual, ver #91): um EN de case escrito no admin se perde se aquele projeto for reingerido. No Acervo, o `title` também sai do nome do arquivo a cada ingest (o alt deixou de existir no banco em #384), então o EN do tooltip de uma peça que ainda está em `archive/` se perde do mesmo jeito. Reingerir depois de traduzir exige cuidado até o ingest herdar esses campos.
- Campos novos que precisem de tradução: usar `LocalizedTextSchema` / `LocalizedLinesSchema` (ou `localized(schema)`), acrescentar o caminho ao `*_LOCALIZED_PATHS` do documento e ler pela página via `localizeDocument`.

## Atualização 12/11/2026 — o alt deixa de ser campo (#384)

Decisão do dono: o alt de toda imagem de conteúdo é o **título** do que ela mostra, no idioma da página (EN com o PT de reserva, como o próprio título). O `alt` sai dos campos traduzíveis (`ARCHIVE_LOCALIZED_PATHS` e `SHOWCASE_LOCALIZED_PATHS`), o admin não o edita e o ingest não o escreve. Nos schemas ele fica **opcional e ignorado**, para os manifestos já gravados no R2 continuarem válidos sem migração; o site o deriva do título (`listArchiveEntries`, `listColagensEntries` e o título do case no `ShowcaseMedia`).

## Atualização 07/12/2026 — o texto que cai no PT sai com `lang="pt-BR"` (#758)

Na página EN, um campo sem tradução mostra o PT, mas a página inteira é `lang="en"`: o navegador hifenizava o português pelas regras do inglês (o texto justificado do case, #723) e o leitor de tela o lia com a pronúncia do inglês (WCAG 3.1.2, citado na issue) (a hifenização saiu na #777; o `lang` fica pelo leitor de tela). O conteúdo não muda; só a marcação:

- **Detecção:** `isLocaleFallback(value, locale)` diz se um campo cai no PT num idioma que não é o `pt` (EN ausente ou vazio, ou o valor antigo, que vale como PT; campo vazio não mostra nada e não conta). `localeFallbacks(doc, locale, paths)` devolve os caminhos com índice real (`media.3.text`, `about.clients.0`) dos campos do documento que caem no PT; por isso precisa do mapa `*_LOCALIZED_PATHS`, como a migração. O `localizeDocument` segue igual.
- **Marcação:** o elemento que mostra o campo recebe `lang="pt-BR"` (`fallbackLang` em `apps/web/src/lib/i18n.ts`); um campo traduzido sai sem `lang` próprio e segue o `<html lang>`. Vale para o título e os parágrafos dos blocos de texto do case (ficha técnica incluída) e o `<h1>` do case, as linhas do manifesto e as listas e o rodapé do `/about`, os rótulos de contato do admin na `/contato`, e o título e a descrição da peça no Acervo (na etiqueta e no Lightbox, que troca o `lang` a cada peça).
- **Nome próprio sem EN** (um cliente como "Levelset, USA", um título do Acervo): sai com `lang="pt-BR"` como qualquer campo que cai no PT. O WCAG 3.1.2 isenta nomes próprios, então a marcação não é exigida, mas também não está errada; para tirá-la, a Gabi grava no admin um EN igual ao PT.
- **Fora:** texto que não aceita marcação: `<title>`, `<meta>`, JSON-LD, `alt` e `aria-label` (o nome da região do case e o "Open <título>" da peça do Acervo).
