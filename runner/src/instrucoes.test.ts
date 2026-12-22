import { describe, expect, it } from "bun:test";

import { INSTRUCOES_DA_DULI } from "./instrucoes";

describe("INSTRUCOES_DA_DULI", () => {
  it("diz onde está o cliente e como buscar (Glob e Grep não seguem o atalho, T0)", () => {
    expect(INSTRUCOES_DA_DULI).toContain("cliente/");
    expect(INSTRUCOES_DA_DULI).toContain('path: "cliente"');
    expect(INSTRUCOES_DA_DULI).toMatch(/Glob/);
    expect(INSTRUCOES_DA_DULI).toMatch(/Grep/);
  });

  it("limita a escrita à _Claude e protege os originais", () => {
    expect(INSTRUCOES_DA_DULI).toContain("cliente/_Claude/");
    expect(INSTRUCOES_DA_DULI).toMatch(/nunca altere nem apague/i);
  });

  it("pede português e .md, porque o Word sai sozinho", () => {
    expect(INSTRUCOES_DA_DULI).toMatch(/português/);
    expect(INSTRUCOES_DA_DULI).toContain(".md");
    expect(INSTRUCOES_DA_DULI).toMatch(/\.docx|Word/);
  });
});
