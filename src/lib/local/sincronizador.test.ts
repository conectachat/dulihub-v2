import "fake-indexeddb/auto";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { ItemDaFila } from "./fila";

/**
 * Pedido de sincronia no meio de outra não se perde (G7 da revisão de
 * novembro).
 *
 * Uma sincronia por vez — duas disputariam a marca d'água. Mas quem pedia
 * enquanto uma rodava era simplesmente ignorado: o segundo clique de
 * reordenar entrava na fila e esperava o próximo gatilho (foco, rede, um
 * minuto), parecendo perdido.
 */

let liberar: () => void = () => {};
const drenar = vi.fn(
  () =>
    new Promise((resolve) => {
      liberar = () => resolve({ subiram: 0, conflitos: 0, parou: null });
    }),
);

vi.mock("./fila", async (original) => ({
  ...(await original<typeof import("./fila")>()),
  drenar: (...args: unknown[]) => drenar(...(args as [])),
}));
const LEU = { error: null as string | null, em: "2026-11-06T12:00:00Z", tabelas: {} };
const sincronizar = vi.fn(async () => LEU);
vi.mock("./espelho", () => ({ sincronizar: () => sincronizar() }));

const observacoesQueSubiram: unknown[] = [];
let sessao: { user: { id: string } } | null = { user: { id: "u1" } };
let erroDaSessao: { name: string; message: string } | null = null;
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: sessao }, error: erroDaSessao }) },
    from: () => ({
      insert: async (linhas: unknown[]) => {
        observacoesQueSubiram.push(...linhas);
        return { error: null };
      },
    }),
  }),
}));
vi.mock("./transporte-da-fila", () => ({ transporteDaFila: () => ({}) }));
vi.mock("./transporte-supabase", () => ({ transporteSupabase: () => ({}) }));
const definirEstado = vi.fn();
vi.mock("./estado", () => ({
  aplicarResultado: vi.fn(),
  definirEstado: (m: unknown) => definirEstado(m),
  estadoAtual: () => ({}),
}));

const { sincronizarAgora, fecharBancos, filaDoUsuario } = await import("./sincronizador");

afterEach(() => {
  fecharBancos();
  drenar.mockClear();
  sincronizar.mockClear();
  definirEstado.mockClear();
  sessao = { user: { id: "u1" } };
  erroDaSessao = null;
});

describe("sincronizarAgora", () => {
  it("pedido durante uma rodada gera mais uma rodada ao terminar", async () => {
    const primeira = sincronizarAgora("u1");
    await vi.waitFor(() => expect(drenar).toHaveBeenCalledTimes(1));

    const segunda = sincronizarAgora("u1");
    liberar();
    await vi.waitFor(() => expect(drenar).toHaveBeenCalledTimes(2));
    liberar();

    await Promise.all([primeira, segunda]);
    expect(drenar).toHaveBeenCalledTimes(2);
  });

  it("sem pedido no meio, uma rodada só", async () => {
    const rodada = sincronizarAgora("u1");
    await vi.waitFor(() => expect(drenar).toHaveBeenCalledTimes(1));
    liberar();
    await rodada;
    expect(drenar).toHaveBeenCalledTimes(1);
  });

  it("sobe o texto das Observações que ficou no aparelho, com a página fechada", async () => {
    const banco = filaDoUsuario("u1");
    await banco.observacoes.add({
      page_id: "p",
      organization_id: "o",
      update: new Uint8Array([1]),
      criada_em: "2026-12-24T10:00:00Z",
    });
    const rodada = sincronizarAgora("u1");
    await vi.waitFor(() => expect(drenar).toHaveBeenCalledTimes(1));
    liberar();
    await rodada;
    expect(observacoesQueSubiram).toHaveLength(1);
    expect(await filaDoUsuario("u1").observacoes.count()).toBe(0);
  });

  it("sem sessão válida, nem sobe nem baixa — e diz para entrar de novo (G8)", async () => {
    // O aparelho sabe de quem é mesmo sem sessão (para abrir offline). Mas
    // subir sem sessão mandaria com a chave anônima, e a RLS recusaria tudo
    // como conflito; baixar sem sessão traria a cópia vazia.
    sessao = null;

    await sincronizarAgora("u1");

    expect(drenar).not.toHaveBeenCalled();
    expect(sincronizar).not.toHaveBeenCalled();
    expect(definirEstado).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.stringMatching(/entre de novo/i) }),
    );
  });

  it("sessão de outra pessoa também não serve", async () => {
    sessao = { user: { id: "outra" } };
    await sincronizarAgora("u1");
    expect(drenar).not.toHaveBeenCalled();
    expect(sincronizar).not.toHaveBeenCalled();
  });

  it("sessão que não renovou por falha de rede é falta de rede, não sessão encerrada", async () => {
    // Wi-Fi sem saída com o navegador achando que está online: mandar entrar
    // de novo seria pedir o impossível — sem rede, o login também não passa.
    sessao = null;
    erroDaSessao = { name: "AuthRetryableFetchError", message: "Failed to fetch" };

    await sincronizarAgora("u1");

    expect(drenar).not.toHaveBeenCalled();
    expect(sincronizar).not.toHaveBeenCalled();
    const erros = definirEstado.mock.calls.map(([m]) => (m as { error?: string }).error).filter(Boolean);
    expect(erros).toEqual([expect.stringMatching(/sem conexão/i)]);
  });
});

describe("o que subiu fica até a leitura trazer (REC-13)", () => {
  function item(id: string, estado: ItemDaFila["estado"]): ItemDaFila {
    return {
      id,
      alvo: id,
      depende: [],
      passos: [{ tipo: "delete", tabela: "tags", id }],
      rotulo: id,
      criada_em: "2026-12-24T10:00:00Z",
      estado,
      enviada_em: estado === "enviada" ? "2026-12-24T10:00:01Z" : null,
      motivo: null,
    };
  }

  const naFila = async () =>
    (await filaDoUsuario("u1").fila.toArray()).map((i) => i.id).sort();

  async function rodar() {
    drenar.mockResolvedValueOnce({ subiram: 0, conflitos: 0, parou: null });
    await sincronizarAgora("u1");
  }

  afterEach(async () => {
    await filaDoUsuario("u1").fila.clear();
  });

  it("leitura sem erro: sai a enviada; pendente e conflito ficam", async () => {
    await filaDoUsuario("u1").fila.bulkPut([
      item("e", "enviada"),
      item("p", "pendente"),
      item("c", "conflito"),
    ]);

    await rodar();

    expect(await naFila()).toEqual(["c", "p"]);
  });

  it("a enviada só sai depois de a leitura terminar", async () => {
    await filaDoUsuario("u1").fila.put(item("e", "enviada"));
    let durante: string[] = [];
    sincronizar.mockImplementationOnce(async () => {
      durante = await naFila();
      return LEU;
    });

    await rodar();

    expect(durante).toEqual(["e"]);
    expect(await naFila()).toEqual([]);
  });

  it("leitura que falhou: a enviada fica", async () => {
    await filaDoUsuario("u1").fila.put(item("e", "enviada"));
    sincronizar.mockResolvedValueOnce({ ...LEU, error: "Failed to fetch" });

    await rodar();

    expect(await naFila()).toEqual(["e"]);
  });

  it("enviada durante a leitura (outra aba) fica até a rodada seguinte", async () => {
    // A leitura pode ter passado pela tabela antes de a linha chegar lá.
    sincronizar.mockImplementationOnce(async () => {
      await filaDoUsuario("u1").fila.put(item("e", "enviada"));
      return LEU;
    });

    await rodar();
    expect(await naFila()).toEqual(["e"]);

    await rodar();
    expect(await naFila()).toEqual([]);
  });

  it("só enviada na fila não conta como pendente nem como conflito", async () => {
    await filaDoUsuario("u1").fila.put(item("e", "enviada"));

    await rodar();

    expect(definirEstado).toHaveBeenCalledWith({ pendentes: 0, conflitos: 0 });
  });
});
