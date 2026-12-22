import { describe, expect, it } from "bun:test";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import { ehSessaoInexistente, novoAcumulador } from "./texto";

/*
 * Mensagens no formato das que chegaram na T0 (runner/PROVAS.md, "Exemplos
 * reais de mensagem"), só com os campos que importam. O SDK manda muito mais;
 * o `as SDKMessage` é porque o teste não repete os outros cem.
 */
const msg = (m: Record<string, unknown>) => m as unknown as SDKMessage;

const SESSAO = "27e1a1f9-c44f-44e4-8ac5-48c2f43d8d19";

const init = msg({
  type: "system",
  subtype: "init",
  cwd: "/tmp/prova-sdk/area/trabalho",
  session_id: SESSAO,
  tools: ["Edit", "Glob", "Grep", "Read", "Skill", "WebFetch", "WebSearch", "Write"],
  mcp_servers: [],
  model: "claude-opus-5-5",
  permissionMode: "default",
  apiKeySource: "none",
  claude_code_version: "2.1.318",
});

const evento = (event: Record<string, unknown>, parent: string | null = null) =>
  msg({ type: "stream_event", event, session_id: SESSAO, parent_tool_use_id: parent, uuid: "u" });
const inicioDaMensagem = (parent: string | null = null) =>
  evento({ type: "message_start", message: { id: "msg_1", content: [] } }, parent);
const inicioDoBloco = (index: number, tipo = "text", parent: string | null = null) =>
  evento({ type: "content_block_start", index, content_block: { type: tipo, text: "" } }, parent);
const delta = (text: string, index = 0, parent: string | null = null) =>
  evento({ type: "content_block_delta", index, delta: { type: "text_delta", text } }, parent);
const fimDoBloco = (index = 0) => evento({ type: "content_block_stop", index });

const sucesso = (result: string) =>
  msg({ type: "result", subtype: "success", is_error: false, num_turns: 1, result, session_id: SESSAO, errors: [] });

describe("novoAcumulador", () => {
  it("emite a sessão da init, o texto crescente e o fim", () => {
    const a = novoAcumulador();
    expect(a.receber(init)).toEqual({ sessao: SESSAO });
    expect(a.receber(msg({ type: "system", subtype: "status", session_id: SESSAO }))).toEqual({});
    expect(a.receber(msg({ type: "rate_limit_event", session_id: SESSAO }))).toEqual({});
    expect(a.receber(inicioDaMensagem())).toEqual({});
    expect(a.receber(inicioDoBloco(0))).toEqual({});
    expect(a.receber(delta("olá, "))).toEqual({ texto: "olá, " });
    expect(a.receber(delta("tudo certo"))).toEqual({ texto: "olá, tudo certo" });
    expect(a.receber(fimDoBloco())).toEqual({});
    expect(a.receber(msg({ type: "assistant", parent_tool_use_id: null, message: { content: [] } }))).toEqual({});
    expect(a.receber(sucesso("olá, tudo certo"))).toEqual({ fim: { texto: "olá, tudo certo", erro: null } });
  });

  it("a sessão sai só uma vez", () => {
    const a = novoAcumulador();
    a.receber(init);
    expect(a.receber(init)).toEqual({});
  });

  it("o texto acumulado vale mais que o result (que só traz o último turno)", () => {
    const a = novoAcumulador();
    a.receber(inicioDaMensagem());
    a.receber(inicioDoBloco(0));
    a.receber(delta("Vou ler a pasta."));
    a.receber(inicioDaMensagem());
    a.receber(inicioDoBloco(0));
    a.receber(delta("Achei três evidências."));
    expect(a.receber(sucesso("Achei três evidências.")).fim).toEqual({
      texto: "Vou ler a pasta.\n\nAchei três evidências.",
      erro: null,
    });
  });

  it("dois blocos de texto saem separados por uma linha em branco (T0: chegavam colados)", () => {
    const a = novoAcumulador();
    a.receber(inicioDaMensagem());
    a.receber(inicioDoBloco(0));
    a.receber(delta("**Ação 1:**"));
    a.receber(fimDoBloco(0));
    a.receber(inicioDoBloco(1, "tool_use"));
    a.receber(inicioDaMensagem());
    a.receber(inicioDoBloco(0));
    expect(a.receber(delta("**Ação 2:**"))).toEqual({ texto: "**Ação 1:**\n\n**Ação 2:**" });
  });

  it("bloco novo sem content_block_start (índice mudou) também separa", () => {
    const a = novoAcumulador();
    a.receber(delta("um", 0));
    expect(a.receber(delta("dois", 2))).toEqual({ texto: "um\n\ndois" });
  });

  it("result.result só entra se nada foi acumulado", () => {
    const a = novoAcumulador();
    a.receber(init);
    expect(a.receber(sucesso("texto final")).fim).toEqual({ texto: "texto final", erro: null });
  });

  it("o texto de subagente (parent_tool_use_id preenchido) não entra", () => {
    const a = novoAcumulador();
    a.receber(delta("meu"));
    expect(a.receber(inicioDaMensagem("toolu_9"))).toEqual({});
    expect(a.receber(delta("do subagente", 0, "toolu_9"))).toEqual({});
    expect(a.receber(sucesso("x")).fim?.texto).toBe("meu");
  });

  it("só conta text_delta: thinking_delta e signature_delta ficam de fora", () => {
    const a = novoAcumulador();
    a.receber(inicioDoBloco(0, "thinking"));
    expect(
      a.receber(evento({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "" }, thinking_display: "updates" })),
    ).toEqual({});
    expect(
      a.receber(evento({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "abc" } })),
    ).toEqual({});
    expect(
      a.receber(evento({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{" } })),
    ).toEqual({});
    a.receber(inicioDoBloco(2));
    expect(a.receber(delta("resposta", 2))).toEqual({ texto: "resposta" });
  });

  it("delta de texto vazio não emite nada", () => {
    const a = novoAcumulador();
    expect(a.receber(delta(""))).toEqual({});
  });

  it("result com erro emite erro, e o texto que já tinha chegado fica", () => {
    const a = novoAcumulador();
    a.receber(delta("comecei"));
    const fim = a.receber(
      msg({ type: "result", subtype: "error_max_turns", is_error: true, num_turns: 25, session_id: SESSAO, errors: ["Limite de turnos."] }),
    ).fim;
    expect(fim).toEqual({ texto: "comecei", erro: "Limite de turnos." });
  });

  it("subtype success com is_error: true é erro (assim chega o limite do plano)", () => {
    const a = novoAcumulador();
    const fim = a.receber(
      msg({ type: "result", subtype: "success", is_error: true, num_turns: 1, result: "Claude AI usage limit reached|1766500000", session_id: SESSAO }),
    ).fim;
    expect(fim).toEqual({ texto: "", erro: "Claude AI usage limit reached|1766500000" });
  });

  it("result de erro sem mensagem nenhuma ainda é erro, com frase em português", () => {
    const a = novoAcumulador();
    const fim = a.receber(
      msg({ type: "result", subtype: "error_during_execution", is_error: true, num_turns: 0, session_id: SESSAO, errors: [] }),
    ).fim;
    expect(fim?.erro).toBe("O Claude encerrou com erro (error_during_execution).");
  });

  it("tipo de mensagem desconhecido devolve {} sem lançar", () => {
    const a = novoAcumulador();
    expect(a.receber(msg({ type: "inventado_no_futuro" }))).toEqual({});
    expect(a.receber(msg({ type: "stream_event", event: null, parent_tool_use_id: null }))).toEqual({});
    expect(a.receber(msg({ type: "stream_event", parent_tool_use_id: null }))).toEqual({});
    expect(a.receber(msg({ type: "system", subtype: "init" }))).toEqual({});
    expect(a.receber(msg({ type: "result" }))).toEqual({ fim: { texto: "", erro: "O Claude encerrou com erro (sem detalhe)." } });
  });
});

describe("ehSessaoInexistente (D17)", () => {
  it("reconhece a exceção do query()", () => {
    expect(
      ehSessaoInexistente(
        new Error("Claude Code returned an error result: No conversation found with session ID: 00000000-0000-4000-8000-000000000000"),
      ),
    ).toBe(true);
  });

  it("reconhece o result com error_during_execution e num_turns: 0", () => {
    expect(
      ehSessaoInexistente(
        msg({ type: "result", subtype: "error_during_execution", is_error: true, num_turns: 0, duration_ms: 0, session_id: "0000", errors: [] }),
      ),
    ).toBe(true);
  });

  it("não confunde com outros erros", () => {
    expect(ehSessaoInexistente(new Error("rate limit"))).toBe(false);
    expect(ehSessaoInexistente("No conversation found")).toBe(false);
    expect(ehSessaoInexistente(null)).toBe(false);
    expect(
      ehSessaoInexistente(msg({ type: "result", subtype: "error_during_execution", is_error: true, num_turns: 3, errors: [] })),
    ).toBe(false);
    expect(ehSessaoInexistente(sucesso("ok"))).toBe(false);
  });
});
