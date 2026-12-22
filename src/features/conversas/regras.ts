import type { Tables } from "@/lib/supabase/database.types";
import type { ActionState } from "@/lib/action-state";

/**
 * Regras da aba Conversas, puras e testadas sem banco.
 *
 * O serviço da VPS manda um sinal de vida a cada 30 s; sem sinal há mais de
 * 90 s, a tela diz que o Claude está desligado. A mensagem enviada nesse
 * intervalo fica guardada e é respondida quando ele voltar.
 */

export const SEGUNDOS_SEM_SINAL = 90;
export const TAMANHO_DO_TITULO = 60;

export type Mensagem = Pick<
  Tables<"conversation_messages">,
  "id" | "role" | "text" | "status" | "error" | "created_at"
>;

/** O que a lista de conversas precisa de cada uma. */
export type Conversa = Pick<
  Tables<"conversations">,
  "id" | "title" | "client_folder" | "updated_at"
>;

export function claudeLigado(ultimoSinal: string | null, agora: Date): boolean {
  if (!ultimoSinal) return false;
  const quando = new Date(ultimoSinal).getTime();
  if (Number.isNaN(quando)) return false;
  return agora.getTime() - quando <= SEGUNDOS_SEM_SINAL * 1000;
}

/** A primeira mensagem vira o título: numa linha só, e curta. */
export function tituloDaConversa(mensagem: string): string {
  const linha = mensagem.replace(/\s+/g, " ").trim();
  const letras = Array.from(linha);
  if (letras.length <= TAMANHO_DO_TITULO) return linha;
  return letras.slice(0, TAMANHO_DO_TITULO).join("").trimEnd() + "…";
}

export type Andamento = "livre" | "na-fila" | "respondendo";

export function andamento(mensagens: Mensagem[]): Andamento {
  if (mensagens.some((m) => m.status === "running")) return "respondendo";
  if (mensagens.some((m) => m.status === "pending")) return "na-fila";
  return "livre";
}

/** Enquanto houver fila ou resposta em andamento, "Enviar" fica desabilitado (D7). */
export function respondendo(mensagens: Mensagem[]): boolean {
  return andamento(mensagens) !== "livre";
}

/**
 * O que `criarConversa` devolve: além do estado de sempre, o id da conversa
 * nova, para a tela abri-la (no celular, sem isso, a pessoa voltaria à lista).
 * Mora aqui e não em `actions.ts`: um módulo `"use server"` só exporta funções.
 */
export type EstadoDaNovaConversa = ActionState & { conversaId?: string };

/** As frases da tela, exatas como no plano — o teste confere cada uma. */
export const CLAUDE_LIGADO = "Claude ligado";
export const CLAUDE_DESLIGADO =
  "Claude desligado — a mensagem fica guardada e será respondida quando ele voltar.";
export const NA_FILA = "Na fila…";
export const RESPONDENDO = "Respondendo…";
export const SEM_INTERNET = "Conversas precisam de internet.";
