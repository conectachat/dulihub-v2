import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { Tables } from "@/lib/supabase/database.types";

vi.mock("@/features/settings/escritas-locais", () => ({
  salvarTextoDoContrato: vi.fn(),
}));

const { TextoDoContrato } = await import("./texto-do-contrato");

function visto(contract_text: unknown): Tables<"visa_types"> {
  return {
    id: "v1",
    name: "EB-1A",
    contract_text,
  } as unknown as Tables<"visa_types">;
}

describe("TextoDoContrato", () => {
  it("sem texto, mostra o estado vazio e o botão de editar", () => {
    render(<TextoDoContrato visto={visto(null)} />);

    expect(screen.getByText("Sem texto do contrato")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Editar texto/ })).toBeInTheDocument();
  });

  it("com texto, mostra a prévia", () => {
    render(
      <TextoDoContrato
        visto={visto([{ type: "p", children: [{ text: "Assessoria para o visto EB-1A." }] }])}
      />,
    );

    expect(screen.getByText("Assessoria para o visto EB-1A.")).toBeInTheDocument();
    expect(screen.queryByText("Sem texto do contrato")).not.toBeInTheDocument();
  });
});
