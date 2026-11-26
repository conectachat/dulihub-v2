import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { VersaoDoContrato } from "@/features/contratos/queries";
import type { ActionState } from "@/lib/action-state";
import { pecaDeCampo, type CorpoDoContrato } from "@/lib/contrato/nos";

/**
 * A página do contrato: a prévia com a data do envio de hoje, Editar (o
 * corpo gravado, com a versão lida), Gerar de novo (com o aviso do que foi
 * editado à mão) e Baixar Word. Quem decide é o banco (0072).
 */

type Acao = (anterior: ActionState, dados: FormData) => Promise<ActionState>;

const acoes = vi.hoisted(() => ({
  salvarContrato: vi.fn<Acao>(async () => ({ error: null, ok: true, token: "s" })),
  gerarDeNovo: vi.fn<Acao>(async () => ({ error: null, ok: true, token: "g" })),
}));
vi.mock("@/features/contratos/actions", () => acoes);

// O Plate de verdade é testado em `editor-do-contrato.test.tsx`; aqui basta o
// que entra (o corpo gravado) e o que sai (`aoMudar`).
vi.mock("@/components/contrato/editor-do-contrato", () => ({
  EditorDoContrato: ({
    valorInicial,
    aoMudar,
    modo,
  }: {
    valorInicial: CorpoDoContrato;
    aoMudar: (v: CorpoDoContrato) => void;
    modo: string;
  }) => (
    <div data-testid="editor" data-modo={modo}>
      <pre>{JSON.stringify(valorInicial)}</pre>
      <button type="button" onClick={() => aoMudar([{ type: "p", children: [{ text: "Texto novo" }] }])}>
        digitar
      </button>
    </div>
  ),
}));

const { ContratoDoNegocio } = await import("./contrato-do-negocio");

const NEGOCIO = "11111111-1111-4111-8111-111111111111";

const CORPO: CorpoDoContrato = [
  {
    type: "p",
    children: [{ text: "Vale até " }, pecaDeCampo("valido_ate", "10/11/2026"), { text: "." }],
  },
  {
    type: "p",
    children: [{ text: "São Paulo, " }, pecaDeCampo("data_do_contrato", "3 de novembro de 2026"), { text: "." }],
  },
];

const VERSAO: VersaoDoContrato = {
  id: "44444444-4444-4444-8444-444444444444",
  number: 1,
  status: "rascunho",
  body: CORPO,
  updated_at: "2026-11-26T10:00:00.123456+00:00",
  created_at: "2026-11-26T09:00:00+00:00",
};

function desenhar(props: Partial<Parameters<typeof ContratoDoNegocio>[0]> = {}) {
  return render(
    <ContratoDoNegocio
      negocioId={NEGOCIO}
      versao={VERSAO}
      validoAte="18/11/2026"
      dataDoContrato="26 de novembro de 2026"
      podeEditar
      editadas={[]}
      {...props}
    />,
  );
}

beforeEach(() => {
  acoes.salvarContrato.mockClear();
  acoes.gerarDeNovo.mockClear();
});

describe("ContratoDoNegocio", () => {
  it("diz até quando vale se for enviado hoje, e a prévia já mostra as datas de hoje", () => {
    desenhar();

    expect(screen.getByText("Se for enviado hoje, vale até 18/11/2026.")).toBeInTheDocument();
    expect(screen.getByText("18/11/2026")).toBeInTheDocument();
    expect(screen.getByText("26 de novembro de 2026")).toBeInTheDocument();
    expect(screen.queryByText("10/11/2026")).not.toBeInTheDocument();
  });

  it("a peça editada à mão ganha o selo, e a data do dia não a sobrescreve", () => {
    const editada = pecaDeCampo("valido_ate", "10/11/2026");
    editada.children = [{ text: "30/11/2026" }];
    desenhar({ versao: { ...VERSAO, body: [{ type: "p", children: [{ text: "Vale até " }, editada, { text: "." }] }] } });

    expect(screen.getByText("30/11/2026")).toBeInTheDocument();
    expect(screen.getByText("editado à mão")).toBeInTheDocument();
  });

  it("Baixar Word aponta para a rota da versão", () => {
    desenhar();

    expect(screen.getByRole("link", { name: /Baixar Word/ })).toHaveAttribute(
      "href",
      `/api/contratos/${VERSAO.id}/word`,
    );
  });

  it("Editar troca a prévia pelo editor do corpo gravado, com Salvar e Cancelar", () => {
    desenhar();

    fireEvent.click(screen.getByRole("button", { name: /Editar/ }));

    const editor = screen.getByTestId("editor");
    expect(editor).toHaveAttribute("data-modo", "versao");
    // O corpo gravado, sem a data de hoje: quem grava não é a prévia.
    expect(editor).toHaveTextContent("10/11/2026");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Gerar de novo/ })).not.toBeInTheDocument();
  });

  it("Salvar manda a versão, a versão lida e o corpo editado, e volta para a prévia", async () => {
    desenhar();

    fireEvent.click(screen.getByRole("button", { name: /Editar/ }));
    fireEvent.click(screen.getByRole("button", { name: "digitar" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(acoes.salvarContrato).toHaveBeenCalledTimes(1));
    const dados = acoes.salvarContrato.mock.calls[0][1];
    expect(dados.get("versao")).toBe(VERSAO.id);
    expect(dados.get("versao_lida")).toBe(VERSAO.updated_at);
    expect(JSON.parse(String(dados.get("corpo")))).toEqual([
      { type: "p", children: [{ text: "Texto novo" }] },
    ]);
    await waitFor(() => expect(screen.queryByTestId("editor")).not.toBeInTheDocument());
  });

  it("Salvar sem mexer manda o corpo gravado", async () => {
    desenhar();

    fireEvent.click(screen.getByRole("button", { name: /Editar/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(acoes.salvarContrato).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(acoes.salvarContrato.mock.calls[0][1].get("corpo")))).toEqual(CORPO);
  });

  it("a recusa do Salvar fica na tela, com o editor aberto", async () => {
    acoes.salvarContrato.mockResolvedValueOnce({
      error: "O contrato mudou enquanto você olhava. Atualize a página.",
      ok: false,
      token: "e",
    });
    desenhar();

    fireEvent.click(screen.getByRole("button", { name: /Editar/ }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    expect(
      await screen.findByText("O contrato mudou enquanto você olhava. Atualize a página."),
    ).toBeInTheDocument();
    expect(screen.getByTestId("editor")).toBeInTheDocument();
  });

  it("Cancelar volta para a prévia sem gravar", () => {
    desenhar();

    fireEvent.click(screen.getByRole("button", { name: /Editar/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByTestId("editor")).not.toBeInTheDocument();
    expect(screen.getByText("18/11/2026")).toBeInTheDocument();
    expect(acoes.salvarContrato).not.toHaveBeenCalled();
  });

  it("Gerar de novo avisa o que foi editado à mão", () => {
    desenhar({ editadas: ["CPF"] });

    fireEvent.click(screen.getByRole("button", { name: /Gerar de novo/ }));

    expect(
      within(screen.getByRole("dialog")).getByText("Gerar de novo substitui o que foi editado à mão em: CPF."),
    ).toBeInTheDocument();
  });

  it("Gerar de novo junta a lista em português", () => {
    desenhar({ editadas: ["Nome", "CPF", "Pagamento"] });

    fireEvent.click(screen.getByRole("button", { name: /Gerar de novo/ }));

    expect(
      screen.getByText("Gerar de novo substitui o que foi editado à mão em: Nome, CPF e Pagamento."),
    ).toBeInTheDocument();
  });

  it("Gerar de novo sem nada editado não avisa, e manda o negócio, a versão e a versão lida", async () => {
    desenhar();

    fireEvent.click(screen.getByRole("button", { name: /Gerar de novo/ }));
    const dialogo = screen.getByRole("dialog");
    expect(within(dialogo).queryByText(/editado à mão/)).not.toBeInTheDocument();

    fireEvent.click(within(dialogo).getByRole("button", { name: "Gerar de novo" }));

    await waitFor(() => expect(acoes.gerarDeNovo).toHaveBeenCalledTimes(1));
    const dados = acoes.gerarDeNovo.mock.calls[0][1];
    expect(dados.get("negocio")).toBe(NEGOCIO);
    expect(dados.get("versao")).toBe(VERSAO.id);
    expect(dados.get("versao_lida")).toBe(VERSAO.updated_at);
  });

  it("sem podeEditar, só a prévia e o Word", () => {
    desenhar({ podeEditar: false, editadas: ["CPF"] });

    expect(screen.queryByRole("button", { name: /Editar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Gerar de novo/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Baixar Word/ })).toBeInTheDocument();
    expect(screen.getByText("18/11/2026")).toBeInTheDocument();
  });
});
