import { describe, expect, it } from "vitest";

import {
  erroDoValorDigitado,
  parseCotacao,
  parseMoney,
  parseWholeNumber,
} from "./numbers";

/**
 * Havia duas cópias deste parser — valor de oportunidade e preço-base do tipo
 * de visto — e as duas tinham o mesmo defeito, com o mesmo comentário por cima
 * prometendo o contrário:
 *
 *     // Aceita "12.500,00" e "12500.00": o usuário digita como fala.
 *     Number(v.replace(/\./g, "").replace(",", "."))
 *
 * Tirar todos os pontos transforma `2000.00` em `200000`. Cem vezes o valor,
 * gravado calado, num campo que vira contrato e cobrança.
 *
 * A regra agora é a que gente usa de verdade: **manda o último separador.**
 * Se o último for vírgula, os pontos são de milhar; se for ponto, as vírgulas
 * é que são. Com um separador só, três casas depois dele indicam milhar —
 * `1.500` é mil e quinhentos, `1.50` é um e cinquenta.
 */

describe("parseMoney", () => {
  it("lê o jeito brasileiro", () => {
    expect(parseMoney("12.500,00")).toBe(12500);
    expect(parseMoney("1.234.567,89")).toBe(1234567.89);
    expect(parseMoney("12500,00")).toBe(12500);
    expect(parseMoney("0,50")).toBe(0.5);
  });

  it("lê o jeito americano — era aqui que multiplicava por cem", () => {
    expect(parseMoney("12500.00")).toBe(12500);
    expect(parseMoney("2000.00")).toBe(2000);
    expect(parseMoney("6000.50")).toBe(6000.5);
    expect(parseMoney("1,234.56")).toBe(1234.56);
  });

  it("lê número sem separador nenhum", () => {
    expect(parseMoney("12500")).toBe(12500);
    expect(parseMoney("0")).toBe(0);
  });

  it("com um separador só, três casas depois dele são milhar", () => {
    expect(parseMoney("1.500")).toBe(1500);
    expect(parseMoney("1,500")).toBe(1500);
    expect(parseMoney("1.50")).toBe(1.5);
    expect(parseMoney("1,50")).toBe(1.5);
  });

  it("ignora símbolo de moeda e espaço", () => {
    expect(parseMoney("R$ 1.200,50")).toBe(1200.5);
    expect(parseMoney("US$ 6,000.00")).toBe(6000);
    expect(parseMoney("  12500  ")).toBe(12500);
  });

  it("devolve null para vazio e para o que não é número", () => {
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("   ")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("R$")).toBeNull();
    expect(parseMoney(null)).toBeNull();
    expect(parseMoney(undefined)).toBeNull();
  });

  it("aceita negativo, que estorno vai precisar", () => {
    expect(parseMoney("-1.200,50")).toBe(-1200.5);
  });

  it("zero é zero, e não nulo", () => {
    // `Number(v) || null` — o padrão que está em quatro lugares no projeto —
    // transforma zero em nulo. Consultoria de cortesia tem preço zero, e
    // prazo de zero dia é "no mesmo dia", não "sem prazo".
    expect(parseMoney("0")).toBe(0);
    expect(parseMoney("0,00")).toBe(0);
    expect(parseMoney("0.00")).toBe(0);
  });
});

describe("parseWholeNumber", () => {
  it("lê o inteiro", () => {
    expect(parseWholeNumber("30")).toBe(30);
    expect(parseWholeNumber("  120  ")).toBe(120);
  });

  it("zero é zero, não nulo", () => {
    // `Number(v) || null` devolvia null aqui, e prazo de zero dia quer dizer
    // "no mesmo dia" — informação diferente de "sem prazo".
    expect(parseWholeNumber("0")).toBe(0);
  });

  it("devolve null para vazio, texto e valor quebrado", () => {
    expect(parseWholeNumber("")).toBeNull();
    expect(parseWholeNumber("abc")).toBeNull();
    expect(parseWholeNumber("30 dias")).toBeNull();
    expect(parseWholeNumber("1.5")).toBeNull();
    expect(parseWholeNumber("-5")).toBeNull();
    expect(parseWholeNumber(null)).toBeNull();
  });
});

/**
 * Cotação não é dinheiro (G3 da revisão de novembro).
 *
 * Em dinheiro, `1.500` é mil e quinhentos. Em cotação, três casas depois da
 * vírgula são o normal — `5,425` — e lidas pela regra do dinheiro viravam
 * cinco mil quatrocentos e vinte e cinco: um pagamento de US$ 1.000 entrava
 * no fechamento do mês como R$ 5.425.000.
 */
describe("parseCotacao", () => {
  it("um separador só é sempre o decimal", () => {
    expect(parseCotacao("5,425")).toBe(5.425);
    expect(parseCotacao("5.425")).toBe(5.425);
    expect(parseCotacao("5,42")).toBe(5.42);
    expect(parseCotacao("5,4251")).toBe(5.4251);
  });

  it("com os dois, manda o último", () => {
    expect(parseCotacao("1.234,5678")).toBe(1234.5678);
    expect(parseCotacao("1,234.5678")).toBe(1234.5678);
  });

  it("inteiro e vazio", () => {
    expect(parseCotacao("5")).toBe(5);
    expect(parseCotacao("")).toBeNull();
    expect(parseCotacao(null)).toBeNull();
    expect(parseCotacao("abc")).toBeNull();
  });
});

/**
 * O que o `numeric(14,2)` do banco recusaria, ou leria diferente de quem
 * digitou, é recusado antes de sair do aparelho (REC-13).
 */
describe("erroDoValorDigitado", () => {
  it.each(["", "abc", "3000", "3.000", "3,000.00", "10.000,00", "3000,5", "1.234.567,89", "0,01", "999.999.999.999,99"])(
    "aceita %s",
    (t) => expect(erroDoValorDigitado(t)).toBeNull(),
  );

  it("nulo e ausente também", () => {
    expect(erroDoValorDigitado(null)).toBeNull();
    expect(erroDoValorDigitado(undefined)).toBeNull();
  });

  it.each(["3000,500", "0,500", "1.2.3", "12.34,56"])("milhar malformado: %s", (t) =>
    expect(erroDoValorDigitado(t)).toBe(`Confira o valor: ${t}.`),
  );

  it("a conferência ignora enfeite, e a frase mostra o que foi digitado", () => {
    expect(erroDoValorDigitado("R$ 1.200,50")).toBeNull();
    expect(erroDoValorDigitado("-1.200,50")).toBeNull();
    expect(erroDoValorDigitado("R$ 3000,500")).toBe("Confira o valor: R$ 3000,500.");
  });

  it("três casas", () =>
    expect(erroDoValorDigitado("10.000,005")).toBe("Valor com mais de dois decimais."));

  it("acima do teto", () =>
    expect(erroDoValorDigitado("1.000.000.000.000,00")).toBe("Valor alto demais. Confira."));
});
