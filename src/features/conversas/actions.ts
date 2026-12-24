"use server";

import { revalidatePath } from "next/cache";

import { falhou, gravou, type ActionState } from "@/lib/action-state";
import { NADA_GRAVADO, traduzirErro } from "@/lib/erros";
import { createClient } from "@/lib/supabase/server";

import { tituloDaConversa, type EstadoDaNovaConversa } from "./regras";
import { esquemaMensagem, esquemaNovaConversa, esquemaPasta } from "./schema";

/**
 * Gravações da aba Conversas, por Server Action (a aba não é migrada).
 *
 * Quem decide é a RLS da 0079: só cria conversa quem é da gestão da
 * organização do processo e tem robô; só pergunta o dono; da conversa, o dono
 * só muda a pasta (gatilho `a_guarda_da_conversa`). A organização nunca vem
 * do formulário: na conversa nova, `criar_conversa` a lê do processo; na
 * mensagem, ela é lida da conversa.
 */

const SESSAO_EXPIRADA = "Sua sessão expirou. Entre de novo.";

function texto(formData: FormData, campo: string): string {
  const valor = formData.get(campo);
  return typeof valor === "string" ? valor : "";
}

async function clienteComSessao() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/** Conversa nova com a primeira mensagem, numa transação só (`criar_conversa`). */
export async function criarConversa(
  _anterior: EstadoDaNovaConversa,
  formData: FormData,
): Promise<EstadoDaNovaConversa> {
  const validado = esquemaNovaConversa.safeParse({
    projetoId: texto(formData, "projetoId"),
    pasta: texto(formData, "pasta"),
    mensagem: texto(formData, "mensagem"),
  });
  if (!validado.success) return falhou(validado.error.issues[0].message);

  const { supabase, user } = await clienteComSessao();
  if (!user) return falhou(SESSAO_EXPIRADA);

  const { projetoId, pasta, mensagem } = validado.data;
  const { data: id, error } = await supabase.rpc("criar_conversa", {
    p_project_id: projetoId,
    p_client_folder: pasta,
    p_title: tituloDaConversa(mensagem),
    p_text: mensagem,
  });
  if (error) return falhou(traduzirErro(error));
  if (!id) return falhou("A conversa não foi criada. Tente de novo.");

  revalidatePath(`/projetos/${projetoId}`);
  return { ...gravou(), conversaId: id };
}

/** Pergunta nova numa conversa existente: entra na fila do robô. */
export async function enviarMensagem(
  _anterior: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const validado = esquemaMensagem.safeParse({
    conversaId: texto(formData, "conversaId"),
    mensagem: texto(formData, "mensagem"),
  });
  if (!validado.success) return falhou(validado.error.issues[0].message);

  const { supabase, user } = await clienteComSessao();
  if (!user) return falhou(SESSAO_EXPIRADA);

  const { conversaId, mensagem } = validado.data;

  // A organização vem da conversa, lida pela RLS — que só a mostra ao dono.
  const { data: conversa, error: erroDaLeitura } = await supabase
    .from("conversations")
    .select("organization_id, project_id")
    .eq("id", conversaId)
    .maybeSingle();
  if (erroDaLeitura) return falhou(traduzirErro(erroDaLeitura));
  if (!conversa) return falhou("Conversa não encontrada.");

  const { error } = await supabase.from("conversation_messages").insert({
    conversation_id: conversaId,
    organization_id: conversa.organization_id,
    role: "user",
    status: "pending",
    text: mensagem,
  });
  if (error) return falhou(traduzirErro(error));

  revalidatePath(`/projetos/${conversa.project_id}`);
  return gravou();
}

/**
 * Corrige a pasta do cliente da conversa (D18): pasta renomeada no OneDrive
 * ou erro de digitação. Só `client_folder` muda — o gatilho recusa o resto.
 * `.select()` porque a RLS esconde sem erro: zero linhas é recusa.
 */
export async function mudarPastaDaConversa(formData: FormData): Promise<ActionState> {
  const conversaId = texto(formData, "id");
  if (!conversaId) return falhou("Conversa não informada.");

  const pasta = esquemaPasta.safeParse(texto(formData, "pasta"));
  if (!pasta.success) return falhou(pasta.error.issues[0].message);

  const { supabase, user } = await clienteComSessao();
  if (!user) return falhou(SESSAO_EXPIRADA);

  const { data, error } = await supabase
    .from("conversations")
    .update({ client_folder: pasta.data })
    .eq("id", conversaId)
    .select("project_id");
  if (error) return falhou(traduzirErro(error));
  if (!data.length) return falhou(NADA_GRAVADO);

  revalidatePath(`/projetos/${data[0].project_id}`);
  return gravou();
}
