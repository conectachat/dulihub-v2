// @vitest-environment node

import { describe, expect, it } from "vitest";

import { EXEMPLOS, PESSOA_DE_EXEMPLO } from "./exemplos";

const emCentavos = (v: number) => Math.round(v * 100);

describe("EXEMPLOS", () => {
  it("são os três do §5.1", () => {
    expect(EXEMPLOS.map((e) => e.titulo)).toEqual([
      "Só Pix parcelado, de dólar convertido",
      "Dólar à vista por transferência e reais no cartão",
      "Só reais em boletos",
    ]);
  });

  it("a soma das parcelas de cada parte é o total da parte, em centavos", () => {
    for (const { forma } of EXEMPLOS) {
      for (const parte of forma.partes) {
        const soma = parte.parcelas.reduce((s, p) => s + emCentavos(p.amount), 0);
        expect(soma).toBe(emCentavos(parte.total));
      }
    }
  });

  it("os números do exemplo 1 e do 2", () => {
    const [um, dois] = EXEMPLOS;
    expect(um!.forma.partes[0]).toMatchObject({ total: 35857.91, usd_equivalent: 6000 });
    expect(um!.forma.partes[0]!.parcelas).toHaveLength(4);
    expect(dois!.forma.partes[0]).toMatchObject({ method: "transferencia", currency: "USD", total: 2100 });
    expect(dois!.forma.partes[1]).toMatchObject({ method: "cartao", total: 21527.76, usd_equivalent: 3900 });
  });

  it("nenhum texto tem e-mail ou telefone de verdade", () => {
    const texto = JSON.stringify([EXEMPLOS, PESSOA_DE_EXEMPLO]);
    const emails = texto.match(/[\w.+-]+@[\w.-]+/g) ?? [];
    for (const e of emails) expect(e).toMatch(/exemplo/i);
    expect(PESSOA_DE_EXEMPLO.phone ?? "").toMatch(/^0*$/);
    expect(PESSOA_DE_EXEMPLO.full_name).toBe("Maria Exemplo");
  });
});
