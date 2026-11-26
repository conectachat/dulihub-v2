import { camposDoContrato, type PessoaDoContrato } from "@/lib/contrato/dados";
import { oQueFaltaParaOContrato, type InsumosDoContrato } from "@/lib/contrato/falta";
import { comTexto, frasesDe } from "@/lib/contrato/leitura";
import type { DadosDoContrato } from "@/lib/contrato/montagem";
import type { CorpoDoContrato } from "@/lib/contrato/nos";
import { fraseDoErro } from "@/lib/erros";
import { formaParaOClienteSchema } from "@/lib/forma-do-cliente";
import { formatarDia, hojeEmSaoPaulo } from "@/lib/formatar";
import { createClient } from "@/lib/supabase/server";

/**
 * O que o lead precisa saber do contrato (contrato, etapa A): a versão que já
 * existe e o que falta para gerar a primeira.
 *
 * Tudo com a sessão de quem abre a tela; a RLS decide o que se vê. Quem
 * grava é o banco (0072), que confere tudo de novo.
 */

export type VersaoDoContrato = {
  id: string;
  number: number;
  status: string;
  body: CorpoDoContrato;
  /** Como o banco devolveu, em texto: é a "versão lida" que volta na gravação. */
  updated_at: string;
  created_at: string;
};

/** A versão de maior número do negócio, ou nenhuma. */
export async function contratoDoNegocio(
  negocioId: string,
): Promise<{ versao: VersaoDoContrato | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contract_versions")
    .select("id, number, status, body, updated_at, created_at")
    .eq("opportunity_id", negocioId)
    .order("number", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return { versao: null, error: fraseDoErro(error) };
  if (!data) return { versao: null, error: null };
  return {
    versao: { ...data, body: Array.isArray(data.body) ? (data.body as unknown as CorpoDoContrato) : [] },
    error: null,
  };
}

/**
 * O negócio, visto da página do contrato: de quem é (para `podeEditar`), se
 * está aberto e o nome de quem assina. A RLS decide se ele aparece.
 */
export async function negocioDoContrato(negocioId: string): Promise<{
  negocio: { organization_id: string; owner_id: string | null; status: string; nome: string } | null;
  error: string | null;
}> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("opportunities")
    .select("organization_id, owner_id, status, person:people(full_name)")
    .eq("id", negocioId)
    .maybeSingle();

  if (error) return { negocio: null, error: fraseDoErro(error) };
  if (!data) return { negocio: null, error: null };
  const { person, ...resto } = data;
  return { negocio: { ...resto, nome: person?.full_name ?? "" }, error: null };
}

/**
 * Uma versão para o Word: o corpo gravado e o nome da pessoa, para o nome do
 * arquivo. Versão de outra organização volta como nenhuma, igual à que não
 * existe — quem filtra é a RLS.
 */
export async function versaoParaOWord(
  versaoId: string,
): Promise<{ versao: { body: CorpoDoContrato; nome: string } | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contract_versions")
    .select("body, negocio:opportunities(person:people(full_name))")
    .eq("id", versaoId)
    .maybeSingle();

  if (error) return { versao: null, error: fraseDoErro(error) };
  if (!data) return { versao: null, error: null };
  return {
    versao: {
      body: Array.isArray(data.body) ? (data.body as unknown as CorpoDoContrato) : [],
      nome: data.negocio?.person?.full_name ?? "",
    },
    error: null,
  };
}

/**
 * O último dia para assinar se o contrato for enviado hoje, em `AAAA-MM-DD`
 * (0072). É a regra do banco, não da tela: a prévia e o Word mostram o mesmo.
 */
export async function ultimoDiaParaAssinar(): Promise<{ dia: string | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ultimo_dia_para_assinar");
  if (error) return { dia: null, error: fraseDoErro(error) };
  if (!data) return { dia: null, error: "O prazo para assinar não veio do banco." };
  return { dia: data, error: null };
}

export type InsumosLidos = {
  insumos: InsumosDoContrato | null;
  /** Só quando nada falta. */
  dados: DadosDoContrato | null;
  /** A resposta da forma que o contrato vai usar (`p_resposta`). */
  resposta: string | null;
  /** O `updated_at` da pessoa, em texto (`p_pessoa_versao`). */
  pessoaVersao: string | null;
  /** O último dia para assinar, como DD/MM/AAAA, para mostrar. */
  validoAte: string | null;
  error: string | null;
};

const SEM_LEITURA = (error: string): InsumosLidos => ({
  insumos: null,
  dados: null,
  resposta: null,
  pessoaVersao: null,
  validoAte: null,
  error,
});

const CAMPOS_DA_PESSOA =
  "full_name, tax_id, national_id, national_id_issuer, email, phone_country_code, phone, address_street, address_number, address_complement, address_district, address_city, address_state, address_postal_code, marital_status, nationality, job_title, updated_at";

/**
 * Tudo o que o contrato lê, numa passada: o negócio e os vistos, a ficha, a
 * forma confirmada, o modelo e o prazo. `dados` só vem quando nada falta —
 * antes disso não há contrato para montar.
 *
 * A ficha é o link mais recente com `submitted_at` (por `created_at`), a
 * regra de `fichaRecebida`; a forma é a última resposta confirmada, na ordem
 * do banco (`answered_at`, `created_at` — do mais novo).
 */
export async function insumosDoNegocio(
  negocioId: string,
  { comDados = true }: { comDados?: boolean } = {},
): Promise<InsumosLidos> {
  const supabase = await createClient();

  const { data: negocio, error: erroDoNegocio } = await supabase
    .from("opportunities")
    .select(
      `organization_id, person_id, status,
       itens:opportunity_items(visa_name, position, created_at, visa_type_id, visa_types(name, contract_text))`,
    )
    .eq("id", negocioId)
    .maybeSingle();
  if (erroDoNegocio) return SEM_LEITURA(fraseDoErro(erroDoNegocio));
  if (!negocio) return SEM_LEITURA("Negócio não encontrado.");

  // A tela do lead só precisa de `insumos`: pessoa, resposta e prazo são de
  // quem monta o contrato (`comDados`), e um defeito neles não pode tirar a
  // tela do ar.
  const [pessoa, links, modelo, plano, prazo] = await Promise.all([
    comDados
      ? supabase.from("people").select(CAMPOS_DA_PESSOA).eq("id", negocio.person_id).maybeSingle()
      : null,
    supabase
      .from("registration_forms")
      .select("created_at, reviewed_at")
      .eq("person_id", negocio.person_id)
      .not("submitted_at", "is", null)
      .order("created_at", { ascending: false })
      .limit(1),
    supabase
      .from("contract_templates")
      .select("body, signer_name, signer_title, method_phrases")
      .eq("organization_id", negocio.organization_id)
      .maybeSingle(),
    supabase.from("payment_plans").select("id, status").eq("opportunity_id", negocioId).maybeSingle(),
    comDados ? supabase.rpc("ultimo_dia_para_assinar") : null,
  ]);

  const erro = pessoa?.error ?? links.error ?? modelo.error ?? plano.error ?? prazo?.error;
  if (erro) return SEM_LEITURA(fraseDoErro(erro));

  const formaConfirmada = plano.data?.status === "confirmada";
  const ficha = links.data?.[0] ?? null;
  const corpoDoModelo = modelo.data && Array.isArray(modelo.data.body) ? modelo.data.body : [];

  const itens = [...negocio.itens].sort(
    (a, b) => a.position - b.position || (a.created_at < b.created_at ? -1 : 1),
  );
  const insumos: InsumosDoContrato = {
    negocioAberto: negocio.status === "open",
    ficha: { recebida: ficha !== null, conferida: ficha?.reviewed_at != null },
    formaConfirmada,
    vistos: itens.map((item) => ({
      visa_name: item.visa_name,
      tipo: item.visa_types ? { contract_text: comTexto(item.visa_types.contract_text) } : null,
    })),
    modelo: corpoDoModelo.length > 0 ? { corpo: corpoDoModelo as unknown as CorpoDoContrato } : null,
  };

  const semDados: InsumosLidos = {
    insumos,
    dados: null,
    resposta: null,
    pessoaVersao: null,
    validoAte: null,
    error: null,
  };
  if (!comDados || !pessoa || !prazo) return semDados;

  if (!pessoa.data) return SEM_LEITURA("Contato não encontrado.");
  const ultimoDia = prazo.data;
  if (!ultimoDia) return SEM_LEITURA("O prazo para assinar não veio do banco.");

  const { data: respostas, error: erroDaResposta } = plano.data
    ? await supabase
        .from("payment_plan_responses")
        .select("id, snapshot")
        .eq("plan_id", plano.data.id)
        .in("decision", ["confirmada", "confirmada_pela_equipe"])
        .order("answered_at", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
    : { data: null, error: null };
  if (erroDaResposta) return SEM_LEITURA(fraseDoErro(erroDaResposta));
  const resposta = respostas?.[0] ?? null;

  const { updated_at: pessoaVersao, ...campos } = pessoa.data;
  const base: InsumosLidos = {
    ...semDados,
    resposta: resposta?.id ?? null,
    pessoaVersao,
    validoAte: formatarDia(ultimoDia),
  };

  if (oQueFaltaParaOContrato(insumos) !== null) return base;
  if (!resposta || !modelo.data) return SEM_LEITURA("A forma de pagamento confirmada não foi encontrada.");

  const forma = formaParaOClienteSchema.safeParse(resposta.snapshot);
  if (!forma.success) return SEM_LEITURA("A forma de pagamento confirmada veio num formato inesperado.");

  // Nada falta: todo visto tem tipo e texto. Um texto por tipo de visto, na
  // ordem do negócio (P6): dois itens do mesmo tipo não repetem a cláusula.
  const vistosDoTipo = new Set<string>();
  const servicos: CorpoDoContrato[] = [];
  itens.forEach((item, i) => {
    const chave = item.visa_type_id;
    if (chave && vistosDoTipo.has(chave)) return;
    if (chave) vistosDoTipo.add(chave);
    servicos.push(insumos.vistos[i].tipo?.contract_text ?? []);
  });

  return {
    ...base,
    dados: {
      campos: camposDoContrato(
        campos as PessoaDoContrato,
        { nome: modelo.data.signer_name ?? "", cargo: modelo.data.signer_title ?? "" },
        { hoje: hojeEmSaoPaulo(), validoAte: ultimoDia },
      ),
      servicos,
      forma: forma.data,
      frases: frasesDe(modelo.data.method_phrases),
    },
  };
}
