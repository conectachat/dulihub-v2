import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AtualizarEnquantoEspera, INTERVALO_DA_ESPERA_MS } from "./atualizar-enquanto-espera";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

/**
 * 24/dez: a ficha do cliente chegou ao banco e o perfil, aberto desde antes,
 * seguiu dizendo "Aguardando o cliente" até alguém recarregar a página.
 */

let visivel: DocumentVisibilityState = "visible";
let online = true;

beforeEach(() => {
  vi.useFakeTimers();
  refresh.mockClear();
  visivel = "visible";
  online = true;
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visivel);
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

const passar = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("AtualizarEnquantoEspera", () => {
  it("relê a página de tempos em tempos", () => {
    render(<AtualizarEnquantoEspera />);
    expect(refresh).not.toHaveBeenCalled();
    passar(INTERVALO_DA_ESPERA_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("relê ao voltar para a aba, uma vez só mesmo com os dois eventos", () => {
    render(<AtualizarEnquantoEspera />);
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("não relê com a aba escondida nem sem internet", () => {
    render(<AtualizarEnquantoEspera />);
    visivel = "hidden";
    passar(INTERVALO_DA_ESPERA_MS);
    visivel = "visible";
    online = false;
    passar(INTERVALO_DA_ESPERA_MS);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("espera o diálogo aberto fechar, para não trocar o formulário no meio", () => {
    render(<AtualizarEnquantoEspera />);
    const dialogo = document.createElement("div");
    dialogo.setAttribute("role", "dialog");
    document.body.append(dialogo);
    passar(INTERVALO_DA_ESPERA_MS);
    expect(refresh).not.toHaveBeenCalled();
    dialogo.remove();
    passar(INTERVALO_DA_ESPERA_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("para quando sai da tela", () => {
    const { unmount } = render(<AtualizarEnquantoEspera />);
    unmount();
    passar(INTERVALO_DA_ESPERA_MS);
    window.dispatchEvent(new Event("focus"));
    expect(refresh).not.toHaveBeenCalled();
  });
});
