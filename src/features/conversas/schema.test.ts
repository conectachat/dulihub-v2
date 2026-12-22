import { describe, expect, it } from "vitest";

import { esquemaMensagem, esquemaNovaConversa, esquemaPasta } from "./schema";

const projetoId = "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

function erroDaPasta(pasta: string) {
  const r = esquemaPasta.safeParse(pasta);
  return r.success ? null : r.error.issues[0]?.message;
}

describe("esquemaPasta (D6, a mesma regra do banco na 0079)", () => {
  it("aceita um nome comum e devolve aparado", () => {
    expect(esquemaPasta.parse("  Fulano de Tal ")).toBe("Fulano de Tal");
    expect(esquemaPasta.parse("João Ação - EB2 NIW")).toBe("João Ação - EB2 NIW");
  });

  it("recusa vazio e só espaços", () => {
    expect(erroDaPasta("")).toBe("Informe o nome da pasta do cliente.");
    expect(erroDaPasta("   ")).toBe("Informe o nome da pasta do cliente.");
  });

  it("recusa barra, contrabarra, . e ..", () => {
    const frase = "O nome da pasta não pode ter barra nem ser “.” ou “..”.";
    expect(erroDaPasta("..")).toBe(frase);
    expect(erroDaPasta(".")).toBe(frase);
    expect(erroDaPasta("a/b")).toBe(frase);
    expect(erroDaPasta("a\\b")).toBe(frase);
    expect(erroDaPasta("Fulano\\..")).toBe(frase);
  });

  it("recusa caractere de controle, como quebra de linha", () => {
    expect(erroDaPasta("Fulano\nde Tal")).toBe("O nome da pasta não pode ter quebra de linha.");
    expect(erroDaPasta("Fulano\tde Tal")).toBe("O nome da pasta não pode ter quebra de linha.");
  });

  it("recusa mais de 200 caracteres", () => {
    expect(erroDaPasta("a".repeat(201))).toBe("O nome da pasta pode ter no máximo 200 caracteres.");
    expect(erroDaPasta("a".repeat(200))).toBeNull();
  });

  it("normaliza acentos em NFC, como o serviço compara", () => {
    const decomposto = "Jose\u0301";
    expect(esquemaPasta.parse(decomposto)).toBe("José");
  });
});

describe("esquemaNovaConversa", () => {
  it("aceita e apara", () => {
    const r = esquemaNovaConversa.parse({ projetoId, pasta: " Fulano de Tal ", mensagem: "  oi  " });
    expect(r).toEqual({ projetoId, pasta: "Fulano de Tal", mensagem: "oi" });
  });

  it("recusa mensagem vazia", () => {
    const r = esquemaNovaConversa.safeParse({ projetoId, pasta: "Fulano", mensagem: "   " });
    expect(r.success).toBe(false);
  });

  it("recusa mensagem maior que 20 000 caracteres", () => {
    const r = esquemaNovaConversa.safeParse({ projetoId, pasta: "Fulano", mensagem: "a".repeat(20_001) });
    expect(r.success).toBe(false);
  });

  it("recusa projeto que não é uuid", () => {
    const r = esquemaNovaConversa.safeParse({ projetoId: "x", pasta: "Fulano", mensagem: "oi" });
    expect(r.success).toBe(false);
  });
});

describe("esquemaMensagem", () => {
  it("aceita conversa e mensagem", () => {
    expect(esquemaMensagem.parse({ conversaId: projetoId, mensagem: " e agora? " })).toEqual({
      conversaId: projetoId,
      mensagem: "e agora?",
    });
  });

  it("recusa mensagem vazia", () => {
    expect(esquemaMensagem.safeParse({ conversaId: projetoId, mensagem: "" }).success).toBe(false);
  });
});
