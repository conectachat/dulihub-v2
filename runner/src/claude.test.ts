import { describe, expect, it } from "bun:test";

import type { AccountInfo, Options, Query, SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import { FERRAMENTAS, SemAssinatura, opcoesDoQuery, rodarClaude, type Pedido } from "./claude";
import type { Recebido } from "./texto";
import { INSTRUCOES_DA_DULI } from "./instrucoes";

/*
 * O `query()` de verdade nunca roda aqui: o falso devolve as mensagens no
 * formato das que a T0 registrou (runner/PROVAS.md) e anota as opções.
 */

const msg = (m: Record<string, unknown>) => m as unknown as SDKMessage;
const SESSAO = "27e1a1f9-c44f-44e4-8ac5-48c2f43d8d19";
const init = msg({ type: "system", subtype: "init", session_id: SESSAO });
const delta = (texto: string) =>
  msg({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: texto } } });
const sucesso = (texto: string) => msg({ type: "result", subtype: "success", is_error: false, result: texto, session_id: SESSAO });

const ASSINATURA: AccountInfo = { apiProvider: "firstParty", subscriptionType: "Claude Ultra" };

type Falso = {
  mensagens?: SDKMessage[];
  conta?: AccountInfo | Error;
  /** Depois das mensagens: lança este erro, ou espera o abort. */
  depois?: Error | "esperar-abort";
};

function queryFalso(f: Falso) {
  const visto: { options?: Options; prompt?: unknown; fechou: boolean } = { fechou: false };
  const fazer = ({ prompt, options }: { prompt: unknown; options?: Options }) => {
    visto.prompt = prompt;
    visto.options = options;
    async function* gerar(): AsyncGenerator<SDKMessage, void> {
      for (const m of f.mensagens ?? []) yield m;
      if (f.depois === "esperar-abort") {
        const sinal = options!.abortController!.signal;
        await new Promise<void>((_, rejeitar) => {
          if (sinal.aborted) rejeitar(new Error("aborted"));
          sinal.addEventListener("abort", () => rejeitar(new Error("Claude Code process aborted by user")));
        });
      } else if (f.depois) throw f.depois;
    }
    const g = gerar() as unknown as Query;
    Object.assign(g, {
      accountInfo: async () => {
        if (f.conta instanceof Error) throw f.conta;
        return f.conta ?? ASSINATURA;
      },
      close: () => {
        visto.fechou = true;
      },
    });
    return g;
  };
  return { fazer, visto };
}

const LIMITES = { cwd: "/t/c1", cliente: "/e/1. Em Andamento/Fulano", claude: "/e/1. Em Andamento/Fulano/_Claude", skills: [] };

function pedido(extra: Partial<Pedido> = {}): Pedido & { recebidos: Recebido[] } {
  const recebidos: Recebido[] = [];
  return {
    cwd: "/t/c1",
    mensagem: "oi",
    limites: LIMITES,
    plugin: "/t/plugin-duli",
    env: { HOME: "/home/plural", PATH: "/usr/bin" },
    limiteMs: 60_000,
    aoMensagem: (r) => {
      recebidos.push(r);
    },
    recebidos,
    ...extra,
  };
}

describe("opcoesDoQuery (D12)", () => {
  const ab = new AbortController();
  const cerca = { gancho: async () => ({}), canUseTool: async () => ({ behavior: "allow" as const }) };
  const o = opcoesDoQuery(pedido({ resume: "abc" }), cerca, ab);

  it("tudo explícito, nada solto da máquina", () => {
    expect(o.cwd).toBe("/t/c1");
    expect(o.resume).toBe("abc");
    expect(o.tools).toEqual(["Read", "Glob", "Grep", "Write", "Edit", "WebSearch", "WebFetch", "Skill", "TodoWrite"]);
    expect(FERRAMENTAS).toEqual(o.tools as string[]);
    expect(o.allowedTools).toBeUndefined();
    expect(o.permissionMode).toBe("default");
    expect(o.strictMcpConfig).toBe(true);
    expect(o.mcpServers).toEqual({});
    expect(o.settingSources).toEqual([]);
    expect(o.settings).toEqual({ cleanupPeriodDays: 3650, disableClaudeAiConnectors: true, autoMemoryEnabled: false, autoDreamEnabled: false });
    expect(o.plugins).toEqual([{ type: "local", path: "/t/plugin-duli" }]);
    expect(o.includePartialMessages).toBe(true);
    expect(o.systemPrompt).toEqual({ type: "preset", preset: "claude_code", append: INSTRUCOES_DA_DULI });
    expect(o.abortController).toBe(ab);
  });

  it("o env é o recebido mais o desligamento dos conectores", () => {
    expect(o.env).toEqual({ HOME: "/home/plural", PATH: "/usr/bin", ENABLE_CLAUDEAI_MCP_SERVERS: "false" });
  });

  it("a cerca entra como gancho que bloqueia ao falhar e como canUseTool", () => {
    expect(o.hooks?.PreToolUse).toEqual([{ onFailure: "block", hooks: [cerca.gancho] }]);
    expect(o.canUseTool).toBe(cerca.canUseTool);
  });

  it("sem sessão, sem resume", () => {
    expect(opcoesDoQuery(pedido(), cerca, ab).resume).toBeUndefined();
  });
});

describe("rodarClaude", () => {
  it("emite a sessão e o texto crescente, e termina com o texto e sem erro", async () => {
    const q = queryFalso({ mensagens: [init, delta("Olá"), delta(", tudo bem"), sucesso("Olá, tudo bem")] });
    const p = pedido();
    const r = await rodarClaude(p, q.fazer);

    expect(p.recebidos).toEqual([{ sessao: SESSAO }, { texto: "Olá" }, { texto: "Olá, tudo bem" }]);
    expect(r).toEqual({ texto: "Olá, tudo bem", erro: null, sessao: SESSAO, sessaoInexistente: false, estourou: false });
    expect(q.visto.prompt).toBe("oi");
    expect(q.visto.fechou).toBe(true);
  });

  it("a cerca passada ao query decide com os limites do pedido", async () => {
    const q = queryFalso({ mensagens: [init, sucesso("x")] });
    await rodarClaude(pedido(), q.fazer);
    const d = await q.visto.options!.canUseTool!("Write", { file_path: "/e/1. Em Andamento/Fulano/a.pdf" }, {
      signal: new AbortController().signal,
      toolUseID: "t",
    } as Parameters<NonNullable<Options["canUseTool"]>>[2]);
    expect(d?.behavior).toBe("deny");
  });

  it("result com erro: devolve a mensagem do Claude", async () => {
    const erro = msg({ type: "result", subtype: "success", is_error: true, result: "Limite do plano atingido." });
    const q = queryFalso({ mensagens: [init, erro], depois: new Error("Claude Code returned an error result: Limite do plano atingido.") });
    const r = await rodarClaude(pedido(), q.fazer);
    expect(r.erro).toBe("Limite do plano atingido.");
    expect(r.sessaoInexistente).toBe(false);
  });

  it("sessão inexistente (D17): reconhece pelo result e pela exceção", async () => {
    const res = msg({ type: "result", subtype: "error_during_execution", is_error: true, num_turns: 0 });
    const q = queryFalso({
      mensagens: [init, res],
      depois: new Error("Claude Code returned an error result: No conversation found with session ID: abc"),
    });
    const r = await rodarClaude(pedido({ resume: "abc" }), q.fazer);
    expect(r.sessaoInexistente).toBe(true);

    const so = queryFalso({ depois: new Error("No conversation found with session ID: abc") });
    expect((await rodarClaude(pedido({ resume: "abc" }), so.fazer)).sessaoInexistente).toBe(true);
  });

  it("passou do limite: aborta, devolve estourou e o texto que já chegou", async () => {
    const q = queryFalso({ mensagens: [init, delta("meio")], depois: "esperar-abort" });
    const r = await rodarClaude(pedido({ limiteMs: 20 }), q.fazer);
    expect(r.estourou).toBe(true);
    expect(r.texto).toBe("meio");
    expect(q.visto.options!.abortController!.signal.aborted).toBe(true);
  });

  it("exceção comum: vira erro, com o texto que já chegou", async () => {
    const q = queryFalso({ mensagens: [init, delta("parcial")], depois: new Error("processo morreu") });
    const r = await rodarClaude(pedido(), q.fazer);
    expect(r).toMatchObject({ texto: "parcial", erro: "processo morreu", estourou: false });
  });

  describe("conta (D16)", () => {
    for (const [nome, conta] of [
      ["bedrock", { apiProvider: "bedrock" }],
      ["sem subscriptionType", { apiProvider: "firstParty" }],
      ["subscriptionType vazio", { apiProvider: "firstParty", subscriptionType: "" }],
      ["sem apiProvider", { subscriptionType: "Claude Max" }],
    ] as [string, AccountInfo][]) {
      it(`${nome} → SemAssinatura, aborta e não emite texto`, async () => {
        const q = queryFalso({ mensagens: [init, delta("não devia"), sucesso("não devia")], conta });
        const p = pedido();
        await expect(rodarClaude(p, q.fazer)).rejects.toBeInstanceOf(SemAssinatura);
        expect(p.recebidos.filter((r) => r.texto)).toEqual([]);
        expect(q.visto.options!.abortController!.signal.aborted).toBe(true);
      });
    }

    it("accountInfo que falha: erro comum (o serviço segue), sem texto", async () => {
      const q = queryFalso({ mensagens: [init, delta("não devia")], conta: new Error("sem resposta") });
      const p = pedido();
      const r = await rodarClaude(p, q.fazer);
      expect(r.erro).toContain("assinatura");
      expect(p.recebidos.filter((x) => x.texto)).toEqual([]);
    });
  });
});
