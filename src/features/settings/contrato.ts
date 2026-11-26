import type { SupabaseClient } from "@supabase/supabase-js";

import { falhou, gravou, type ActionState } from "@/lib/action-state";
import type { CorpoDoContrato } from "@/lib/contrato/nos";
import { traduzirErro } from "@/lib/erros";
import { METODOS, type Metodo } from "@/lib/parcelas";
import { caiuARede } from "@/lib/queda-de-rede";
import type { Database, Json } from "@/lib/supabase/database.types";

/**
 * O modelo do contrato (Configurações → Contrato).
 *
 * Fica fora do espelho de propósito: lê e grava pelo cliente do navegador, com
 * a sessão de quem clica e a RLS decidindo (só a gestão grava, 0072). Sem
 * internet a tela diz que precisa de internet.
 *
 * Quem grava confere a versão lida (`updated_at`): dois gestores editando ao
 * mesmo tempo não se sobrescrevem em silêncio.
 */

type Banco = SupabaseClient<Database>;

export type ModeloDoContrato = {
  corpo: CorpoDoContrato;
  assinante: { nome: string; cargo: string; email: string };
  frases: Partial<Record<Metodo, string>>;
  /** O `updated_at` lido, como texto. Nulo enquanto o modelo não existe. */
  versao: string | null;
};

export type VistoComTexto = { name: string; contract_text: CorpoDoContrato | null };

export const SEM_INTERNET = "Configurações → Contrato precisa de internet.";

/** Rede fora vira a frase da tela; o resto, a tradução de sempre. */
const fraseDoErro = (erro: Parameters<typeof traduzirErro>[0]) =>
  caiuARede(erro) ? SEM_INTERNET : traduzirErro(erro);

const MUDOU = "O modelo mudou enquanto você olhava. Atualize a página.";

const comTexto = (v: Json | null): CorpoDoContrato | null =>
  Array.isArray(v) && v.length > 0 ? (v as unknown as CorpoDoContrato) : null;

function frasesDe(bruto: Json): Partial<Record<Metodo, string>> {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return {};
  const frases: Partial<Record<Metodo, string>> = {};
  for (const metodo of METODOS) {
    const frase = bruto[metodo];
    if (typeof frase === "string") frases[metodo] = frase;
  }
  return frases;
}

export async function lerModeloDoContrato(
  supabase: Banco,
  organizationId: string,
): Promise<{ modelo: ModeloDoContrato | null; vistos: VistoComTexto[]; error: string | null }> {
  const [linha, vistos] = await Promise.all([
    supabase
      .from("contract_templates")
      .select("body, signer_name, signer_title, signer_email, method_phrases, updated_at")
      .eq("organization_id", organizationId)
      .maybeSingle(),
    supabase
      .from("visa_types")
      .select("name, contract_text")
      .eq("organization_id", organizationId)
      .order("position"),
  ]);

  const erro = linha.error ?? vistos.error;
  if (erro) return { modelo: null, vistos: [], error: fraseDoErro(erro) };

  const t = linha.data;
  return {
    modelo: t
      ? {
          corpo: Array.isArray(t.body) ? (t.body as unknown as CorpoDoContrato) : [],
          assinante: { nome: t.signer_name ?? "", cargo: t.signer_title ?? "", email: t.signer_email ?? "" },
          frases: frasesDe(t.method_phrases),
          versao: t.updated_at,
        }
      : null,
    vistos: (vistos.data ?? []).map((v) => ({ name: v.name, contract_text: comTexto(v.contract_text) })),
    error: null,
  };
}

export async function salvarModeloDoContrato(
  supabase: Banco,
  organizationId: string,
  modelo: ModeloDoContrato,
): Promise<ActionState & { versao?: string }> {
  const frases: Record<string, string> = {};
  for (const metodo of METODOS) {
    const frase = modelo.frases[metodo]?.trim();
    if (frase) frases[metodo] = frase;
  }
  const campos = {
    body: modelo.corpo as unknown as Json,
    signer_name: modelo.assinante.nome.trim() || null,
    signer_title: modelo.assinante.cargo.trim() || null,
    signer_email: modelo.assinante.email.trim() || null,
    method_phrases: frases,
  };

  if (modelo.versao === null) {
    const { data, error } = await supabase
      .from("contract_templates")
      .insert({ organization_id: organizationId, ...campos })
      .select("updated_at")
      .single();
    if (error) return falhou(error.code === "23505" ? MUDOU : fraseDoErro(error));
    return { ...gravou(), versao: data.updated_at };
  }

  const { data, error } = await supabase
    .from("contract_templates")
    .update(campos)
    .eq("organization_id", organizationId)
    .eq("updated_at", modelo.versao)
    .select("updated_at");
  if (error) return falhou(fraseDoErro(error));
  const [linha] = data ?? [];
  if (!linha) return falhou(MUDOU);
  return { ...gravou(), versao: linha.updated_at };
}
