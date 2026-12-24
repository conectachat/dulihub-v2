import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A tela Projetos com busca e filtro de status na URL (PRO-6). A regra do
 * filtro tem teste próprio (`features/projects/regras.test.ts`); aqui se prova
 * o que a pessoa lê e os status oferecidos.
 */

const listarProcessos = vi.fn();
vi.mock("@/features/projects/queries", () => ({ listarProcessos }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/projetos",
  useSearchParams: () => new URLSearchParams(),
}));

const { default: ProjetosPage } = await import("./page");

const processo = (id: string, title: string, nome: string, status: string) => ({
  id,
  title,
  status,
  person: { id: `p${id}`, full_name: nome },
  visto: { name: "EB-2 NIW" },
  progresso: { concluidas: 0, total: 0, percentual: null },
  proximoPrazo: null,
});

const abrir = async (params: Record<string, string> = {}) =>
  render(await ProjetosPage({ searchParams: Promise.resolve(params) }));

beforeEach(() => {
  listarProcessos.mockResolvedValue({
    processos: [
      processo("1", "Processo do José", "José Souza", "active"),
      processo("2", "Processo da Maria", "Maria Silva", "filed"),
    ],
    error: null,
  });
});

describe("ProjetosPage", () => {
  it("sem filtro mostra todos, com o total e Todos marcado", async () => {
    await abrir();
    expect(screen.getByText("2 processos")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Todos" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("filtra pela URL e oferece os cinco status", async () => {
    await abrir({ q: "maria", status: "filed" });
    expect(screen.getByText("1 processo")).toBeTruthy();
    expect(screen.queryByText("Processo do José")).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Todos",
      "Em andamento",
      "Protocolado",
      "Aprovado",
      "Negado",
      "Encerrado",
    ]);
  });

  it("nada encontrado oferece limpar os filtros, sem dizer que não há processo", async () => {
    await abrir({ q: "xyz" });
    expect(screen.getByText("Nenhum processo encontrado.")).toBeTruthy();
    expect(screen.queryByText("Nenhum processo ainda.")).toBeNull();
    expect(screen.getByRole("link", { name: "Limpar filtros" }).getAttribute("href")).toBe("/projetos");
  });

  it("sem processo nenhum, a tela vazia de sempre, sem filtros", async () => {
    listarProcessos.mockResolvedValue({ processos: [], error: null });
    await abrir();
    expect(screen.getByText("Nenhum processo ainda.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Todos" })).toBeNull();
  });
});
