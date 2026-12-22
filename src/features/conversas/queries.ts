import { traduzirErro } from "@/lib/erros";
import { daGestaoDe } from "@/lib/organizacao";
import { createClient } from "@/lib/supabase/server";

import type { Conversa, Mensagem } from "./regras";

/**
 * Leituras da aba Conversas, no servidor (a aba não é migrada: depende do
 * serviço da VPS e não faz sentido offline).
 *
 * Quem separa é a RLS: a conversa só aparece para o dono e para o robô dele.
 * Nenhuma consulta aqui filtra por dono, e nenhuma deveria. Cada função
 * devolve o erro junto — leitura que falha não vira lista vazia.
 */

/**
 * Quem está olhando tem um robô autorizado, e quando foi o último sinal de
 * vida dele. Sem robô, a aba nem aparece: a conversa ficaria na fila para
 * sempre.
 */
export async function roboDoUsuario(): Promise<{
  temRobo: boolean;
  ultimoSinal: string | null;
  error: string | null;
}> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { temRobo: false, ultimoSinal: null, error: null };

  const { data: vinculos, error } = await supabase
    .from("claude_runner_grants")
    .select("runner_user_id")
    .eq("owner_id", user.id);
  if (error) return { temRobo: false, ultimoSinal: null, error: traduzirErro(error) };
  if (!vinculos.length) return { temRobo: false, ultimoSinal: null, error: null };

  const { data: sinais, error: erroDoSinal } = await supabase
    .from("claude_runner_status")
    .select("last_seen_at")
    .in(
      "runner_user_id",
      vinculos.map((v) => v.runner_user_id),
    )
    .order("last_seen_at", { ascending: false })
    .limit(1);
  if (erroDoSinal) {
    return { temRobo: true, ultimoSinal: null, error: traduzirErro(erroDoSinal) };
  }

  return { temRobo: true, ultimoSinal: sinais[0]?.last_seen_at ?? null, error: null };
}

/** As conversas do processo, a mais recente primeiro. */
export async function conversasDoProcesso(
  projetoId: string,
): Promise<{ conversas: Conversa[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("id, title, client_folder, updated_at")
    .eq("project_id", projetoId)
    .order("updated_at", { ascending: false });
  if (error) return { conversas: [], error: traduzirErro(error) };
  return { conversas: data, error: null };
}

/** As mensagens da conversa, na ordem em que foram escritas. */
export async function mensagensDaConversa(
  conversaId: string,
): Promise<{ mensagens: Mensagem[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("conversation_messages")
    .select("id, role, text, status, error, created_at")
    .eq("conversation_id", conversaId)
    .order("created_at", { ascending: true });
  if (error) return { mensagens: [], error: traduzirErro(error) };
  return { mensagens: data, error: null };
}

export type DadosDaAba = {
  conversas: Conversa[];
  /** A conversa pedida em `?conversa=`, se é deste processo; senão nula. */
  selecionada: string | null;
  /** As mensagens da aberta: a selecionada, ou a mais recente. */
  mensagens: Mensagem[];
  ultimoSinal: string | null;
  error: string | null;
};

/**
 * O que a aba Conversas do processo precisa — ou nulo, quando ela não
 * aparece.
 *
 * Aparece só para quem é da gestão da organização **do processo** e tem
 * robô. Para os demais a tela do processo não muda: a única leitura a mais é
 * a dos vínculos de robô, que a RLS devolve vazia, e uma falha nela esconde
 * a aba em vez de derrubar a tela inteira — a aba é um extra, o processo não.
 * A decisão aqui é só do que aparece; quem barra é a RLS da 0079. Sinal de
 * vida que não se leu aparece como "desligado": a mensagem fica na fila do
 * mesmo jeito.
 */
export async function dadosDaAbaConversas(
  projetoId: string,
  organizationId: string,
  conversaPedida: string | null,
): Promise<DadosDaAba | null> {
  const robo = await roboDoUsuario();
  if (!robo.temRobo) return null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { daGestao, error: erroDaGestao } = await daGestaoDe(
    supabase,
    organizationId,
    user?.id ?? null,
  );
  if (erroDaGestao || !daGestao) return null;

  const vazio = { selecionada: null, mensagens: [], ultimoSinal: robo.ultimoSinal };
  const { conversas, error } = await conversasDoProcesso(projetoId);
  if (error) return { ...vazio, conversas: [], error };

  const selecionada = conversas.some((c) => c.id === conversaPedida) ? conversaPedida : null;
  const aberta = selecionada ?? conversas[0]?.id ?? null;
  if (!aberta) return { ...vazio, conversas, error: null };

  const lidas = await mensagensDaConversa(aberta);
  return {
    conversas,
    selecionada,
    mensagens: lidas.mensagens,
    ultimoSinal: robo.ultimoSinal,
    error: lidas.error,
  };
}
