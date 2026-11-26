import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { pecaDeCampo, TIPO, type CorpoDoContrato } from "@/lib/contrato/nos";

import EditorDoContratoPlate from "./editor-do-contrato-plate";

const modelo: CorpoDoContrato = [
  { type: "h1", children: [{ text: "Contrato" }] },
  {
    type: "p",
    children: [{ text: "Contratante: " }, { type: TIPO.campo, campo: "nome", children: [{ text: "" }] }, { text: "." }],
  },
  { type: TIPO.bloco, bloco: "pagamento", prefixo: "3", children: [{ text: "" }] },
  {
    type: "table",
    children: [
      { type: "tr", children: [{ type: "td", children: [{ type: "p", children: [{ text: "célula" }] }] }] },
    ],
  },
];

describe("EditorDoContratoPlate", () => {
  it("no modo modelo, desenha os marcadores e as ações de inserir e importar", () => {
    render(<EditorDoContratoPlate valorInicial={modelo} aoMudar={() => {}} modo="modelo" />);

    expect(screen.getByText("‹Nome›")).toBeInTheDocument();
    expect(screen.getByText("‹Pagamento›")).toBeInTheDocument();
    expect(screen.getByText("célula")).toBeInTheDocument();
    expect(screen.getByText("Inserir campo")).toBeInTheDocument();
    expect(screen.getByText("Inserir bloco")).toBeInTheDocument();
    expect(screen.getByText("Importar do Word")).toBeInTheDocument();
  });

  it("o Cláusula nº do pagamento grava o prefixo", async () => {
    const aoMudar = vi.fn();
    render(<EditorDoContratoPlate valorInicial={modelo} aoMudar={aoMudar} modo="modelo" />);

    const campo = screen.getByLabelText("Cláusula nº");
    expect(campo).toHaveValue("3");
    fireEvent.change(campo, { target: { value: "4" } });

    await waitFor(() => {
      const ultimo = aoMudar.mock.calls.at(-1)?.[0] as CorpoDoContrato | undefined;
      expect(ultimo?.find((n) => n.type === TIPO.bloco)).toMatchObject({ prefixo: "4" });
    });
    expect(campo).toHaveValue("4");
  });

  it("no modo texto, só a barra de texto, e a peça aparece", () => {
    render(
      <EditorDoContratoPlate
        valorInicial={[{ type: "p", children: [{ text: "Nome: " }, pecaDeCampo("nome", "Maria Exemplo"), { text: "" }] }]}
        aoMudar={() => {}}
        modo="texto"
      />,
    );

    expect(screen.getByText("Maria Exemplo")).toBeInTheDocument();
    expect(screen.queryByText("Inserir campo")).not.toBeInTheDocument();
    expect(screen.queryByText("Importar do Word")).not.toBeInTheDocument();
  });
});
