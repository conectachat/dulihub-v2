import type { SupabaseClient } from "@supabase/supabase-js";

import { traduzirErro } from "@/lib/erros";
import { formatarDia } from "@/lib/formatar";
import { ROTULO_DO_METODO, type Metodo } from "@/lib/parcelas";
import type { Database, Json, Tables } from "@/lib/supabase/database.types";
import { formatarMoeda } from "@/lib/totals";

/**
 * "Alterações" da cobrança (spec §5): quem mexeu em cobrança e parcela, e o
 * quê, lido de `receivable_changes`. Só o gatilho da 0074/0075 escreve ali.
 * Como os anexos, vai direto do navegador ao servidor, só com internet: a
 * tabela não entra no espelho.
 *
 * O registro guarda o e-mail de login (0075), que ninguém troca. A tela
 * mostra o nome **atual** do perfil quando quem fez ainda existe e tem nome;
 * senão, o e-mail guardado; "Sistema" sem login.
 */

type Banco = SupabaseClient<Database>;

/** `numero`: o da parcela na hora da linha (`numerosNaHora`); nulo na da cobrança. */
export type Alteracao = Tables<"receivable_changes"> & { quem: string; numero?: number };

type Campos = Record<string, Json | undefined>;

function campos(valor: Json | null): Campos {
  return valor && typeof valor === "object" && !Array.isArray(valor) ? valor : {};
}

const numero = (v: Json | undefined) => (typeof v === "number" ? v : undefined);
const texto = (v: Json | undefined) => (typeof v === "string" ? v : null);

/**
 * O nome do perfil é editável por qualquer um (`profiles_update_self`), então
 * sozinho dá para se passar por outra pessoa; o e-mail guardado vem de
 * `auth.users` e não. Os dois juntos.
 */
export function quemFez(linha: Tables<"receivable_changes">, nomes: Map<string, string>): string {
  const nome = (linha.changed_by && nomes.get(linha.changed_by)) || "";
  const email = linha.changed_by_email;
  if (nome && email) return `${nome} (${email})`;
  return nome || email || "Sistema";
}

/**
 * As alterações de uma cobrança, da mais nova para a mais antiga, com quem
 * fez e o número da parcela na hora. Os números atuais vêm do **servidor**,
 * como o registro: o espelho tem a edição ainda na fila (ou recusada, em
 * conflito) e pode não ter a renumeração de outro aparelho, e qualquer
 * diferença erraria o número de toda linha mais antiga, calada.
 */
export async function alteracoesDaCobranca(
  supabase: Banco,
  receivableId: string,
): Promise<{ alteracoes: Alteracao[]; error: string | null }> {
  const [{ data, error }, parcelas] = await Promise.all([
    supabase
      .from("receivable_changes")
      .select("*")
      .eq("receivable_id", receivableId)
      // `changed_at` se repete na mesma transação; `seq` desempata (0075).
      .order("changed_at", { ascending: false })
      .order("seq", { ascending: false }),
    supabase.from("installments").select("id, number").eq("receivable_id", receivableId),
  ]);
  if (error) return { alteracoes: [], error: traduzirErro(error) };
  if (parcelas.error) return { alteracoes: [], error: traduzirErro(parcelas.error) };

  const linhas = data ?? [];
  const ids = [...new Set(linhas.flatMap((l) => (l.changed_by ? [l.changed_by] : [])))];
  const nomes = new Map<string, string>();
  if (ids.length > 0) {
    // Sem o perfil (apagado, ou a RLS não mostra, ou a consulta falhou), o
    // e-mail guardado na hora já diz quem foi.
    const perfis = await supabase.from("profiles").select("id, full_name").in("id", ids);
    for (const p of perfis.data ?? []) {
      const nome = p.full_name?.trim();
      if (nome) nomes.set(p.id, nome);
    }
  }

  const numeros = numerosNaHora(
    linhas,
    new Map((parcelas.data ?? []).map((p) => [p.id, p.number])),
  );
  return {
    alteracoes: linhas.map((l) => ({ ...l, quem: quemFez(l, nomes), numero: numeros.get(l.id) })),
    error: null,
  };
}

/**
 * O número de cada parcela **na hora** de cada linha. O `update` grava só as
 * colunas que mudaram, então a baixa não traz o número. Volta do número atual
 * (o do servidor), da mais nova para a mais antiga, desfazendo cada
 * renumeração; a parcela que saiu traz o dela no `before`.
 */
export function numerosNaHora(
  alteracoes: Tables<"receivable_changes">[],
  atuais: Map<string, number>,
): Map<string, number> {
  const agora = new Map(atuais);
  const naHora = new Map<string, number>();
  for (const a of alteracoes) {
    if (!a.installment_id) continue;
    const antes = numero(campos(a.before).number);
    const n = numero(campos(a.after).number) ?? antes ?? agora.get(a.installment_id);
    if (n !== undefined) naHora.set(a.id, n);
    if (antes !== undefined) agora.set(a.installment_id, antes);
  }
  return naHora;
}

/**
 * A linha do registro em português. `quem` vem de `quemFez`; `numeroNaHora`,
 * de `numerosNaHora` (vale quando a linha não traz o número).
 */
export function fraseDaAlteracao(
  linha: Tables<"receivable_changes">,
  moeda: "BRL" | "USD",
  quem: string,
  numeroNaHora?: number,
): string {
  const antes = campos(linha.before);
  const depois = campos(linha.after);
  const dinheiro = (v: Json | undefined) => formatarMoeda(Number(v), moeda);
  const dia = (v: Json | undefined) => formatarDia(String(v));
  const forma = (v: Json | undefined) => ROTULO_DO_METODO[v as Metodo] ?? String(v);

  if (!linha.installment_id) {
    if (linha.operation === "insert") return `${quem} criou a cobrança`;
    if (linha.operation === "delete") return `${quem} excluiu a cobrança`;
    const partes: string[] = [];
    if ("title" in depois) partes.push(`renomeou a cobrança para ${texto(depois.title) ?? ""}`);
    if ("amount" in depois) {
      partes.push(`mudou o total de ${dinheiro(antes.amount)} para ${dinheiro(depois.amount)}`);
    }
    if (Object.keys(depois).some((k) => k !== "title" && k !== "amount")) {
      partes.push("alterou a cobrança");
    }
    return `${quem} ${partes.join(" e ")}`;
  }

  const n = numero(depois.number) ?? numero(antes.number) ?? numeroNaHora;
  const parcela = n === undefined ? "parcela" : `parcela ${n}`;

  if (linha.operation === "insert") {
    return `${quem} incluiu a ${parcela}: ${dinheiro(depois.amount)} ${forma(depois.method)} em ${dia(depois.due_on)}`;
  }
  if (linha.operation === "delete") return `${quem} removeu a ${parcela}`;

  if ("paid_on" in depois) {
    if (antes.paid_on == null) return `${quem} deu baixa na ${parcela} em ${dia(depois.paid_on)}`;
    if (depois.paid_on == null) return `${quem} desfez a baixa da ${parcela}`;
    return `${quem} mudou a data da baixa da ${parcela} de ${dia(antes.paid_on)} para ${dia(depois.paid_on)}`;
  }

  const de: string[] = [];
  const para: string[] = [];
  if ("amount" in depois) {
    de.push(dinheiro(antes.amount));
    para.push(dinheiro(depois.amount));
  }
  if ("method" in depois) {
    de.push(forma(antes.method));
    para.push(forma(depois.method));
  }
  if ("due_on" in depois) {
    if (de.length === 0) {
      return `${quem} mudou o vencimento da ${parcela} de ${dia(antes.due_on)} para ${dia(depois.due_on)}`;
    }
    de.push(`em ${dia(antes.due_on)}`);
    para.push(`em ${dia(depois.due_on)}`);
  }
  if (de.length > 0) return `${quem} mudou a ${parcela} de ${de.join(" ")} para ${para.join(" ")}`;

  if ("number" in depois) {
    return `${quem} mudou o número da parcela ${numero(antes.number)} para ${numero(depois.number)}`;
  }
  return `${quem} alterou a ${parcela}`;
}
