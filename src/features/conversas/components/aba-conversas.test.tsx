import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { gravou, type ActionState } from "@/lib/action-state";

import type { Mensagem } from "../regras";

/**
 * A aba Conversas (T3): o que a tela diz e quando "Enviar" trava.
 *
 * Dados por props e ações falsas — o banco e o serviço não entram aqui. O
 * foco da revisão, item 5: sem rede, enviar fica desabilitado com a frase;
 * com o Claude desligado, o envio continua e a mensagem fica na fila.
 */

const substituir = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: substituir, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams("aba=conversas"),
}));

const { AbaConversas } = await import("./aba-conversas");

const AGORA = "2026-12-22T12:00:00.000Z";
const HA_10_S = "2026-12-22T11:59:50.000Z";
const HA_2_MIN = "2026-12-22T11:58:00.000Z";

const CONVERSA = {
  id: "c0000000-0000-4000-8000-000000000001",
  title: "quais evidências temos?",
  client_folder: "Fulano de Tal",
  updated_at: HA_10_S,
};

function mensagem(parcial: Partial<Mensagem>): Mensagem {
  return {
    id: crypto.randomUUID(),
    role: "user",
    text: "quais evidências temos?",
    status: "done",
    error: null,
    created_at: HA_10_S,
    ...parcial,
  };
}

const acaoFalsa = async (): Promise<ActionState> => gravou();

function desenhar({
  conversas = [CONVERSA],
  mensagens = [mensagem({})],
  ultimoSinal = HA_10_S,
}: {
  conversas?: (typeof CONVERSA)[];
  mensagens?: Mensagem[];
  ultimoSinal?: string | null;
} = {}) {
  return render(
    <AbaConversas
      projetoId="p0000000-0000-4000-8000-000000000001"
      conversas={conversas}
      selecionada={null}
      mensagens={conversas.length ? mensagens : []}
      ultimoSinal={ultimoSinal}
      agora={AGORA}
      criarConversa={acaoFalsa}
      enviarMensagem={acaoFalsa}
      mudarPastaDaConversa={acaoFalsa}
      reler={async () => null}
    />,
  );
}

const enviar = () => screen.getByRole("button", { name: "Enviar" });

function ficarSemRede(semRede: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => !semRede });
}

beforeEach(() => ficarSemRede(false));
afterEach(() => ficarSemRede(false));

describe("AbaConversas", () => {
  it("com sinal recente, diz que o Claude está ligado", () => {
    desenhar();
    expect(screen.getByText("Claude ligado")).toBeInTheDocument();
    expect(enviar()).toBeEnabled();
  });

  it("sinal de 2 min atrás: diz que está desligado, e Enviar continua habilitado", () => {
    desenhar({ ultimoSinal: HA_2_MIN });
    expect(
      screen.getByText(
        "Claude desligado — a mensagem fica guardada e será respondida quando ele voltar.",
      ),
    ).toBeInTheDocument();
    expect(enviar()).toBeEnabled();
  });

  it("pergunta na fila: “Na fila…” e Enviar desabilitado", () => {
    desenhar({ mensagens: [mensagem({ status: "pending" })] });
    expect(screen.getByText("Na fila…")).toBeInTheDocument();
    expect(enviar()).toBeDisabled();
  });

  it("resposta em andamento: “Respondendo…” e Enviar desabilitado", () => {
    desenhar({
      mensagens: [
        mensagem({ status: "done" }),
        mensagem({ role: "assistant", text: "Lendo a pasta", status: "running" }),
      ],
    });
    expect(screen.getByText("Respondendo…")).toBeInTheDocument();
    expect(screen.getByText("Lendo a pasta")).toBeInTheDocument();
    expect(enviar()).toBeDisabled();
  });

  it("mensagem com erro mostra o erro dentro dela", () => {
    desenhar({
      mensagens: [
        mensagem({}),
        mensagem({
          role: "assistant",
          text: "",
          status: "error",
          error: "Resposta interrompida — envie de novo.",
        }),
      ],
    });
    const erro = screen.getByText("Resposta interrompida — envie de novo.");
    expect(erro.closest("[data-mensagem]")).toHaveAttribute("data-mensagem", "assistant");
    expect(enviar()).toBeEnabled();
  });

  it("sem rede: Enviar desabilitado e “Conversas precisam de internet.”", () => {
    ficarSemRede(true);
    desenhar();
    expect(screen.getByText("Conversas precisam de internet.")).toBeInTheDocument();
    expect(enviar()).toBeDisabled();
  });

  it("a rede voltar destrava o Enviar, sem recarregar", () => {
    ficarSemRede(true);
    desenhar();
    expect(enviar()).toBeDisabled();

    ficarSemRede(false);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByText("Conversas precisam de internet.")).toBeNull();
    expect(enviar()).toBeEnabled();
  });

  it("“+ Nova conversa” abre o diálogo com a pasta da conversa mais recente", async () => {
    desenhar({
      conversas: [CONVERSA, { ...CONVERSA, id: crypto.randomUUID(), client_folder: "Outro" }],
    });
    fireEvent.click(screen.getByRole("button", { name: "+ Nova conversa" }));
    const pasta = await screen.findByLabelText("Nome da pasta do cliente");
    expect(pasta).toHaveValue("Fulano de Tal");
  });

  it("sem conversas: estado vazio, e o botão de criar continua lá", () => {
    desenhar({ conversas: [] });
    expect(screen.getByText("Nenhuma conversa neste processo.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+ Nova conversa" })).toBeInTheDocument();
  });

  it("enquanto responde, relê a conversa a cada segundo e para quando termina", async () => {
    vi.useFakeTimers();
    try {
      const pronta = [
        mensagem({}),
        mensagem({ role: "assistant", text: "Pronto.", status: "done" }),
      ];
      const reler = vi.fn(async () => pronta);
      render(
        <AbaConversas
          projetoId="p0000000-0000-4000-8000-000000000001"
          conversas={[CONVERSA]}
          selecionada={null}
          mensagens={[mensagem({ status: "pending" })]}
          ultimoSinal={HA_10_S}
          agora={AGORA}
          criarConversa={acaoFalsa}
          enviarMensagem={acaoFalsa}
          mudarPastaDaConversa={acaoFalsa}
          reler={reler}
        />,
      );
      expect(reler).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(reler).toHaveBeenCalledWith(CONVERSA.id);
      expect(screen.getByText("Pronto.")).toBeInTheDocument();
      expect(enviar()).toBeEnabled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
      });
      expect(reler).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
