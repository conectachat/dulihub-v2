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

  it("o bloco calculado não deixa parágrafo vazio antes dele no Word", async () => {
    // O Word é o que o cliente assina: linha em branco que a prévia não tem
    // não pode aparecer antes da cláusula de serviços nem da cláusula 3.
    const buffer = await wordDoContrato([
      { type: "h2", children: [{ text: "1. Objeto" }] },
      pecaDeBloco("servicos", undefined, [
        { type: "p", children: [{ text: "Assessoria para o visto EB-2 NIW." }] },
      ]),
      { type: "h2", children: [{ text: "3. Pagamento" }] },
      pecaDeBloco("pagamento", "3", [
        { type: "p", children: [{ text: "3.1 Pela prestação dos serviços." }] },
        { type: "p", children: [{ text: "3.2 Pagamento à vista." }] },
      ]),
    ]);

    const paragrafos = [...(await xmlDo(buffer)).matchAll(/<w:p\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)].map((m) =>
      [...m[0].matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(""),
    );
    expect(paragrafos).toEqual([
      "1. Objeto",
      "Assessoria para o visto EB-2 NIW.",
      "3. Pagamento",
      "3.1 Pela prestação dos serviços.",
      "3.2 Pagamento à vista.",
    ]);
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
