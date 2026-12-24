import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

/**
 * Junta o texto da resposta enquanto ele chega (D11).
 *
 * O que vale é o que se acumulou dos `text_delta` do agente principal: o
 * `result.result` traz só o último turno, e trocar por ele apagaria da tela o
 * que já tinha aparecido. Ele entra só quando nada chegou aos poucos.
 *
 * Os nomes vêm do `sdk.d.ts` 0.3.318 e das mensagens reais da T0
 * (`runner/PROVAS.md`): os blocos de texto chegam colados, por isso a linha em
 * branco entre um e o seguinte; e `thinking_delta` e `signature_delta` também
 * chegam como `content_block_delta`, por isso o filtro é pelo `delta.type`.
 */

export type Recebido = {
  sessao?: string;
  texto?: string;
  fim?: { texto: string; erro: string | null };
};

type Solto = Record<string, unknown>;
const objeto = (x: unknown): x is Solto => typeof x === "object" && x !== null;

export function novoAcumulador() {
  let texto = "";
  let sessaoEmitida = false;
  // Bloco novo quando começa mensagem ou bloco, ou quando o índice muda.
  let blocoNovo = true;
  let indiceAtual: unknown = undefined;

  function receber(msg: SDKMessage): Recebido {
    const m: Solto = objeto(msg) ? (msg as unknown as Solto) : {};

    if (m.type === "system" && m.subtype === "init") {
      if (sessaoEmitida || typeof m.session_id !== "string") return {};
      sessaoEmitida = true;
      return { sessao: m.session_id };
    }

    if (m.type === "stream_event") {
      if (m.parent_tool_use_id !== null || !objeto(m.event)) return {};
      const ev = m.event;
      if (ev.type === "message_start" || ev.type === "content_block_start") {
        blocoNovo = true;
        return {};
      }
      if (ev.type !== "content_block_delta" || !objeto(ev.delta) || ev.delta.type !== "text_delta") return {};
      const pedaco = ev.delta.text;
      if (typeof pedaco !== "string" || pedaco === "") return {};
      if (ev.index !== indiceAtual) blocoNovo = true;
      indiceAtual = ev.index;
      if (blocoNovo && texto !== "") texto += "\n\n";
      blocoNovo = false;
      texto += pedaco;
      return { texto };
    }

    if (m.type === "result") {
      const erro = m.is_error === false && m.subtype === "success" ? null : mensagemDeErro(m);
      const final = texto !== "" || erro !== null ? texto : typeof m.result === "string" ? m.result : "";
      return { fim: { texto: final, erro } };
    }

    return {};
  }

  return { receber };
}

function mensagemDeErro(m: Solto): string {
  // `subtype: 'success'` com `is_error: true` é como chega, por exemplo, o limite do plano.
  if (typeof m.result === "string" && m.result.trim() !== "") return m.result;
  const erros = Array.isArray(m.errors) ? m.errors.filter((e): e is string => typeof e === "string" && e !== "") : [];
  if (erros.length > 0) return erros.join("\n");
  return `O Claude encerrou com erro (${typeof m.subtype === "string" ? m.subtype : "sem detalhe"}).`;
}

/**
 * A sessão que o `resume` pediu não existe mais (D17). Chega de dois jeitos
 * (T0, item 11): o `query()` lança "No conversation found with session ID", e
 * antes disso vem um `result` com `error_during_execution` e `num_turns: 0`.
 */
export function ehSessaoInexistente(x: unknown): boolean {
  if (x instanceof Error) return x.message.includes("No conversation found with session ID");
  if (!objeto(x)) return false;
  return x.type === "result" && x.subtype === "error_during_execution" && x.num_turns === 0;
}
