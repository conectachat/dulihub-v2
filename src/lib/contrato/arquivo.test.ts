import { describe, expect, it } from "vitest";

import { cabecalhoDeDownload, nomeDoArquivo } from "./arquivo";

describe("nomeDoArquivo", () => {
  it("tira os caracteres que o Windows recusa em nome de arquivo", () => {
    expect(nomeDoArquivo("Ana/Paula")).toBe("Contrato - AnaPaula.docx");
    expect(nomeDoArquivo('a\\b:c*d?e"f<g>h|i')).toBe("Contrato - abcdefghi.docx");
  });

  it("mantém acento e junta espaços", () => {
    expect(nomeDoArquivo("  João   da  Silva ")).toBe("Contrato - João da Silva.docx");
  });

  it("sem nome que sobre, fica só Contrato", () => {
    expect(nomeDoArquivo("/:*")).toBe("Contrato.docx");
    expect(nomeDoArquivo("")).toBe("Contrato.docx");
  });
});

describe("cabecalhoDeDownload", () => {
  it("anexo com o nome em ASCII e o nome de verdade em UTF-8", () => {
    expect(cabecalhoDeDownload("João")).toBe(
      `attachment; filename="Contrato - Joao.docx"; filename*=UTF-8''Contrato%20-%20Jo%C3%A3o.docx`,
    );
  });

  it("o nome em ASCII não leva caractere fora do Latin-1, e o UTF-8 escapa apóstrofo e parêntese", () => {
    const cabecalho = cabecalhoDeDownload("Zoë O'Brien (陈)");

    expect(cabecalho).toMatch(/^[\x20-\x7e]+$/);
    expect(cabecalho).toContain(`filename="Contrato - Zoe O'Brien (_).docx"`);
    expect(cabecalho).toContain("filename*=UTF-8''Contrato%20-%20Zo%C3%AB%20O%27Brien%20%28%E9%99%88%29.docx");
  });
});
