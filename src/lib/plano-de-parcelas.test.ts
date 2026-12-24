import { describe, expect, it } from "vitest";

import { hojeEmSaoPaulo } from "@/lib/formatar";
import { parseMoney } from "@/lib/numbers";
import {
  ajustadoNaUltima,
  diferencaEmCentavos,
  erroDoPlano,
  linhaNova,
  numeroAposSalvar,
  paraEnvio,
  planoGerado,
  type LinhaDoPlano,
} from "@/lib/plano-de-parcelas";

let contador = 0;
const linha = (amount: string, extra: Partial<LinhaDoPlano> = {}): LinhaDoPlano => ({
  chave: `chave-${++contador}`,
  id: `id-${amount}`,
  amount,
  due_on: "2026-11-26",
  method: "pix",
  paga: false,
  paidOn: null,
  temAnexo: false,
  ...extra,
});
const valores = (ls: LinhaDoPlano[]) => ls.map((l) => parseMoney(l.amount));

describe("planoGerado", () => {
  it("divide o total, mês a mês, com a forma pedida", () => {
    const p = planoGerado(31000, 2, "2026-11-26", "pix");
    expect(valores(p)).toEqual([15500, 15500]);
    expect(p.map((l) => l.due_on)).toEqual(["2026-11-26", "2026-12-26"]);
    expect(p.every((l) => l.method === "pix" && !l.paga)).toBe(true);
    expect(new Set(p.map((l) => l.chave)).size).toBe(2);
  });
});

describe("diferencaEmCentavos e ajustadoNaUltima", () => {
  it("total menos a soma", () => {
    expect(diferencaEmCentavos(31000, [linha("16000"), linha("15500")])).toBe(-50000);
  });

  it("põe a diferença na última", () => {
    const r = ajustadoNaUltima(31000, [linha("16000"), linha("15500")]);
    expect(valores(r)).toEqual([16000, 15000]);
  });

  it("pula a paga", () => {
    const ls = [linha("16000"), linha("15500"), linha("100", { paga: true })];
    expect(valores(ajustadoNaUltima(31000, ls))).toEqual([16000, 14900, 100]);
  });

  it("todas pagas: igual", () => {
    const ls = [linha("1", { paga: true })];
    expect(ajustadoNaUltima(31000, ls)).toBe(ls);
  });
});

describe("linhaNova", () => {
  it("31/01 vira 28/02", () => {
    expect(linhaNova([linha("1", { due_on: "2026-01-31" })], 10).due_on).toBe("2026-02-28");
  });
  it("31/01 vira 29/02 no bissexto", () => {
    expect(linhaNova([linha("1", { due_on: "2028-01-31" })], 10).due_on).toBe("2028-02-29");
  });
  it("copia a forma e traz o que falta", () => {
    const n = linhaNova([linha("6", { method: "boleto" })], 10);
    expect(n.method).toBe("boleto");
    expect(parseMoney(n.amount)).toBe(4);
    expect(n.paga).toBe(false);
  });
  it("tabela vazia: hoje, pix, o total inteiro", () => {
    const n = linhaNova([], 500);
    expect(n.due_on).toBe(hojeEmSaoPaulo());
    expect(n.method).toBe("pix");
    expect(parseMoney(n.amount)).toBe(500);
    expect(linhaNova([], 0).amount).toBe("");
  });
  it("valor vazio se nada falta", () => {
    expect(linhaNova([linha("10")], 10).amount).toBe("");
  });
});

describe("erroDoPlano", () => {
  it("as frases, na ordem", () => {
    expect(erroDoPlano(100, [])).toBe("A cobrança precisa de ao menos uma parcela.");
    expect(erroDoPlano(100, Array.from({ length: 37 }, () => linha("1")))).toBe(
      "No máximo 36 parcelas.",
    );
    expect(erroDoPlano(100, [linha("0")])).toBe("Informe um valor maior que zero.");
    expect(erroDoPlano(100, [linha("-5")])).toBe("Informe um valor maior que zero.");
    expect(erroDoPlano(100, [linha("")])).toBe("Informe um valor maior que zero.");
    expect(erroDoPlano(1000, [linha("333,3351")])).toBe("Valor com mais de dois decimais.");
    expect(erroDoPlano(3000500, [linha("3000,500")])).toBe("Confira o valor: 3000,500.");
    expect(erroDoPlano(100, [linha("50")])).toBe(
      "A soma das parcelas precisa fechar com o total.",
    );
    expect(erroDoPlano(100, [linha("60"), linha("40")])).toBeNull();
  });
});

describe("os jeitos de digitar passam por parseMoney", () => {
  it.each([
    ["16.000", 16000],
    ["16.000,50", 16000.5],
    ["16000,5", 16000.5],
    ["16,000.00", 16000],
    ["16000.50", 16000.5],
  ])("%s", (digitado, esperado) => {
    expect(erroDoPlano(esperado, [linha(digitado)])).toBeNull();
    expect(paraEnvio([linha(digitado)], "org")[0].amount).toBe(esperado);
  });
});

describe("paraEnvio", () => {
  it("monta o envio na ordem da tabela", () => {
    const r = paraEnvio([linha("10", { id: "a" }), linha("20", { id: "b", method: "boleto" })], "o1");
    expect(r).toEqual([
      { id: "a", amount: 10, due_on: "2026-11-26", method: "pix", organization_id: "o1" },
      { id: "b", amount: 20, due_on: "2026-11-26", method: "boleto", organization_id: "o1" },
    ]);
  });
});

describe("numeroAposSalvar", () => {
  it("numera como o salvar: pela data, e o empate na ordem da lista", () => {
    const paga = linha("10", { id: "paga", due_on: "2026-12-10", paga: true });
    const antes = linha("10", { id: "antes", due_on: "2026-11-01" });
    const mesmoDia = linha("10", { id: "dia", due_on: "2026-12-10" });
    const plano = [paga, antes, mesmoDia];
    expect(numeroAposSalvar(plano, 0)).toBe(2);
    expect(numeroAposSalvar(plano, 1)).toBe(1);
    expect(numeroAposSalvar(plano, 2)).toBe(3);
  });
});
