import type { CorpoDoContrato } from "@/lib/contrato/nos";
import { METODOS, type Metodo } from "@/lib/parcelas";
import type { Json } from "@/lib/supabase/database.types";

/**
 * Como o modelo e o texto de cada visto chegam do banco (`jsonb`) à tela.
 *
 * Dois lugares leem o modelo — Configurações → Contrato e o cartão do lead — e
 * uma feature não importa de outra: a leitura mora aqui.
 */

/** O texto do visto; vazio ou fora do formato, "ainda não tem texto". */
export const comTexto = (v: Json | null): CorpoDoContrato | null =>
  Array.isArray(v) && v.length > 0 ? (v as unknown as CorpoDoContrato) : null;

/** As frases por método; chave desconhecida ou que não é texto é ignorada. */
export function frasesDe(bruto: Json): Partial<Record<Metodo, string>> {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return {};
  const frases: Partial<Record<Metodo, string>> = {};
  for (const metodo of METODOS) {
    const frase = bruto[metodo];
    if (typeof frase === "string") frases[metodo] = frase;
  }
  return frases;
}
