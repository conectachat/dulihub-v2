import "fake-indexeddb/auto";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { BancoDaFila } from "@/lib/local/banco-da-fila";
import type { ItemDaFila } from "@/lib/local/fila";

/**
 * A bandeja: o que este aparelho gravou e o servidor ainda não tem.
 *
 * Ela existe por uma escolha do Renato (21/set): **guardar e perguntar**.
 * Recusa não desfaz nada sozinha — o que ele fez continua visível, com o
 * motivo, e quem decide é ele. Descartar é explícito, e é a única forma de o
 * trabalho dele desaparecer da tela.
 */

const USUARIO = "11111111-1111-4111-8111-111111111111";

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: USUARIO } } } }) },
  }),
}));

const sincronizarAgora = vi.fn();
vi.mock("@/lib/local/sincronizador", async (original) => ({
  ...(await original<typeof import("@/lib/local/sincronizador")>()),
  sincronizarAgora,
}));

// O IndexedDB de mentira, dentro do jsdom, devolve os bytes como objeto comum.
vi.mock("@/lib/local/texto-das-observacoes", async (original) => {
  const { textoDosPedacos } =
    await original<typeof import("@/lib/local/texto-das-observacoes")>();
  return {
    textoDosPedacos: (pedacos: Uint8Array[]) =>
      textoDosPedacos(pedacos.map((p) => Uint8Array.from(Object.values(p)))),
  };
});

const { Bandeja } = await import("./bandeja");

let fila: BancoDaFila;

function item(extra: Partial<ItemDaFila>): ItemDaFila {
  return {
    id: "i1",
    alvo: "t1",
    depende: [],
    passos: [{ tipo: "update", tabela: "tags", id: "t1", patch: { name: "x" } }],
    rotulo: "Alterar a tag EB-1A",
    criada_em: "2026-09-21T10:00:00Z",
    estado: "pendente",
    enviada_em: null,
    motivo: null,
    ...extra,
  };
}

beforeEach(async () => {
  sincronizarAgora.mockClear();
  fila = new BancoDaFila(USUARIO);
  await fila.open();
});

afterEach(async () => {
  fila.close();
  await BancoDaFila.delete(`dulihub-fila-${USUARIO}`);
});

describe("bandeja de sincronização", () => {
  it("fila vazia diz que está tudo no servidor", async () => {
    render(<Bandeja userId={USUARIO} />);

    expect(await screen.findByText(/Tudo salvo no servidor/i)).toBeTruthy();
  });

  it("o que já subiu e só espera a leitura conta como salvo no servidor", async () => {
    await fila.fila.put(item({ estado: "enviada", enviada_em: "2026-09-21T10:00:01Z" }));
    render(<Bandeja userId={USUARIO} />);

    expect(
      await screen.findByText("Tudo salvo no servidor. Nada esperando neste aparelho."),
    ).toBeTruthy();
  });

  it("mostra o que está esperando, com o que é", async () => {
    await fila.fila.put(item({}));
    render(<Bandeja userId={USUARIO} />);

    expect(await screen.findByText("Alterar a tag EB-1A")).toBeTruthy();
  });

  it("recusada aparece com o motivo, não só com um aviso", async () => {
    await fila.fila.put(
      item({ estado: "conflito", motivo: "Você não tem permissão para isto." }),
    );
    render(<Bandeja userId={USUARIO} />);

    expect(await screen.findByText(/não tem permissão/i)).toBeTruthy();
  });

  it("tentar de novo devolve o item à fila e pede sincronia", async () => {
    await fila.fila.put(item({ estado: "conflito", motivo: "Sem permissão." }));
    render(<Bandeja userId={USUARIO} />);

    fireEvent.click(await screen.findByRole("button", { name: /tentar de novo/i }));

    await waitFor(async () => {
      expect((await fila.fila.get("i1"))?.estado).toBe("pendente");
    });
    expect((await fila.fila.get("i1"))?.motivo).toBeNull();
    expect(sincronizarAgora).toHaveBeenCalledWith(USUARIO);
  });

  it("descartar tira o item, e só depois de confirmar", async () => {
    await fila.fila.put(item({ estado: "conflito", motivo: "Sem permissão." }));
    render(<Bandeja userId={USUARIO} />);

    fireEvent.click(await screen.findByRole("button", { name: /descartar/i }));
    // Ainda não: descartar é perder o que a pessoa escreveu.
    expect(await fila.fila.get("i1")).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: /descartar a alteração/i }));

    await waitFor(async () => expect(await fila.fila.get("i1")).toBeUndefined());
  });

  describe("texto das Observações", () => {
    const guardar = async (recusada?: string) => {
      const doc = new Y.Doc();
      const pedacos: Uint8Array[] = [];
      doc.on("update", (u: Uint8Array) => pedacos.push(u));
      doc.getText("t").insert(0, "Ligar ");
      doc.getText("t").insert(6, "amanhã");
      await fila.observacoes.bulkAdd(
        pedacos.map((update) => ({
          page_id: "p1",
          organization_id: "o1",
          update,
          criada_em: "2026-12-24T10:00:00Z",
          recusada,
        })),
      );
    };

    it("esperando a rede, a bandeja não diz que está tudo salvo", async () => {
      await guardar();
      render(<Bandeja userId={USUARIO} />);
      expect(await screen.findByText("Texto das Observações de um processo")).toBeTruthy();
      expect(screen.queryByText(/Tudo salvo/)).toBeNull();
    });

    it("recusado, mostra o motivo e o texto inteiro para copiar", async () => {
      await guardar("Este processo não existe mais.");
      render(<Bandeja userId={USUARIO} />);
      expect(await screen.findByText("Este processo não existe mais.")).toBeTruthy();
      expect(await screen.findByText("Ligar amanhã")).toBeTruthy();
      expect(screen.getByRole("button", { name: /copiar/i })).toBeTruthy();
    });

    it("tentar de novo tira a recusa e pede sincronia", async () => {
      await guardar("Sem acesso.");
      render(<Bandeja userId={USUARIO} />);
      fireEvent.click(await screen.findByRole("button", { name: /tentar de novo/i }));
      await waitFor(() => expect(sincronizarAgora).toHaveBeenCalledWith(USUARIO));
      expect((await fila.observacoes.toArray()).some((o) => o.recusada)).toBe(false);
    });

    it("descartar só depois de confirmar", async () => {
      await guardar("Sem acesso.");
      render(<Bandeja userId={USUARIO} />);
      fireEvent.click(await screen.findByRole("button", { name: /descartar/i }));
      expect(await fila.observacoes.count()).toBe(2);
      fireEvent.click(await screen.findByRole("button", { name: /descartar o texto/i }));
      await waitFor(async () => expect(await fila.observacoes.count()).toBe(0));
    });
  });
});
