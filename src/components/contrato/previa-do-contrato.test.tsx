import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { FormaParaOCliente } from "@/lib/forma-do-cliente";
import { montarContrato, type DadosDoContrato } from "@/lib/contrato/montagem";
import {
  CAMPOS_DO_CONTRATO,
  TIPO,
  type CampoDoContrato,
  type CorpoDoContrato,
  type NoDoContrato,
} from "@/lib/contrato/nos";

import { PreviaDoContrato } from "./previa-do-contrato";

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

const campos = Object.fromEntries(
  CAMPOS_DO_CONTRATO.map((c) => [c, c === "nome" ? "Maria Exemplo" : `valor de ${c}`]),
) as Record<CampoDoContrato, string>;

const p = (texto: string): NoDoContrato => ({ type: "p", children: [{ text: texto }] });

const dados: DadosDoContrato = {
  campos,
  servicos: [[p("Assessoria para o visto.")]],
  forma,
  frases: { pix: "Frase do Pix." },
};

const modelo: CorpoDoContrato = [
  { type: "h1", children: [{ text: "Contrato" }] },
  {
    type: "p",
    children: [{ text: "Contratante: " }, { type: TIPO.campo, campo: "nome", children: [{ text: "" }] }, { text: "." }],
  },
  { type: TIPO.bloco, bloco: "servicos", children: [{ text: "" }] },
  { type: TIPO.bloco, bloco: "pagamento", prefixo: "3", children: [{ text: "" }] },
];

describe("PreviaDoContrato", () => {
  it("mostra o nome e o pagamento do contrato montado, sem selo", () => {
    render(<PreviaDoContrato corpo={montarContrato(modelo, dados)} marcarEditados />);

    expect(screen.getByText("Maria Exemplo")).toBeInTheDocument();
    expect(screen.getByText(/Pela prestação dos serviços avençados/)).toBeInTheDocument();
    expect(screen.getByText(/Frase do Pix\./)).toBeInTheDocument();
    expect(screen.queryByText("editado à mão")).not.toBeInTheDocument();
  });

  it("marca exatamente uma peça editada à mão", () => {
    const corpo = montarContrato(modelo, dados);
    const paragrafo = corpo[1] as NoDoContrato;
    const nome = paragrafo.children!.find((n) => n.type === TIPO.pecaCampo)!;
    nome.children = [{ text: "Maria Editada" }];

    render(<PreviaDoContrato corpo={corpo} marcarEditados />);

    expect(screen.getByText("Maria Editada")).toBeInTheDocument();
    expect(screen.getAllByText("editado à mão")).toHaveLength(1);
  });

  it("sem marcarEditados, a peça editada não ganha selo", () => {
    const corpo = montarContrato(modelo, dados);
    const nome = (corpo[1] as NoDoContrato).children!.find((n) => n.type === TIPO.pecaCampo)!;
    nome.children = [{ text: "Maria Editada" }];

    render(<PreviaDoContrato corpo={corpo} />);

    expect(screen.queryByText("editado à mão")).not.toBeInTheDocument();
  });

  it("marcador do modelo vira chip com o rótulo, e nó desconhecido vira parágrafo", () => {
    const { container } = render(
      <PreviaDoContrato
        corpo={[
          ...modelo,
          { type: "desconhecido", children: [{ text: "solto" }] },
        ]}
      />,
    );

    expect(screen.getByText("‹Nome›")).toBeInTheDocument();
    expect(screen.getByText("‹Pagamento›")).toBeInTheDocument();
    expect(container.querySelector('[data-slate-type="desconhecido"]')).toBeNull();
    expect(screen.getByText("solto")).toBeInTheDocument();
  });
});
