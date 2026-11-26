/**
 * O nome do Word do contrato e o cabeçalho que faz o navegador baixá-lo
 * (`/api/contratos/[versao]/word`).
 *
 * Puro, testado em `arquivo.test.ts`.
 */

/** O que o Windows recusa em nome de arquivo, mais os caracteres de controle. */
const PROIBIDOS = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;

/** "Contrato - ‹nome›.docx", sem o que o sistema de arquivos recusa. */
export function nomeDoArquivo(nome: string): string {
  const limpo = nome.replace(PROIBIDOS, "").replace(/\s+/g, " ").trim();
  return limpo ? `Contrato - ${limpo}.docx` : "Contrato.docx";
}

/** O nome em ASCII, para o navegador que não lê `filename*`: sem acento, o resto vira "_". */
function emAscii(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7e]/g, "_");
}

/** RFC 5987: `encodeURIComponent` deixa passar `'()*!`, que ali não podem ir crus. */
function emUtf8(texto: string): string {
  return encodeURIComponent(texto).replace(
    /['()*!]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * `Content-Disposition` de anexo com o nome do contrato da pessoa: o
 * `filename` em ASCII (cabeçalho HTTP não leva acento cru) e o `filename*`
 * com o nome de verdade, em UTF-8.
 */
export function cabecalhoDeDownload(nome: string): string {
  const arquivo = nomeDoArquivo(nome);
  return `attachment; filename="${emAscii(arquivo)}"; filename*=UTF-8''${emUtf8(arquivo)}`;
}
