import { describe, expect, it } from "vitest";

import { andamento, claudeLigado, respondendo, tituloDaConversa, type Mensagem } from "./regras";

const agora = new Date("2026-12-22T15:00:00.000Z");
const haSegundos = (s: number) => new Date(agora.getTime() - s * 1000).toISOString();

function msg(role: Mensagem["role"], status: Mensagem["status"]): Mensagem {
  return { id: crypto.randomUUID(), role, status, text: "", error: null, created_at: agora.toISOString() };
}

describe("claudeLigado", () => {
  it("vale com sinal de até 90 s", () => {
    expect(claudeLigado(haSegundos(89), agora)).toBe(true);
    expect(claudeLigado(haSegundos(90), agora)).toBe(true);
  });

  it("desliga depois de 90 s", () => {
    expect(claudeLigado(haSegundos(91), agora)).toBe(false);
  });

  it("sem sinal nenhum, desligado", () => {
    expect(claudeLigado(null, agora)).toBe(false);
  });

  it("data inválida não liga", () => {
    expect(claudeLigado("ontem", agora)).toBe(false);
  });
});

describe("tituloDaConversa", () => {
  it("colapsa espaços e quebras de linha", () => {
    expect(tituloDaConversa("  quais   evidências\ntemos? ")).toBe("quais evidências temos?");
  });

  it("corta em 60 caracteres com reticências", () => {
    const titulo = tituloDaConversa("a".repeat(80));
    expect(titulo).toBe("a".repeat(60) + "…");
  });

  it("não corta o que cabe", () => {
    expect(tituloDaConversa("b".repeat(60))).toBe("b".repeat(60));
  });
});

describe("andamento", () => {
  it("mensagem do usuário pendente está na fila", () => {
    expect(andamento([msg("user", "pending")])).toBe("na-fila");
  });

  it("resposta em andamento está respondendo", () => {
    expect(andamento([msg("user", "done"), msg("assistant", "running")])).toBe("respondendo");
  });

  it("tudo terminado ou com erro está livre", () => {
    expect(andamento([msg("user", "done"), msg("assistant", "done"), msg("user", "error")])).toBe("livre");
    expect(andamento([])).toBe("livre");
  });

  it("respondendo cobre a fila e a resposta", () => {
    expect(respondendo([msg("user", "pending")])).toBe(true);
    expect(respondendo([msg("assistant", "running")])).toBe(true);
    expect(respondendo([msg("assistant", "done")])).toBe(false);
  });
});
