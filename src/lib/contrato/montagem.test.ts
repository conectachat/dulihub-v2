import { describe, expect, it } from "vitest";

import type { FormaParaOCliente } from "@/lib/forma-do-cliente";

import { camposDoContrato } from "./dados";
import { achar, textoDe } from "./helpers-de-teste";
import { montarContrato, noDiaDoEnvio, pecasEditadas, regerarPecas, type DadosDoContrato } from "./montagem";
import { hashDaPeca, type CorpoDoContrato, type NoDoContrato } from "./nos";

const forma: FormaParaOCliente = {
  vistos: [{ visa_name: "EB-2", amount: 6000, currency: "USD" }],
  partes: [
    {
      label: "Pix",
      method: "pix",
      currency: "BRL",
      total: 6000,
      usd_equivalent: null,
      parcelas: [{ number: 1, amount: 6000, due_on: "2026-11-16" }],
    },
  ],
};

const campos = camposDoContrato(
  {
    full_name: "Maria Silva",
    tax_id: "111",
    national_id: null,
    national_id_issuer: null,
    email: "m@e.com",
    phone_country_code: null,
    phone: null,
    address_street: null,
    address_number: null,
    address_complement: null,
    address_district: null,
    address_city: null,
    address_state: null,
    address_postal_code: null,
    marital_status: null,
    nationality: null,
    job_title: null,
  },
  { nome: "Fulana", cargo: "Diretora" },
  { hoje: "2026-11-13", validoAte: "2026-11-18" },
);

const p = (texto: string): NoDoContrato => ({ type: "p", children: [{ text: texto }] });
const dados: DadosDoContrato = {
  campos,
  servicos: [[p("Serviço A")], [p("Serviço B")]],
  forma,
  frases: { pix: "Frase do Pix." },
};

const campo = (c: string): NoDoContrato => ({ type: "campo_do_contrato", campo: c, children: [{ text: "" }] });
const blocoDePagamento: NoDoContrato = {
  type: "bloco_do_contrato",
  bloco: "pagamento",
  prefixo: "3",
  children: [{ text: "" }],
};
const modelo: CorpoDoContrato = [
  p("Título"),
  { type: "p", children: [{ text: "Nome: " }, campo("nome"), { text: "." }] },
  { type: "bloco_do_contrato", bloco: "servicos", children: [{ text: "" }] },
  blocoDePagamento,
  campo("cpf"),
  p("Fim"),
];

describe("montarContrato", () => {
  const corpo = montarContrato(modelo, dados);

  it("troca o campo por peca_campo com texto e hash", () => {
    const nome = achar(corpo, "peca_campo").find((n) => n.campo === "nome")!;
    expect(textoDe(nome)).toBe("Maria Silva");
    expect(nome.hash).toMatch(/^[0-9a-f]{8}$/);
    expect(nome.hash).toBe(hashDaPeca(nome));
  });

  it("serviços viram peca_bloco com os textos na ordem", () => {
    const bloco = achar(corpo, "peca_bloco").find((n) => n.bloco === "servicos")!;
    expect(bloco.children!.map(textoDe)).toEqual(["Serviço A", "Serviço B"]);
  });

  it("pagamento vira peca_bloco com o prefixo", () => {
    const bloco = achar(corpo, "peca_bloco").find((n) => n.bloco === "pagamento")!;
    expect(bloco.prefixo).toBe("3");
    expect(textoDe(bloco.children![0]!)).toContain("3.1 Pela prestação");
    expect(textoDe(achar([bloco], "peca_campo")[0]!)).toBe("18/11/2026");
  });

  it("o resto do modelo fica igual e o modelo não muda", () => {
    expect(corpo[0]).toEqual(modelo[0]);
    expect(corpo[5]).toEqual(modelo[5]);
    expect(modelo[2]).toEqual({ type: "bloco_do_contrato", bloco: "servicos", children: [{ text: "" }] });
    expect(modelo[4]).toEqual(campo("cpf"));
  });

  it("recém-montado não tem peça editada", () => {
    expect(pecasEditadas(corpo)).toEqual([]);
  });
});

describe("pecasEditadas", () => {
  it("texto de campo trocado", () => {
    const corpo = montarContrato(modelo, dados);
    achar(corpo, "peca_campo").find((n) => n.campo === "cpf")!.children = [{ text: "999" }];
    expect(pecasEditadas(corpo)).toEqual(["CPF"]);
  });

  it("parágrafo do pagamento trocado", () => {
    const corpo = montarContrato(modelo, dados);
    achar(corpo, "peca_bloco").find((n) => n.bloco === "pagamento")!.children![1] = p("outro texto");
    expect(pecasEditadas(corpo)).toEqual(["Pagamento"]);
  });

  it("só o válido até aninhado: não acusa o Pagamento", () => {
    const corpo = montarContrato(modelo, dados);
    achar(corpo, "peca_campo").find((n) => n.campo === "valido_ate")!.children = [{ text: "01/01/2030" }];
    expect(pecasEditadas(corpo)).toEqual(["Válido até"]);
  });

  it("sem repetir e na ordem do texto", () => {
    const corpo = montarContrato([campo("cpf"), campo("nome"), campo("cpf")], dados);
    achar(corpo, "peca_campo").forEach((n) => (n.children = [{ text: "x" }]));
    expect(pecasEditadas(corpo)).toEqual(["CPF", "Nome"]);
  });
});

describe("regerarPecas", () => {
  it("troca o conteúdo pelos dados novos e mantém o texto livre editado", () => {
    const corpo = montarContrato(modelo, dados);
    corpo.splice(1, 0, p("Parágrafo livre editado"));
    achar(corpo, "peca_campo").find((n) => n.campo === "nome")!.children = [{ text: "Editado" }];
    const novos: DadosDoContrato = {
      ...dados,
      campos: { ...campos, nome: "Joana Souza" },
      servicos: [[p("Serviço C")]],
    };
    const novo = regerarPecas(corpo, novos);
    expect(textoDe(novo[1]!)).toBe("Parágrafo livre editado");
    expect(textoDe(achar(novo, "peca_campo").find((n) => n.campo === "nome")!)).toBe("Joana Souza");
    expect(achar(novo, "peca_bloco").find((n) => n.bloco === "servicos")!.children!.map(textoDe)).toEqual([
      "Serviço C",
    ]);
    expect(achar(novo, "peca_bloco").find((n) => n.bloco === "pagamento")!.prefixo).toBe("3");
    expect(pecasEditadas(novo)).toEqual([]);
  });

  it("modelo sem peças: montar e regerar devolvem o mesmo corpo", () => {
    const livre: CorpoDoContrato = [p("a"), p("b")];
    expect(montarContrato(livre, dados)).toEqual(livre);
    expect(regerarPecas(livre, dados)).toEqual(livre);
  });
});

describe("noDiaDoEnvio", () => {
  it("troca data e válido até não editados, e o hash continua batendo", () => {
    const corpo = montarContrato([campo("data_do_contrato"), campo("valido_ate"), blocoDePagamento], dados);
    const antes = structuredClone(corpo);
    const novo = noDiaDoEnvio(corpo, { dataDoContrato: "20 de novembro de 2026", validoAte: "25/11/2026" });
    expect(achar(novo, "peca_campo").map(textoDe)).toEqual([
      "20 de novembro de 2026",
      "25/11/2026",
      "25/11/2026",
    ]);
    expect(pecasEditadas(novo)).toEqual([]);
    expect(corpo).toEqual(antes);
  });

  it("valido_ate editado à mão fica como estava", () => {
    const corpo = montarContrato([campo("valido_ate")], dados);
    corpo[0]!.children = [{ text: "a combinar" }];
    const novo = noDiaDoEnvio(corpo, { dataDoContrato: "x", validoAte: "25/11/2026" });
    expect(textoDe(novo[0]!)).toBe("a combinar");
    expect(pecasEditadas(novo)).toEqual(["Válido até"]);
  });
});
