/**
 * Prazo da espera pelo aviso de fim de um envio de imagem ("Arquivo enviado", "Anexo enviado",
 * "Imagem auxiliar enviada"), em ms (#504). O aviso só sai depois do envio inteiro: o upload do
 * arquivo, a WebP que o navegador gera (`canvas.toBlob`) e o upload dela, os dois respondidos por
 * `page.route` no processo do teste. É trabalho de CPU e idas e voltas ao Playwright, não um estado
 * da tela, e o prazo padrão de 5 s do `expect` media a carga da máquina: com a CPU do navegador 8×
 * mais lenta, do `setInputFiles` ao aviso levou de 3,0 a 4,6 s nas execuções que passaram, e 8 de 12
 * execuções dos três testes de envio do Acervo passaram dos 5 s. O teste continua exigindo o aviso.
 */
export const UPLOAD_DONE_TIMEOUT = 15_000;
