import type { Tables } from "@/lib/supabase/database.types";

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
