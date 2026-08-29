export function getTemplate({
  redirectPath,
  withError,
}: {
  redirectPath: string;
  withError: boolean;
}): string {
  return `
  <!doctype html>
  <html lang="pt-BR" data-theme="dark">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>gabi.archive — acesso</title>
      <meta name="robots" content="noindex, nofollow">
      <link rel="stylesheet" href="https://unpkg.com/@picocss/pico@latest/css/pico.min.css">
      <style>
        body > main {
          display: flex;
          flex-direction: column;
          justify-content: center;
          min-height: 100vh;
          padding: 1rem;
          max-width: 28rem;
          margin: 0 auto;
        }
        .error {
          background: #3d1212;
          border-radius: 8px;
          color: #ffb4b4;
          padding: 0.5em 1em;
        }
      </style>
    </head>
    <body>
      <main>
        <article>
          <header>
            <h1>gabi.archive</h1>
            <p>Site em preparação. Digite a senha compartilhada.</p>
          </header>
          ${withError ? '<p class="error">Senha incorreta. Tente de novo.</p>' : ''}
          <form method="post" action="/cfp_login">
            <input type="hidden" name="redirect" value="${redirectPath}" />
            <input type="password" name="password" placeholder="Senha" aria-label="Senha" autocomplete="current-password" required autofocus>
            <button type="submit">Entrar</button>
          </form>
        </article>
      </main>
    </body>
  </html>
  `;
}
