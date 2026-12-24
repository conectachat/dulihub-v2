import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@banco";

import type { Config } from "./config";

/**
 * O que o serviço pede ao banco. Ele entra como o robô, com e-mail, senha e a
 * chave publishable — nunca a chave mestra —, e tudo passa pela RLS da 0079:
 * o robô só enxerga as conversas de quem o autorizou.
 *
 * Cada escrita toca só as colunas que `private.guarda_do_robo` deixa o robô
 * mudar: da pergunta, `status` e `error`; da resposta, também `text`; da
 * conversa, só `claude_session_id`. Uma atualização que não pega linha
 * nenhuma (a RLS não dá erro, só não acha) lança, em vez de passar calada.
 */

export const INTERROMPIDA = "Resposta interrompida — envie de novo.";

export type Pergunta = {
  id: string;
  conversaId: string;
  organizacaoId: string;
  texto: string;
  pasta: string;
  sessao: string | null;
};

type Mensagem = Database["public"]["Tables"]["conversation_messages"]["Update"];
export type CamposDaResposta = Pick<Mensagem, "text" | "status" | "error">;

type Cliente = SupabaseClient<Database>;

export async function entrar(config: Config): Promise<{ cliente: Cliente; uid: string }> {
  const cliente = createClient<Database>(config.supabaseUrl, config.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: true },
  });
  const { data, error } = await cliente.auth.signInWithPassword({ email: config.roboEmail, password: config.roboSenha });
  if (error || !data.user) throw new Error(`Não consegui entrar como o robô: ${error?.message ?? "sem usuário"}.`);
  return { cliente, uid: data.user.id };
}

function conferir<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

function conferirLinha<T>(r: { data: T; error: { message: string } | null }, oQue: string): NonNullable<T> {
  const linha = conferir(r);
  if (linha === null || linha === undefined) throw new Error(`Não achei ${oQue}.`);
  return linha;
}

function gravouAlguma(r: { data: unknown[] | null; error: { message: string } | null }, oQue: string): void {
  const linhas = conferir(r);
  if (!linhas || linhas.length === 0) throw new Error(`Nada foi gravado em ${oQue}.`);
}

export function criarBanco(c: Cliente, uid: string, agora: () => Date = () => new Date()) {
  return {
    /**
     * A pergunta mais antiga na fila, já reservada (D15): a atualização só
     * pega a linha se ela ainda estiver `pending`. Se outro serviço a pegou
     * antes, volta vazia e esta devolve `null` — ninguém responde duas vezes.
     */
    async reservarProxima(): Promise<Pergunta | null> {
      const candidata = conferir(
        await c
          .from("conversation_messages")
          .select("id")
          .eq("role", "user")
          .eq("status", "pending")
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle(),
      );
      if (!candidata) return null;

      const reservada = conferir(
        await c
          .from("conversation_messages")
          .update({ status: "running" })
          .eq("id", candidata.id)
          .eq("status", "pending")
          .select("id, conversation_id, organization_id, text")
          .maybeSingle(),
      );
      if (!reservada) return null;

      // Reservada, ela não volta a `pending` (D15): se a conversa não lê, a
      // pergunta vira `error` aqui mesmo, para não ficar "Respondendo…".
      let conversa;
      try {
        conversa = conferirLinha(
          await c
            .from("conversations")
            .select("client_folder, claude_session_id")
            .eq("id", reservada.conversation_id)
            .single(),
          "a conversa",
        );
      } catch (e) {
        const motivo = e instanceof Error ? e.message : String(e);
        await c
          .from("conversation_messages")
          .update({ status: "error", error: `Falha no serviço: ${motivo}` })
          .eq("id", reservada.id)
          .eq("status", "running")
          .select("id")
          .then(
            () => undefined,
            () => undefined,
          );
        throw e;
      }
      return {
        id: reservada.id,
        conversaId: reservada.conversation_id,
        organizacaoId: reservada.organization_id,
        texto: reservada.text,
        pasta: conversa.client_folder,
        sessao: conversa.claude_session_id,
      };
    },

    /**
     * Na partida: o que estava `running` morreu com o serviço anterior. Vira
     * `error` com "Resposta interrompida — envie de novo.", e o texto parcial
     * fica. A frase vai na resposta; na pergunta, só quando ela não chegou a
     * ter resposta, para não aparecer duas vezes na tela.
     *
     * Com a conversa, vale só para ela: o laço chama assim depois de cada
     * pergunta, para o que a gravação final não conseguiu fechar não ficar
     * "Respondendo…" até o próximo reinício (D15).
     */
    async marcarInterrompidas(conversaId?: string): Promise<void> {
      let ateAgora = c
        .from("conversation_messages")
        .update({ status: "error", error: INTERROMPIDA })
        .eq("role", "assistant")
        .eq("status", "running");
      if (conversaId) ateAgora = ateAgora.eq("conversation_id", conversaId);
      const respostas = conferir(await ateAgora.select("conversation_id"));
      const comResposta = new Set((respostas ?? []).map((r) => r.conversation_id));

      let presas = c.from("conversation_messages").select("id, conversation_id").eq("role", "user").eq("status", "running");
      if (conversaId) presas = presas.eq("conversation_id", conversaId);
      const perguntas = conferir(await presas) ?? [];
      const ids = (comResposta_: boolean) =>
        perguntas.filter((p) => comResposta.has(p.conversation_id) === comResposta_).map((p) => p.id);

      for (const [lista, erro] of [
        [ids(true), null],
        [ids(false), INTERROMPIDA],
      ] as const) {
        if (lista.length === 0) continue;
        conferir(
          await c
            .from("conversation_messages")
            .update({ status: "error", error: erro })
            .in("id", lista)
            .eq("status", "running")
            .select("id"),
        );
      }
    },

    async sinalDeVida(versao: string): Promise<void> {
      conferir(
        await c
          .from("claude_runner_status")
          .upsert({ runner_user_id: uid, last_seen_at: agora().toISOString(), version: versao }),
      );
    },

    async criarResposta(p: Pergunta): Promise<string> {
      const linha = conferirLinha(
        await c
          .from("conversation_messages")
          .insert({
            conversation_id: p.conversaId,
            organization_id: p.organizacaoId,
            role: "assistant",
            text: "",
            status: "running",
          })
          .select("id")
          .single(),
        "a resposta criada",
      );
      return linha.id;
    },

    async gravarResposta(id: string, campos: CamposDaResposta): Promise<void> {
      gravouAlguma(
        await c.from("conversation_messages").update(campos).eq("id", id).eq("role", "assistant").select("id"),
        "a resposta",
      );
    },

    async finalizarPergunta(id: string, status: "done" | "error", erro: string | null): Promise<void> {
      gravouAlguma(
        await c.from("conversation_messages").update({ status, error: erro }).eq("id", id).eq("role", "user").select("id"),
        "a pergunta",
      );
    },

    async gravarSessao(conversaId: string, sessao: string | null): Promise<void> {
      gravouAlguma(
        await c.from("conversations").update({ claude_session_id: sessao }).eq("id", conversaId).select("id"),
        "a conversa",
      );
    },
  };
}

export type BancoDoServico = ReturnType<typeof criarBanco>;
