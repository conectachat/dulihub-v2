import { describe, expect, it } from "vitest";
import { dataPorExtenso, numeroPorExtenso, valorPorExtenso } from "./extenso";

describe("valorPorExtenso", () => {
  it.each([
    [6000, "USD", "seis mil dólares"],
    [3900, "USD", "três mil e novecentos dólares"],
    [2100, "USD", "dois mil e cem dólares"],
    [35857.91, "BRL", "trinta e cinco mil, oitocentos e cinquenta e sete reais e noventa e um centavos"],
    [21527.76, "BRL", "vinte e um mil, quinhentos e vinte e sete reais e setenta e seis centavos"],
    [8964.47, "BRL", "oito mil, novecentos e sessenta e quatro reais e quarenta e sete centavos"],
    [1, "BRL", "um real"],
    [1, "USD", "um dólar"],
    [0.01, "BRL", "um centavo"],
    [0.5, "BRL", "cinquenta centavos"],
    [100, "BRL", "cem reais"],
    [101, "BRL", "cento e um reais"],
    [1000, "BRL", "mil reais"],
    [1001, "BRL", "mil e um reais"],
    [1250, "BRL", "mil, duzentos e cinquenta reais"],
    [16, "BRL", "dezesseis reais"],
    [17, "BRL", "dezessete reais"],
    [19, "BRL", "dezenove reais"],
    [1000000, "BRL", "um milhão de reais"],
    [2500000, "USD", "dois milhões e quinhentos mil dólares"],
    [1250000, "BRL", "um milhão, duzentos e cinquenta mil reais"],
  ] as const)("%s %s → %s", (v, m, esperado) => expect(valorPorExtenso(v, m)).toBe(esperado));

  it("arredonda os centavos como emCentavos", () => {
    expect(valorPorExtenso(0.1 + 0.2, "BRL")).toBe("trinta centavos");
  });

  it("recusa negativo e NaN", () => {
    expect(() => valorPorExtenso(-1, "BRL")).toThrow(RangeError);
    expect(() => valorPorExtenso(NaN, "BRL")).toThrow(RangeError);
  });
});

describe("numeroPorExtenso", () => {
  it("escreve zero e os limites", () => {
    expect(numeroPorExtenso(0)).toBe("zero");
    expect(numeroPorExtenso(999999999)).toBe(
      "novecentos e noventa e nove milhões, novecentos e noventa e nove mil, novecentos e noventa e nove",
    );
  });

  it("recusa negativo, NaN, fracionário e acima do limite", () => {
    expect(() => numeroPorExtenso(-1)).toThrow(RangeError);
    expect(() => numeroPorExtenso(NaN)).toThrow(RangeError);
    expect(() => numeroPorExtenso(1.5)).toThrow(RangeError);
    expect(() => numeroPorExtenso(1000000000)).toThrow(RangeError);
  });
});

describe("dataPorExtenso", () => {
  it("escreve a data", () => {
    expect(dataPorExtenso("2026-11-13")).toBe("13 de novembro de 2026");
  });

  it("usa ordinal no dia 1", () => {
    expect(dataPorExtenso("2027-01-01")).toBe("1º de janeiro de 2027");
  });
});
