import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { VersaoDoContrato } from "@/features/contratos/queries";

/**
 * O cartão "Contrato" do lead: o que aparece sem versão (o que falta, ou o
 * botão), sem permissão, e com a versão já gerada. Quem decide é o banco.
 */

vi.mock("@/features/contratos/actions", () => ({
  gerarContrato: vi.fn(async () => ({ error: null, ok: true, token: "t" })),
}));

const { ContratoCartao } = await import("./contrato-cartao");

const NEGOCIO = "11111111-1111-4111-8111-111111111111";

const VERSAO: VersaoDoContrato = {
  id: "44444444-4444-4444-8444-444444444444",
  number: 2,
  status: "rascunho",
  body: [],
  updated_at: "2026-11-26T10:00:00.123456+00:00",
  created_at: "2026-11-26T13:30:00+00:00",
};

describe("ContratoCartao", () => {
  it("sem versão e com algo faltando: diz o que falta e não oferece gerar", () => {
    render(
      <ContratoCartao
        negocioId={NEGOCIO}
        versao={null}
        falta="Falta a ficha de cadastro do cliente."
        podeMexer
        aberto
      />,
    );

    expect(screen.getByText("Para gerar o contrato: Falta a ficha de cadastro do cliente.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Gerar contrato" })).toBeNull();
  });

  it("sem versão e sem falta: o botão Gerar contrato", () => {
    render(<ContratoCartao negocioId={NEGOCIO} versao={null} falta={null} podeMexer aberto />);

    expect(screen.getByRole("button", { name: "Gerar contrato" })).toBeTruthy();
  });

  it("sem permissão: a frase da regra, sem botão", () => {
    render(<ContratoCartao negocioId={NEGOCIO} versao={null} falta={null} podeMexer={false} aberto />);

    expect(screen.getByText("Só o dono do negócio ou a gestão mexem no contrato.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Gerar contrato" })).toBeNull();
  });

  it("negócio encerrado, sem versão: só leitura, sem botão", () => {
    render(
      <ContratoCartao
        negocioId={NEGOCIO}
        versao={null}
        falta="O negócio está encerrado; reabra para mexer no contrato."
        podeMexer
        aberto={false}
      />,
    );

    expect(screen.queryByRole("button", { name: "Gerar contrato" })).toBeNull();
  });

  it("com versão: o selo, Abrir contrato e Baixar Word", () => {
    render(<ContratoCartao negocioId={NEGOCIO} versao={VERSAO} falta={null} podeMexer aberto />);

    expect(screen.getByText(/Contrato em rascunho — versão 2, gerado em 26\/11\/2026/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Abrir contrato" }).getAttribute("href")).toBe(
      `/crm/${NEGOCIO}/contrato`,
    );
    expect(screen.getByRole("link", { name: "Baixar Word" }).getAttribute("href")).toBe(
      `/api/contratos/${VERSAO.id}/word`,
    );
  });

  it("com versão, quem não pode mexer ainda vê e baixa", () => {
    render(<ContratoCartao negocioId={NEGOCIO} versao={VERSAO} falta={null} podeMexer={false} aberto />);

    expect(screen.getByRole("link", { name: "Abrir contrato" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Baixar Word" })).toBeTruthy();
  });
});

describe("ContratoCartao com problema de leitura", () => {
  it("mostra o problema dentro do cartão, sem botão", () => {
    render(
      <ContratoCartao
        negocioId={NEGOCIO}
        versao={null}
        falta={null}
        problema="Sem conexão com o servidor. Tente de novo."
        podeMexer
        aberto
      />,
    );

    expect(
      screen.getByText("Não foi possível preparar o contrato: Sem conexão com o servidor. Tente de novo."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Gerar contrato" })).toBeNull();
  });
});
