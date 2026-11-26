import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TIPO, type CorpoDoContrato } from "@/lib/contrato/nos";

const corpo: CorpoDoContrato = [
  { type: "p", children: [{ text: "Contrato" }] },
  { type: TIPO.bloco, bloco: "pagamento", prefixo: "3", children: [{ text: "" }] },
];

vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/features/settings/contrato", () => ({
  lerModeloDoContrato: vi.fn(async () => ({
    modelo: {
      corpo,
      assinante: { nome: "Fulano", cargo: "Diretor", email: "fulano@exemplo.com" },
      frases: {},
      versao: "v1",
    },
    vistos: [],
    error: null,
  })),
  salvarModeloDoContrato: vi.fn(),
  SEM_INTERNET: "Configurações → Contrato precisa de internet.",
}));
// O Plate só existe no navegador de verdade; aqui basta um marcador.
vi.mock("@/components/contrato/editor-do-contrato", () => ({
  EditorDoContrato: () => <div>editor do modelo</div>,
}));

const { SecaoDoContrato } = await import("./secao-do-contrato");

describe("SecaoDoContrato", () => {
  it("Ver exemplo mostra os três exemplos e, no primeiro, o valor por extenso", async () => {
    render(<SecaoDoContrato organizationId="o1" daGestao />);

    fireEvent.click(await screen.findByRole("button", { name: "Ver exemplo" }));

    expect(screen.getByRole("tab", { name: "Só Pix parcelado, de dólar convertido" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Dólar à vista por transferência e reais no cartão" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Só reais em boletos" })).toBeInTheDocument();
    expect(await screen.findAllByText(/seis mil dólares/)).not.toHaveLength(0);
  });

  it("quem não é da gestão não tem Salvar", async () => {
    render(<SecaoDoContrato organizationId="o1" daGestao={false} />);

    await screen.findByRole("button", { name: "Ver exemplo" });
    expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
  });

  it("da gestão tem Salvar", async () => {
    render(<SecaoDoContrato organizationId="o1" daGestao />);

    expect(await screen.findByRole("button", { name: "Salvar" })).toBeInTheDocument();
  });

  it("sem internet, diz que precisa de internet", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(<SecaoDoContrato organizationId="o1" daGestao />);

    expect(screen.getByText("Configurações → Contrato precisa de internet.")).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});
