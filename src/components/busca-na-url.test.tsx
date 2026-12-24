import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A busca que mora na URL (`?q=`), usada por Contatos e Clientes.
 *
 * Buscar de novo volta para a primeira página: na página 3 de uma lista,
 * a busca nova pode ter uma página só, e a tela diria "nenhum resultado".
 */

const push = vi.fn();
let atuais = "pagina=3&view=excluidos";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/clientes",
  useSearchParams: () => new URLSearchParams(atuais),
}));

const { BuscaNaUrl } = await import("./busca-na-url");

beforeEach(() => {
  vi.useFakeTimers();
  push.mockClear();
  atuais = "pagina=3&view=excluidos";
});
afterEach(() => vi.useRealTimers());

describe("BuscaNaUrl", () => {
  it("espera a digitação parar, grava ?q= na rota atual e volta para a primeira página", () => {
    render(<BuscaNaUrl placeholder="Buscar" rotulo="Buscar clientes" />);

    fireEvent.change(screen.getByLabelText("Buscar clientes"), { target: { value: "ana" } });
    expect(push).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(350));

    expect(push).toHaveBeenCalledWith("/clientes?view=excluidos&q=ana");
  });

  it("apagar a busca tira o ?q=", () => {
    atuais = "q=ana";
    render(<BuscaNaUrl placeholder="Buscar" rotulo="Buscar clientes" />);

    fireEvent.change(screen.getByLabelText("Buscar clientes"), { target: { value: "" } });
    act(() => vi.advanceTimersByTime(350));

    expect(push).toHaveBeenCalledWith("/clientes");
  });

  it("filtro clicado durante a espera da digitação não se perde", () => {
    atuais = "";
    const { rerender } = render(<BuscaNaUrl placeholder="Buscar" rotulo="Buscar clientes" />);
    fireEvent.change(screen.getByLabelText("Buscar clientes"), { target: { value: "ana" } });
    act(() => vi.advanceTimersByTime(100));

    atuais = "status=filed";
    rerender(<BuscaNaUrl placeholder="Buscar" rotulo="Buscar clientes" />);
    act(() => vi.advanceTimersByTime(350));

    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/clientes?status=filed&q=ana");
  });

  // A URL só muda quando a navegação termina; até lá, `push` já foi chamado e
  // `useSearchParams` ainda devolve o endereço antigo.
  describe("com o servidor demorando", () => {
    const filtro = {
      chave: "status",
      rotulo: "Filtrar por status",
      opcoes: [
        { valor: "", nome: "Todos" },
        { valor: "filed", nome: "Protocolado" },
      ],
    };
    // Função: o mesmo elemento de novo não faria o React redesenhar.
    const tela = () => <BuscaNaUrl placeholder="Buscar" rotulo="Buscar" filtro={filtro} />;
    const campo = () => screen.getByLabelText<HTMLInputElement>("Buscar");
    const digitar = (value: string) => fireEvent.change(campo(), { target: { value } });
    const clicar = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    const esperar = (ms: number) => act(() => vi.advanceTimersByTime(ms));

    beforeEach(() => {
      atuais = "";
    });

    it("digitar e clicar no status leva os dois, numa navegação só", () => {
      render(tela());
      digitar("ana");
      esperar(100);
      clicar("Protocolado");
      esperar(1000);

      expect(push.mock.calls).toEqual([["/clientes?q=ana&status=filed"]]);
    });

    it("clicar no status e digitar antes de a página chegar leva os dois", () => {
      render(tela());
      clicar("Protocolado");
      digitar("ana");
      esperar(350);

      expect(push).toHaveBeenLastCalledWith("/clientes?status=filed&q=ana");
    });

    it("letras digitadas durante a navegação não somem quando ela chega", () => {
      const { rerender } = render(tela());
      digitar("mar");
      esperar(350);
      digitar("maria");
      atuais = "q=mar";
      rerender(tela());

      expect(campo().value).toBe("maria");
      esperar(350);
      expect(push).toHaveBeenLastCalledWith("/clientes?q=maria");
    });

    it("voltar no navegador ainda devolve o termo antigo ao campo", () => {
      const { rerender } = render(tela());
      digitar("ana");
      esperar(350);
      atuais = "q=ana";
      rerender(tela());
      atuais = "";
      rerender(tela());

      expect(campo().value).toBe("");
      push.mockClear();
      esperar(1000);
      expect(push).not.toHaveBeenCalled();
    });

    it("marca a opção clicada; valor desconhecido na URL marca a primeira", () => {
      atuais = "status=xyz";
      render(tela());
      const marcada = (name: string) =>
        screen.getByRole("button", { name }).getAttribute("aria-pressed");
      expect(marcada("Todos")).toBe("true");
      clicar("Protocolado");
      expect(marcada("Protocolado")).toBe("true");
      expect(marcada("Todos")).toBe("false");
    });
  });
});
