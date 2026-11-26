import { describe, expect, it } from "vitest";

import { oQueFaltaParaOContrato, type InsumosDoContrato } from "./falta";

const TEXTO = [{ type: "p", children: [{ text: "Serviço." }] }];

const COMPLETO: InsumosDoContrato = {
  negocioAberto: true,
  ficha: { recebida: true, conferida: true },
  formaConfirmada: true,
  vistos: [{ visa_name: "EB-1A", tipo: { contract_text: TEXTO } }],
  modelo: { corpo: TEXTO },
};

const com = (parte: Partial<InsumosDoContrato>): InsumosDoContrato => ({ ...COMPLETO, ...parte });

describe("oQueFaltaParaOContrato", () => {
  it("com tudo certo, nada falta", () => {
    expect(oQueFaltaParaOContrato(COMPLETO)).toBeNull();
  });

  it("negócio encerrado", () => {
    expect(oQueFaltaParaOContrato(com({ negocioAberto: false }))).toBe(
      "O negócio está encerrado; reabra para mexer no contrato.",
    );
  });

  it("sem ficha recebida", () => {
    expect(oQueFaltaParaOContrato(com({ ficha: { recebida: false, conferida: false } }))).toBe(
      "Falta a ficha de cadastro do cliente.",
    );
  });

  it("ficha recebida e não conferida", () => {
    expect(oQueFaltaParaOContrato(com({ ficha: { recebida: true, conferida: false } }))).toBe(
      "Há uma ficha recebida por conferir. Confira antes de gerar o contrato.",
    );
  });

  it("forma não confirmada", () => {
    expect(oQueFaltaParaOContrato(com({ formaConfirmada: false }))).toBe(
      "Falta a forma de pagamento confirmada.",
    );
  });

  it("visto sem tipo, com o nome dele", () => {
    expect(oQueFaltaParaOContrato(com({ vistos: [{ visa_name: "Visto antigo", tipo: null }] }))).toBe(
      "O visto Visto antigo não está ligado a um tipo de visto.",
    );
  });

  it("visto sem texto, com o nome dele", () => {
    expect(
      oQueFaltaParaOContrato(com({ vistos: [{ visa_name: "O-1", tipo: { contract_text: null } }] })),
    ).toBe("O visto O-1 não tem texto do contrato. Configure em Tipos de visto.");
  });

  it("os vistos na ordem: o primeiro que falha", () => {
    const vistos = [
      { visa_name: "EB-1A", tipo: { contract_text: TEXTO } },
      { visa_name: "O-1", tipo: { contract_text: null } },
      { visa_name: "NIW", tipo: null },
    ];
    expect(oQueFaltaParaOContrato(com({ vistos }))).toBe(
      "O visto O-1 não tem texto do contrato. Configure em Tipos de visto.",
    );
  });

  it("sem modelo", () => {
    expect(oQueFaltaParaOContrato(com({ modelo: null }))).toBe(
      "Configure o modelo do contrato em Configurações → Contrato.",
    );
  });

  it("a ordem: encerrado vence ficha, ficha vence forma, forma vence visto, visto vence modelo", () => {
    const tudoFalta: InsumosDoContrato = {
      negocioAberto: false,
      ficha: { recebida: false, conferida: false },
      formaConfirmada: false,
      vistos: [{ visa_name: "X", tipo: null }],
      modelo: null,
    };
    expect(oQueFaltaParaOContrato(tudoFalta)).toMatch(/encerrado/);
    expect(oQueFaltaParaOContrato({ ...tudoFalta, negocioAberto: true })).toMatch(/Falta a ficha/);
    expect(
      oQueFaltaParaOContrato({ ...tudoFalta, negocioAberto: true, ficha: { recebida: true, conferida: true } }),
    ).toMatch(/forma de pagamento/);
    expect(
      oQueFaltaParaOContrato({
        ...tudoFalta,
        negocioAberto: true,
        ficha: { recebida: true, conferida: true },
        formaConfirmada: true,
      }),
    ).toMatch(/não está ligado/);
    expect(
      oQueFaltaParaOContrato({ ...COMPLETO, modelo: null, vistos: [] }),
    ).toMatch(/modelo do contrato/);
  });
});
