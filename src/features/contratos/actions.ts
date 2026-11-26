"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { falhou, gravou, type ActionState } from "@/lib/action-state";
import { traduzirErro } from "@/lib/erros";
import { oQueFaltaParaOContrato } from "@/lib/contrato/falta";
import { montarContrato, regerarPecas } from "@/lib/contrato/montagem";
import type { CorpoDoContrato } from "@/lib/contrato/nos";
import { contextoAtual } from "@/lib/organizacao";
import { caiuARede } from "@/lib/queda-de-rede";
import type { Json } from "@/lib/supabase/database.types";

import { insumosDoNegocio } from "./queries";

/**
 * Gerar, salvar e gerar de novo o contrato (contrato, etapa A).
 *
 * Quem grava são as funções da 0072, que conferem tudo de novo (dono ou
 * gestão, negócio aberto, ficha conferida, forma confirmada, e que a ficha e a
 * forma são as que a tela leu). A frase do banco volta como está; aqui só se
 * monta o corpo, no servidor, com o que o banco tem agora.
 *
 * A "versão lida" é o `updated_at` que a tela viu, em texto, como o banco o
 * devolveu — microssegundos contam, então nunca passa por `Date`.
 */

const FORMATO = "O contrato veio num formato inválido.";
const MUDOU = "O contrato mudou enquanto você olhava. Atualize a página.";
const SEM_REDE = "Sem conexão com o servidor. Tente de novo.";

const uuid = z.string().uuid();
const texto = z.string().min(1);

/** O corpo é uma lista de nós; o que é só um objeto, ou uma lista vazia, não é contrato. */
const corpoSchema = z.array(z.record(z.string(), z.unknown())).min(1);

const frase = (erro: Parameters<typeof traduzirErro>[0] & Parameters<typeof caiuARede>[0]) =>
  caiuARede(erro) ? SEM_REDE : traduzirErro(erro);

/** O lead e a página do contrato, de qualquer negócio: as duas rotas dinâmicas. */
function revalidar() {
  revalidatePath("/crm/[id]", "page");
  revalidatePath("/crm/[id]/contrato", "page");
}

function negocioDo(formData: FormData): string | null {
  const negocio = formData.get("negocio");
  return uuid.safeParse(negocio).success ? (negocio as string) : null;
}

export async function gerarContrato(
  _anterior: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const negocio = negocioDo(formData);
  if (!negocio) return falhou("Negócio não informado.");

  const lido = await insumosDoNegocio(negocio);
  if (lido.error) return falhou(lido.error);
  const falta = lido.insumos ? oQueFaltaParaOContrato(lido.insumos) : null;
  if (falta) return falhou(falta);
  if (!lido.insumos?.modelo || !lido.dados || !lido.resposta || !lido.pessoaVersao) {
    return falhou("Não foi possível ler o que o contrato precisa. Atualize a página.");
  }

  const { supabase, error: erroDoContexto } = await contextoAtual();
  if (erroDoContexto) return falhou(erroDoContexto);

  const { error } = await supabase.rpc("gerar_contrato", {
    p_negocio: negocio,
    p_corpo: montarContrato(lido.insumos.modelo.corpo, lido.dados) as unknown as Json,
    p_resposta: lido.resposta,
    p_pessoa_versao: lido.pessoaVersao,
  });
  if (error) return falhou(frase(error));

  revalidar();
  return gravou();
}

export async function salvarContrato(
  _anterior: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const versao = uuid.safeParse(formData.get("versao"));
  if (!versao.success) return falhou(MUDOU);
  const lida = texto.safeParse(formData.get("versao_lida"));
  if (!lida.success) return falhou(MUDOU);

  let bruto: unknown;
  try {
    bruto = JSON.parse(String(formData.get("corpo") ?? ""));
  } catch {
    return falhou(FORMATO);
  }
  const corpo = corpoSchema.safeParse(bruto);
  if (!corpo.success) return falhou(FORMATO);

  const { supabase, error: erroDoContexto } = await contextoAtual();
  if (erroDoContexto) return falhou(erroDoContexto);

  const { error } = await supabase.rpc("editar_contrato", {
    p_versao: versao.data,
    p_versao_lida: lida.data,
    p_corpo: corpo.data as unknown as Json,
  });
  if (error) return falhou(frase(error));

  revalidar();
  return gravou();
}

/**
 * "Gerar de novo": recalcula as peças (campos da ficha, serviços, pagamento)
 * da versão gravada com os dados de agora; o texto livre em volta fica.
 */
export async function gerarDeNovo(
  _anterior: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const negocio = negocioDo(formData);
  if (!negocio) return falhou("Negócio não informado.");
  const versao = uuid.safeParse(formData.get("versao"));
  if (!versao.success) return falhou(MUDOU);
  const lida = texto.safeParse(formData.get("versao_lida"));
  if (!lida.success) return falhou(MUDOU);

  const { supabase, error: erroDoContexto } = await contextoAtual();
  if (erroDoContexto) return falhou(erroDoContexto);

  // A versão tem de ser deste negócio: o corpo que se recalcula é o dela.
  const { data: gravada, error: erroDaLeitura } = await supabase
    .from("contract_versions")
    .select("id, body")
    .eq("id", versao.data)
    .eq("opportunity_id", negocio)
    .maybeSingle();
  if (erroDaLeitura) return falhou(frase(erroDaLeitura));
  if (!gravada || !Array.isArray(gravada.body)) return falhou(MUDOU);

  const lido = await insumosDoNegocio(negocio);
  if (lido.error) return falhou(lido.error);
  const falta = lido.insumos ? oQueFaltaParaOContrato(lido.insumos) : null;
  if (falta) return falhou(falta);
  if (!lido.dados || !lido.resposta || !lido.pessoaVersao) {
    return falhou("Não foi possível ler o que o contrato precisa. Atualize a página.");
  }

  const { error } = await supabase.rpc("regerar_contrato", {
    p_versao: versao.data,
    p_versao_lida: lida.data,
    p_corpo: regerarPecas(gravada.body as unknown as CorpoDoContrato, lido.dados) as unknown as Json,
    p_resposta: lido.resposta,
    p_pessoa_versao: lido.pessoaVersao,
  });
  if (error) return falhou(frase(error));

  revalidar();
  return gravou();
}
