import { describe, expect, it } from "bun:test";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@banco";

import { INTERROMPIDA, criarBanco } from "./banco";

/*
 * Um cliente do Supabase falso: anota cada consulta (tabela e a cadeia de
 * chamadas) e responde pelo `responder`. O que se testa é o que o serviço
 * pede ao banco — inclusive o `status = 'pending'` da reserva, que é o que
 * impede dois serviços de responder a mesma mensagem (D15) — e quais colunas
 * cada escrita toca, que a guarda da 0079 limita.
 */

type Chamada = [string, ...unknown[]];
type Consulta = { tabela: string; chamadas: Chamada[] };
type Resposta = { data: unknown; error: { message: string } | null };

function clienteFalso(responder: (c: Consulta) => Resposta) {
  const consultas: Consulta[] = [];
  const cliente = {
    from(tabela: string) {
      const c: Consulta = { tabela, chamadas: [] };
      consultas.push(c);
      const construtor: Record<string, unknown> = {};
      for (const nome of ["select", "insert", "update", "upsert", "eq", "in", "is", "order", "limit", "maybeSingle", "single"]) {
        construtor[nome] = (...args: unknown[]) => {
          c.chamadas.push([nome, ...args]);
          return construtor;
        };
      }
      construtor.then = (ok: (r: Resposta) => unknown, falha: (e: unknown) => unknown) =>
        Promise.resolve(responder(c)).then(ok, falha);
      return construtor;
    },
  };
  return { cliente: cliente as unknown as SupabaseClient<Database>, consultas };
}

const tem = (c: Consulta, nome: string) => c.chamadas.filter(([n]) => n === nome);
const ehUpdate = (c: Consulta) => tem(c, "update").length > 0;
const payload = (c: Consulta, nome: string) => tem(c, nome)[0]?.[1] as Record<string, unknown>;

describe("reservarProxima (D15)", () => {
  it("reserva a user/pending mais antiga, só se ainda estiver pending, e traz a pasta e a sessão", async () => {
    const { cliente, consultas } = clienteFalso((c) => {
      if (c.tabela === "conversation_messages" && !ehUpdate(c)) return { data: { id: "m1" }, error: null };
      if (c.tabela === "conversation_messages") {
        return { data: { id: "m1", conversation_id: "c1", organization_id: "o1", text: "oi" }, error: null };
      }
      return { data: { client_folder: "Fulano", claude_session_id: "s1" }, error: null };
    });

    const p = await criarBanco(cliente, "robo").reservarProxima();

    expect(p).toEqual({ id: "m1", conversaId: "c1", organizacaoId: "o1", texto: "oi", pasta: "Fulano", sessao: "s1" });
    const [busca, reserva] = consultas;
    expect(tem(busca, "eq")).toEqual([["eq", "role", "user"], ["eq", "status", "pending"]]);
    expect(tem(busca, "order")[0]).toEqual(["order", "created_at", { ascending: true }]);
    expect(payload(reserva, "update")).toEqual({ status: "running" });
    expect(tem(reserva, "eq")).toEqual([["eq", "id", "m1"], ["eq", "status", "pending"]]);
  });

  it("já reservada por outro: a atualização volta vazia → null, sem ler a conversa", async () => {
    const { cliente, consultas } = clienteFalso((c) =>
      ehUpdate(c) ? { data: null, error: null } : { data: { id: "m1" }, error: null },
    );
    expect(await criarBanco(cliente, "robo").reservarProxima()).toBeNull();
    expect(consultas.map((c) => c.tabela)).toEqual(["conversation_messages", "conversation_messages"]);
  });

  it("fila vazia → null", async () => {
    const { cliente, consultas } = clienteFalso(() => ({ data: null, error: null }));
    expect(await criarBanco(cliente, "robo").reservarProxima()).toBeNull();
    expect(consultas).toHaveLength(1);
  });

  it("erro do banco lança", async () => {
    const { cliente } = clienteFalso(() => ({ data: null, error: { message: "JWT expired" } }));
    await expect(criarBanco(cliente, "robo").reservarProxima()).rejects.toThrow("JWT expired");
  });
});

describe("reservarProxima: falha depois da reserva (D15)", () => {
  it("a conversa não lê → a pergunta reservada vira error, e o erro sobe", async () => {
    const { cliente, consultas } = clienteFalso((c) => {
      if (c.tabela === "conversations") return { data: null, error: { message: "rede caiu" } };
      if (ehUpdate(c) && payload(c, "update").status === "error") return { data: [{ id: "m1" }], error: null };
      if (ehUpdate(c)) return { data: { id: "m1", conversation_id: "c1", organization_id: "o1", text: "oi" }, error: null };
      return { data: { id: "m1" }, error: null };
    });

    await expect(criarBanco(cliente, "robo").reservarProxima()).rejects.toThrow("rede caiu");

    const desfeita = consultas.filter(ehUpdate).find((u) => payload(u, "update").status === "error")!;
    expect(desfeita).toBeDefined();
    expect(Object.keys(payload(desfeita, "update")).sort()).toEqual(["error", "status"]);
    expect(tem(desfeita, "eq")).toContainEqual(["eq", "id", "m1"]);
    expect(tem(desfeita, "eq")).toContainEqual(["eq", "status", "running"]);
  });
});

describe("marcarInterrompidas de uma conversa só", () => {
  it("com a conversa, as duas consultas e as atualizações ficam nela", async () => {
    const { cliente, consultas } = clienteFalso((c) => {
      const role = tem(c, "eq").find(([, k]) => k === "role")?.[2];
      if (role === "assistant") return { data: [], error: null };
      return { data: [{ id: "u1", conversation_id: "c1" }], error: null };
    });

    await criarBanco(cliente, "robo").marcarInterrompidas("c1");

    const leituras = consultas.filter((c) => !tem(c, "in").length);
    for (const c of leituras) expect(tem(c, "eq")).toContainEqual(["eq", "conversation_id", "c1"]);
  });
});

describe("marcarInterrompidas", () => {
  it("running vira error com a frase, sem tocar no texto; a pergunta só leva a frase se não tem resposta", async () => {
    const { cliente, consultas } = clienteFalso((c) => {
      const role = tem(c, "eq").find(([, k]) => k === "role")?.[2];
      if (role === "assistant") return { data: [{ conversation_id: "c1" }], error: null };
      return { data: [{ id: "u1", conversation_id: "c1" }, { id: "u2", conversation_id: "c2" }], error: null };
    });

    await criarBanco(cliente, "robo").marcarInterrompidas();

    expect(INTERROMPIDA).toBe("Resposta interrompida — envie de novo.");
    const updates = consultas.filter(ehUpdate);
    for (const u of updates) {
      expect(Object.keys(payload(u, "update")).sort()).toEqual(["error", "status"]);
      expect(tem(u, "eq")).toContainEqual(["eq", "status", "running"]);
    }
    const resposta = updates.find((u) => tem(u, "eq").some(([, k, v]) => k === "role" && v === "assistant"))!;
    expect(payload(resposta, "update")).toEqual({ status: "error", error: INTERROMPIDA });
    const comResposta = updates.find((u) => tem(u, "in").some(([, , ids]) => JSON.stringify(ids) === '["u1"]'))!;
    expect(payload(comResposta, "update")).toEqual({ status: "error", error: null });
    const semResposta = updates.find((u) => tem(u, "in").some(([, , ids]) => JSON.stringify(ids) === '["u2"]'))!;
    expect(payload(semResposta, "update")).toEqual({ status: "error", error: INTERROMPIDA });
  });
});

describe("escritas: só as colunas que a guarda da 0079 deixa o robô mudar", () => {
  // Com `single` volta a linha; sem, a lista de linhas afetadas.
  const ok = () =>
    clienteFalso((c) =>
      tem(c, "single").length > 0 ? { data: { id: "r1" }, error: null } : { data: [{ id: "r1" }], error: null },
    );

  it("criarResposta: insert assistant/running vazio, na conversa e organização da pergunta", async () => {
    const { cliente, consultas } = ok();
    const id = await criarBanco(cliente, "robo").criarResposta({
      id: "m1", conversaId: "c1", organizacaoId: "o1", texto: "oi", pasta: "F", sessao: null,
    });
    expect(id).toBe("r1");
    expect(payload(consultas[0], "insert")).toEqual({
      conversation_id: "c1", organization_id: "o1", role: "assistant", text: "", status: "running",
    });
  });

  it("gravarResposta: só text, status e error, pelo id", async () => {
    const { cliente, consultas } = ok();
    await criarBanco(cliente, "robo").gravarResposta("r1", { text: "a", status: "done", error: null });
    expect(payload(consultas[0], "update")).toEqual({ text: "a", status: "done", error: null });
    expect(tem(consultas[0], "eq")).toEqual([["eq", "id", "r1"], ["eq", "role", "assistant"]]);
  });

  it("finalizarPergunta: só status e error, numa user", async () => {
    const { cliente, consultas } = ok();
    await criarBanco(cliente, "robo").finalizarPergunta("m1", "error", "x");
    expect(payload(consultas[0], "update")).toEqual({ status: "error", error: "x" });
    expect(tem(consultas[0], "eq")).toEqual([["eq", "id", "m1"], ["eq", "role", "user"]]);
  });

  it("gravarSessao: só claude_session_id da conversa", async () => {
    const { cliente, consultas } = ok();
    await criarBanco(cliente, "robo").gravarSessao("c1", null);
    expect(consultas[0].tabela).toBe("conversations");
    expect(payload(consultas[0], "update")).toEqual({ claude_session_id: null });
  });

  it("sinalDeVida: upsert do próprio robô, com a versão", async () => {
    const { cliente, consultas } = ok();
    await criarBanco(cliente, "robo", () => new Date("2026-12-22T12:00:00Z")).sinalDeVida("abc123");
    expect(consultas[0].tabela).toBe("claude_runner_status");
    expect(payload(consultas[0], "upsert")).toEqual({
      runner_user_id: "robo", last_seen_at: "2026-12-22T12:00:00.000Z", version: "abc123",
    });
  });

  it("atualização que não pegou linha nenhuma lança, em vez de passar em silêncio", async () => {
    const { cliente } = clienteFalso(() => ({ data: [], error: null }));
    await expect(criarBanco(cliente, "robo").gravarResposta("r1", { text: "a" })).rejects.toThrow(/Nada foi gravado/);
  });

  it("escrita recusada pelo banco lança, com a mensagem dele", async () => {
    const { cliente } = clienteFalso(() => ({ data: null, error: { message: "Mensagem enviada não se altera." } }));
    await expect(criarBanco(cliente, "robo").gravarResposta("r1", { text: "a" })).rejects.toThrow("Mensagem enviada não se altera.");
  });
});
