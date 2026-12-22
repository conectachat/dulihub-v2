import { query, type AccountInfo, type CanUseTool, type HookCallback, type Options, type Query } from "@anthropic-ai/claude-agent-sdk";

import { criarCerca, type Limites } from "./cerca";
import { INSTRUCOES_DA_DULI } from "./instrucoes";
import { ehSessaoInexistente, novoAcumulador, type Recebido } from "./texto";

/**
 * Uma resposta do Claude pelo Agent SDK, com as opções da D12 todas
 * explícitas: nada vem solto da máquina (conectores do claude.ai, MCP,
 * configurações do usuário, memória), e a cerca entra duas vezes — no gancho
 * `PreToolUse`, que bloqueia se falhar, e no `canUseTool`.
 */

export const FERRAMENTAS = ["Read", "Glob", "Grep", "Write", "Edit", "WebSearch", "WebFetch", "Skill", "TodoWrite"];

export type Pedido = {
  /** A pasta de trabalho fixa da conversa (D9). */
  cwd: string;
  resume?: string;
  mensagem: string;
  limites: Limites;
  /** O plugin local com as skills da Duli. */
  plugin: string;
  /** O ambiente inteiro do Claude, já sem segredos (`semSegredos`). */
  env: Record<string, string>;
  limiteMs: number;
  aoMensagem: (r: Recebido) => void | Promise<void>;
};

export type Resultado = {
  texto: string;
  erro: string | null;
  sessao?: string;
  /** O `resume` pediu uma sessão que não existe mais (D17). */
  sessaoInexistente: boolean;
  /** Passou do limite e foi abortada. */
  estourou: boolean;
};

/** O Claude não está na assinatura (D16). Quem recebe isto para o serviço. */
export class SemAssinatura extends Error {
  constructor(detalhe: string) {
    super(`O Claude não está usando a assinatura (${detalhe}).`);
    this.name = "SemAssinatura";
  }
}

type Cerca = { gancho: HookCallback; canUseTool: CanUseTool };

export function opcoesDoQuery(p: Pedido, cerca: Cerca, abortController: AbortController): Options {
  return {
    cwd: p.cwd,
    resume: p.resume,
    tools: [...FERRAMENTAS],
    // Nunca `allowedTools`: aprovaria antes da cerca.
    permissionMode: "default",
    hooks: { PreToolUse: [{ onFailure: "block", hooks: [cerca.gancho] }] },
    canUseTool: cerca.canUseTool,
    strictMcpConfig: true,
    mcpServers: {},
    settingSources: [],
    settings: { cleanupPeriodDays: 3650, disableClaudeAiConnectors: true, autoMemoryEnabled: false, autoDreamEnabled: false },
    // `env` substitui o ambiente inteiro do Claude.
    env: { ...p.env, ENABLE_CLAUDEAI_MCP_SERVERS: "false" },
    plugins: [{ type: "local", path: p.plugin }],
    includePartialMessages: true,
    systemPrompt: { type: "preset", preset: "claude_code", append: INSTRUCOES_DA_DULI },
    abortController,
  };
}

/** Na assinatura: provedor `firstParty` e um plano. `apiKeySource` não serve (D16). */
function conferirConta(conta: AccountInfo): void {
  if (conta.apiProvider !== "firstParty") throw new SemAssinatura(`provedor ${conta.apiProvider ?? "desconhecido"}`);
  if (!conta.subscriptionType) throw new SemAssinatura("sem plano");
}

type FazerQuery = (params: { prompt: string; options?: Options }) => Query;

export async function rodarClaude(p: Pedido, fazerQuery: FazerQuery = query): Promise<Resultado> {
  const abort = new AbortController();
  let estourou = false;
  const relogio = setTimeout(() => {
    estourou = true;
    abort.abort();
  }, p.limiteMs);

  const acumulador = novoAcumulador();
  let texto = "";
  let sessao: string | undefined;
  let fim: { texto: string; erro: string | null } | undefined;
  let sessaoInexistente = false;
  let erro: string | null = null;

  const q = fazerQuery({ prompt: p.mensagem, options: opcoesDoQuery(p, criarCerca(p.limites), abort) });
  // Pedida já na partida, como na T0; conferida antes de qualquer texto sair.
  const conta = q.accountInfo();
  conta.catch(() => {}); // conferida abaixo; sem isto a recusa ficaria "não tratada" até lá
  let contaConferida = false;

  try {
    for await (const m of q) {
      if (!contaConferida) {
        let info: AccountInfo;
        try {
          info = await conta;
        } catch {
          abort.abort();
          erro = "Não consegui conferir a assinatura do Claude; nada foi respondido.";
          break;
        }
        try {
          conferirConta(info);
        } catch (e) {
          abort.abort();
          throw e;
        }
        contaConferida = true;
      }

      if (ehSessaoInexistente(m)) sessaoInexistente = true;
      const r = acumulador.receber(m);
      if (r.sessao) sessao = r.sessao;
      if (r.texto !== undefined) texto = r.texto;
      if (r.fim) fim = r.fim;
      if (r.sessao) await p.aoMensagem({ sessao: r.sessao });
      if (r.texto !== undefined) await p.aoMensagem({ texto: r.texto });
    }
  } catch (e) {
    if (e instanceof SemAssinatura) throw e;
    if (ehSessaoInexistente(e)) sessaoInexistente = true;
    // Depois de um `result` com erro o `query()` lança de novo a mesma coisa; vale o `result`.
    else if (!estourou && !fim) erro = e instanceof Error ? e.message : String(e);
  } finally {
    clearTimeout(relogio);
    q.close();
  }

  return {
    texto: fim && fim.texto !== "" ? fim.texto : texto,
    erro: estourou ? null : (fim?.erro ?? erro),
    sessao,
    sessaoInexistente,
    estourou,
  };
}
