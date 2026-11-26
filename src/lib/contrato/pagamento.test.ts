import { describe, expect, it } from "vitest";

import type { FormaParaOCliente, ParteParaOCliente } from "@/lib/forma-do-cliente";

import { achar, textoDe } from "./helpers-de-teste";
import { blocoDePagamento } from "./pagamento";

const pix: ParteParaOCliente = {
  label: "Pix",
  method: "pix",
  currency: "BRL",
  total: 35857.91,
  usd_equivalent: 6000,
  parcelas: [
    { number: 1, amount: 8964.47, due_on: "2026-11-16" },
    { number: 2, amount: 8964.48, due_on: "2026-12-16" },
    { number: 3, amount: 8964.48, due_on: "2027-01-16" },
    { number: 4, amount: 8964.48, due_on: "2027-02-16" },
  ],
};

const usd = (method: ParteParaOCliente["method"], total: number): ParteParaOCliente => ({
  label: method,
  method,
  currency: "USD",
  total,
  usd_equivalent: null,
  parcelas: [
    { number: 1, amount: total / 2, due_on: "2026-11-16" },
    { number: 2, amount: total / 2, due_on: "2026-12-16" },
  ],
});

const forma = (
  partes: ParteParaOCliente[],
  vistos = [{ visa_name: "EB-2", amount: 6000, currency: "USD" }],
): FormaParaOCliente => ({ vistos, partes });

const frases = { pix: "Frase do Pix.", transferencia: "Frase da transferência.", cartao: "Frase do cartão." };

describe("blocoDePagamento: exemplo do contrato", () => {
  const corpo = blocoDePagamento(forma([pix]), frases, "3", "16/11/2026");

  it("3.1 traz o total por extenso e o válido até num peca_campo", () => {
    expect(textoDe(corpo[0]!)).toBe(
      "3.1 Pela prestação dos serviços avençados, o Contratante pagará à Contratada a importância de US$ 6.000,00 (seis mil dólares), válido até o dia 16/11/2026.",
    );
    const peca = achar([corpo[0]!], "peca_campo")[0]!;
    expect(peca.campo).toBe("valido_ate");
    expect(textoDe(peca)).toBe("16/11/2026");
    expect(peca.hash).toMatch(/^[0-9a-f]{8}$/);
  });

  it("3.2 diz a conversão e o número de parcelas", () => {
    expect(textoDe(corpo[1]!)).toBe(
      "3.2 Pagamento: US$ 6.000,00 (seis mil dólares) convertidos para R$ 35.857,91 (trinta e cinco mil, oitocentos e cinquenta e sete reais e noventa e um centavos), em 4 parcelas:",
    );
  });

  it("lista as parcelas como itens de lista indentada", () => {
    expect(corpo[2]).toMatchObject({ type: "p", listStyleType: "disc", indent: 1 });
    expect(corpo.slice(2, 6).map(textoDe)).toEqual([
      "16/11/2026 – R$ 8.964,47",
      "16/12/2026 – R$ 8.964,48",
      "16/01/2027 – R$ 8.964,48",
      "16/02/2027 – R$ 8.964,48",
    ]);
  });

  it("o último parágrafo é a frase do método", () => {
    expect(textoDe(corpo.at(-1)!)).toBe("3.3 Frase do Pix.");
    expect(corpo).toHaveLength(7);
  });
});

describe("blocoDePagamento: outros casos", () => {
  it("soma os vistos da mesma moeda", () => {
    const corpo = blocoDePagamento(
      forma([pix], [
        { visa_name: "A", amount: 2100, currency: "USD" },
        { visa_name: "B", amount: 3900, currency: "USD" },
      ]),
      frases,
      "3",
      "16/11/2026",
    );
    expect(textoDe(corpo[0]!)).toContain("a importância de US$ 6.000,00 (seis mil dólares), válido");
  });

  it("junta moedas diferentes com ' e '", () => {
    const corpo = blocoDePagamento(
      forma([pix], [
        { visa_name: "A", amount: 6000, currency: "USD" },
        { visa_name: "B", amount: 1000, currency: "BRL" },
      ]),
      frases,
      "3",
      "16/11/2026",
    );
    expect(textoDe(corpo[0]!)).toContain("US$ 6.000,00 (seis mil dólares) e R$ 1.000,00 (mil reais), válido");
  });

  it("uma parcela termina com o vencimento", () => {
    const parte: ParteParaOCliente = {
      ...usd("transferencia", 6000),
      parcelas: [{ number: 1, amount: 6000, due_on: "2026-11-20" }],
    };
    const corpo = blocoDePagamento(forma([parte]), {}, "3", "16/11/2026");
    expect(textoDe(corpo[1]!)).toBe("3.2 Pagamento: US$ 6.000,00 (seis mil dólares), com vencimento em 20/11/2026.");
    expect(corpo).toHaveLength(2);
  });

  it("cada parte aparece com seu valor e cada frase uma vez, na ordem", () => {
    const corpo = blocoDePagamento(
      forma([usd("transferencia", 1000), usd("cartao", 2000), usd("transferencia", 500)]),
      frases,
      "3",
      "16/11/2026",
    );
    const textos = corpo.map(textoDe);
    expect(textos.filter((t) => t.includes("Frase da transferência."))).toHaveLength(1);
    expect(textos.filter((t) => t.includes("Frase do cartão."))).toHaveLength(1);
    expect(textos.findIndex((t) => t.includes("Frase da transferência."))).toBeLessThan(
      textos.findIndex((t) => t.includes("Frase do cartão.")),
    );
    expect(textos.some((t) => t.startsWith("3.2 Pagamento: US$ 1.000,00 (mil dólares)"))).toBe(true);
    expect(textos.some((t) => t.startsWith("3.3 Pagamento: US$ 2.000,00 (dois mil dólares)"))).toBe(true);
    expect(textos.some((t) => t.startsWith("3.4 Pagamento: US$ 500,00 (quinhentos dólares)"))).toBe(true);
  });

  it("frase vazia ou ausente não gera parágrafo", () => {
    const vazia = blocoDePagamento(forma([pix]), { pix: "" }, "3", "16/11/2026");
    expect(vazia.map(textoDe).some((t) => t.startsWith("3.3"))).toBe(false);
    expect(blocoDePagamento(forma([pix]), {}, "3", "16/11/2026")).toHaveLength(6);
  });

  it("não altera a forma recebida", () => {
    const f = forma([pix]);
    const copia = structuredClone(f);
    blocoDePagamento(f, frases, "3", "16/11/2026");
    expect(f).toEqual(copia);
  });
});
