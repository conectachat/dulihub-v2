// @vitest-environment node
/**
 * O Word do contrato é gerado no servidor (§12 do desenho): o `exportToDocx`
 * do Plate tem de rodar no Node, sem DOM. Este teste é a prova.
 */
import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { pecaDeBloco, pecaDeCampo, type CorpoDoContrato } from "./nos";
import { wordDoContrato } from "./word";

async function xmlDo(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const documento = zip.file("word/document.xml");
  if (!documento) throw new Error("docx sem word/document.xml");
  return documento.async("string");
}

const corpo: CorpoDoContrato = [
  { type: "h1", children: [{ text: "Contrato de Prestação de Serviços" }] },
  {
    type: "p",
    children: [
      { text: "Pelo presente instrumento, " },
      { text: "CONTRATANTE", bold: true },
      { text: ": " },
      pecaDeCampo("nome", "Maria Exemplo"),
      { text: "." },
    ],
  },
  { type: "p", listStyleType: "disc", indent: 1, children: [{ text: "Primeiro item" }] },
  { type: "p", listStyleType: "disc", indent: 1, children: [{ text: "Segundo item" }] },
  {
    type: "table",
    children: [
      {
        type: "tr",
        children: [
          { type: "td", children: [{ type: "p", children: [{ text: "A1" }] }] },
          { type: "td", children: [{ type: "p", children: [{ text: "B1" }] }] },
        ],
      },
      {
        type: "tr",
        children: [
          { type: "td", children: [{ type: "p", children: [{ text: "A2" }] }] },
          { type: "td", children: [{ type: "p", children: [{ text: "B2" }] }] },
        ],
      },
    ],
  },
  pecaDeBloco("servicos", undefined, [
    { type: "p", children: [{ text: "Assessoria para o visto EB-2 NIW." }] },
  ]),
];

describe("wordDoContrato", () => {
  it("gera um .docx no Node com o título, o campo e o texto do bloco", async () => {
    const buffer = await wordDoContrato(corpo);

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 2).toString("latin1")).toBe("PK");

    const xml = await xmlDo(buffer);
    expect(xml).toContain("Contrato de Prestação de Serviços");
    expect(xml).toContain("Maria Exemplo");
    expect(xml).toContain("Assessoria para o visto EB-2 NIW.");
    expect(xml).toContain("CONTRATANTE");
    expect(xml).toContain("Primeiro item");
    expect(xml).toContain("B2");
  });

  it("não quebra com imagem nem com tipo desconhecido, e o texto solto sai", async () => {
    const buffer = await wordDoContrato([
      ...corpo,
      { type: "img", url: "x", children: [{ text: "legenda" }] },
      { type: "desconhecido", children: [{ text: "solto" }] },
    ]);

    const xml = await xmlDo(buffer);
    expect(xml).toContain("solto");
  });
});
