"use client";

import type { z } from "zod";

import { falhou, gravou, type ActionState } from "@/lib/action-state";
import { novoId } from "@/lib/id";
import type { BancoLocal } from "@/lib/local/banco";
import { armazemDaFila, type BancoDaFila } from "@/lib/local/banco-da-fila";
import { lerTabela, pendentesDaFila } from "@/lib/local/leitura";
import { dependeDe, enfileirar, enfileirarJuntos, type ItemDaFila } from "@/lib/local/fila";
import { organizacaoLocal } from "@/lib/local/organizacao-local";
import { motivoDoPrazo, validadeDoEspelho } from "@/lib/local/sessao";
import {
  bancoDoUsuario,
  filaDoUsuario,
  sincronizarAgora,
  ultimaSincronia,
} from "@/lib/local/sincronizador";
import { usuarioLocal } from "@/lib/local/usuario";
import { formatarDia, hojeEmSaoPaulo } from "@/lib/formatar";

import { cobrancasDoContato } from "./consultas-locais";
import { paraEnvio } from "@/lib/plano-de-parcelas";
import type { Tables } from "@/lib/supabase/database.types";
import { baixaSchema, cobrancaSchema, parcelasSchema, vencimentoSchema } from "./schema";

/**
 * As gravações do a receber, feitas **no aparelho**.
 *
 * Mesmo caminho da Configuração: valida, grava na fila, pede a sincronia.
 * A tela não fica sabendo se há internet.
 *
 * A cobrança e as parcelas dela sobem **num passo só**, uma função do banco
 * (`criar_cobranca`, `reprogramar_cobranca`) que grava tudo ou nada. Com um
 * passo por linha, a recusa da terceira deixava as duas primeiras gravadas.
 */

const SEM_ESPELHO =
  "Este aparelho ainda não baixou seus dados. Conecte-se uma vez antes de gravar.";

const SEM_SESSAO = "Sua sessão terminou neste aparelho. Entre de novo.";

type Contexto = {
  userId: string;
  organizationId: string;
  banco: BancoLocal;
  fila: BancoDaFila;
};

async function contexto(): Promise<Contexto | { erro: string }> {
  const { userId } = await usuarioLocal();
  if (!userId) return { erro: SEM_SESSAO };

  const banco = bancoDoUsuario(userId);
  const fila = filaDoUsuario(userId);
  const organizationId = await organizacaoLocal(banco, userId);
  if (!organizationId) return { erro: SEM_ESPELHO };

  const validade = validadeDoEspelho(await ultimaSincronia(userId));
  if (!validade.podeGravar) return { erro: motivoDoPrazo(validade, "gravar") };

  return { userId, organizationId, banco, fila };
}

async function naFila(ctx: Contexto): Promise<ItemDaFila[]> {
  return armazemDaFila(ctx.fila).listar();
}

async function gravarLocal(
  ctx: Contexto,
  ...novas: Parameters<typeof enfileirar>[1][]
): Promise<ActionState> {
  try {
    await enfileirarJuntos(armazemDaFila(ctx.fila), novas);
  } catch (erro) {
    return falhou(
      `Não foi possível guardar a alteração neste aparelho. ${
        erro instanceof Error ? erro.message : ""
      }`.trim(),
    );
  }

  void sincronizarAgora(ctx.userId);
  return gravou();
}

const FORMATO = "A cobrança veio num formato inválido.";

/** O que distingue as duas cobranças na lista, quando há uma por moeda. */
const SUFIXO: Record<string, string> = { USD: " (US$)", BRL: " (R$)" };

/** Os campos cujo erro é de uma parte, e não da cobrança inteira. */
const DA_PARTE = ["amount", "list_amount", "parcelas"];

/**
 * As partes da janela, uma por moeda, em campos repetidos do mesmo nome e na
 * ordem da tela. Quem conta as partes é `parcelas`. Nulo: não é um envio que
 * a janela faça.
 */
function partesDoFormulario(formData: FormData) {
  const amounts = formData.getAll("amount");
  const tabelas = formData.getAll("list_amount");
  const moedas = formData.getAll("currency");
  const planos = formData.getAll("parcelas");

  const n = planos.length;
  if (n > 2 || amounts.length !== n) return null;
  if (tabelas.length !== 0 && tabelas.length !== n) return null;
  // Com uma parte, a moeda pode faltar (vale real); com duas, não.
  if (moedas.length !== n && !(n < 2 && moedas.length === 0)) return null;

  return Array.from({ length: Math.max(n, 1) }, (_, i) => ({
    amount: amounts[i] ?? null,
    list_amount: tabelas[i] ?? null,
    currency: String(moedas[i] ?? "BRL"),
    parcelas: planos[i] ?? null,
  }));
}

/**
 * Uma cobrança por parte: com duas moedas são duas cobranças independentes,
 * guardadas juntas neste aparelho (ou as duas, ou nenhuma).
 */
export async function criarCobranca(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const partes = partesDoFormulario(formData);
  if (!partes) return falhou(FORMATO);
  const duas = partes.length === 2;

  // O nome é conferido antes do sufixo: depois dele, um nome em branco já não
  // parece em branco, e o limite digitável é menor que o do banco.
  const nome = String(formData.get("title") ?? "").trim();
  if (duas) {
    if (!nome) return falhou("Informe o que está sendo cobrado");
    const limite = 120 - Math.max(...Object.values(SUFIXO).map((s) => s.length));
    if (nome.length > limite) {
      return falhou(`O nome da cobrança é longo demais. Use até ${limite} caracteres.`);
    }
    if (partes[0].currency === partes[1].currency) {
      return falhou("Cada parte precisa de uma moeda diferente.");
    }
  }

  const cobrancas: z.output<typeof cobrancaSchema>[] = [];
  for (const [i, parte] of partes.entries()) {
    const parsed = cobrancaSchema.safeParse({
      ...parte,
      person_id: formData.get("person_id"),
      title: duas ? `${nome}${SUFIXO[parte.currency] ?? ""}` : formData.get("title"),
      project_id: formData.get("project_id"),
    });
    if (!parsed.success) {
      const [erro] = parsed.error.issues;
      const prefixo = duas && DA_PARTE.includes(String(erro.path[0])) ? `Parte ${i + 1}: ` : "";
      return falhou(`${prefixo}${erro.message}`);
    }
    cobrancas.push(parsed.data);
  }

  const ctx = await contexto();
  if ("erro" in ctx) return falhou(ctx.erro);

  // A organização é a da pessoa, não a de quem clicou (I24): cliente de
  // parceiro cobrado pela Duli continua do parceiro. A função tira a mesma
  // no banco; aqui ela serve à sobreposição (D3).
  const pessoas = await lerTabela(ctx.banco, "people", await pendentesDaFila(ctx.fila));
  const organizacao = pessoas.find((p) => p.id === cobrancas[0].person_id)?.organization_id;
  if (typeof organizacao !== "string") return falhou("Cliente não encontrado neste aparelho.");

  const novas = cobrancas.map((dados) => {
    const id = novoId();
    return {
      alvo: id,
      rotulo: `Criar a cobrança ${dados.title}`,
      passos: [
        {
          tipo: "rpc" as const,
          nome: "criar_cobranca",
          args: {
            p_cobranca: {
              id,
              organization_id: organizacao,
              person_id: dados.person_id,
              project_id: dados.project_id,
              title: dados.title,
              amount: dados.amount,
              list_amount: dados.list_amount,
              currency: dados.currency,
            },
            p_parcelas: paraEnvio(dados.parcelas, organizacao),
          },
        },
      ],
    };
  });
  return gravarLocal(ctx, ...novas);
}

/**
 * Corrige o plano de parcelas de uma cobrança: o plano inteiro sobe num passo
 * só (`reprogramar_cobranca`), tudo-ou-nada. A conta é a mesma da criação; as
 * regras de parcela paga ficam com a função, que tem a baixa mais recente.
 */
export async function editarParcelas(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = parcelasSchema.safeParse({
    id: formData.get("id"),
    amount: formData.get("amount"),
    parcelas: formData.get("parcelas"),
  });
  if (!parsed.success) return falhou(parsed.error.issues[0].message);
  const { id, amount, parcelas } = parsed.data;

  const ctx = await contexto();
  if ("erro" in ctx) return falhou(ctx.erro);

  const itens = await pendentesDaFila(ctx.fila);
  const [cobrancas, atuais] = await Promise.all([
    lerTabela(ctx.banco, "receivables", itens),
    lerTabela(ctx.banco, "installments", itens),
  ]);
  const cobranca = cobrancas.find((c) => c.id === id);
  if (!cobranca) return falhou("Cobrança não encontrada neste aparelho.");

  const envio = paraEnvio(parcelas, cobranca.organization_id as string);
  const antes = new Map(
    atuais.filter((p) => p.receivable_id === id).map((p) => [p.id, p]),
  );
  const igual =
    amount === cobranca.amount &&
    envio.length === antes.size &&
    envio.every((p) => {
      const a = antes.get(p.id);
      return a && a.amount === p.amount && a.due_on === p.due_on && a.method === p.method;
    });
  // Nada mudou: nada a subir, nem atividade a registrar.
  if (igual) return gravou();

  return gravarLocal(ctx, {
    alvo: id,
    depende: dependeDe(itens, id),
    rotulo: `Alterar as parcelas de ${cobranca.title}`,
    passos: [
      {
        tipo: "rpc",
        nome: "reprogramar_cobranca",
        args: {
          p_id: id,
          p_amount: amount,
          p_parcelas: envio,
          // A hora da edição, não a da subida (como no vencimento).
          p_ocorrido_em: new Date().toISOString(),
        },
      },
    ],
  });
}

/**
 * Quem mexe numa parcela espera a parcela **e** a cobrança dela: uma parcela
 * criada por `criar_cobranca`/`reprogramar_cobranca` ainda na fila só existe
 * no alvo da cobrança. Sem isso, com a função recusada, a baixa cairia com a
 * frase genérica, e não com "depende de uma alteração recusada".
 */
export function dependenciasDaParcela(
  itens: ItemDaFila[],
  parcela: { id: string; receivable_id: string },
): string[] {
  return [...dependeDe(itens, parcela.id), ...dependeDe(itens, parcela.receivable_id)];
}

export async function renomearCobranca(formData: FormData): Promise<ActionState> {
  const id = formData.get("id");
  if (typeof id !== "string") return falhou("Cobrança não informada.");

  const title = formData.get("title");
  if (typeof title !== "string" || !title.trim()) {
    return falhou("Informe o nome da cobrança.");
  }

  const ctx = await contexto();
  if ("erro" in ctx) return falhou(ctx.erro);

  return gravarLocal(ctx, {
    alvo: id,
    depende: dependeDe(await naFila(ctx), id),
    rotulo: `Renomear a cobrança para ${title.trim()}`,
    passos: [{ tipo: "update", tabela: "receivables", id, patch: { title: title.trim() } }],
  });
}

/**
 * Exclui a cobrança; as parcelas vão em cascata no servidor.
 *
 * Um delete só, o da cobrança. Desde a 0048, apagar direto uma parcela com
 * anexo é recusado ("Remova os anexos antes."): com um delete por parcela, a
 * recusa da segunda deixaria a cobrança pela metade. Assim a recusa vem
 * inteira, como um conflito só.
 *
 * Na tela, as parcelas somem junto porque a leitura local descarta parcela
 * sem cobrança (`consultas-locais.ts`); a lápide de cada uma chega na
 * sincronia seguinte.
 */
export async function excluirCobranca(formData: FormData): Promise<ActionState> {
  const id = formData.get("id");
  const personId = formData.get("person_id");
  if (typeof id !== "string" || typeof personId !== "string") {
    return falhou("Cobrança não informada.");
  }

  const ctx = await contexto();
  if ("erro" in ctx) return falhou(ctx.erro);

  const cobranca = (
    await cobrancasDoContato(ctx.banco, ctx.fila, personId, hojeEmSaoPaulo())
  ).find((c) => c.id === id);
  if (!cobranca) return falhou("Cobrança não encontrada neste aparelho.");

  return gravarLocal(ctx, {
    alvo: id,
    depende: dependeDe(await naFila(ctx), id),
    rotulo: `Excluir a cobrança ${cobranca.title}`,
    passos: [{ tipo: "delete", tabela: "receivables", id }],
  });
}

/**
 * Dar baixa: o que entrou, quando, e por quanto estava o câmbio.
 *
 * A cotação fica **na parcela**, não no cabeçalho da cobrança. O que entrou
 * no caixa depende do dia em que entrou; guardar a cotação em cima faz o
 * histórico inteiro mudar quando o dólar muda — foi o que aconteceu no app
 * antigo.
 *
 * Em dólar a cotação é opcional (24/nov): sem ela, a parcela fica paga em
 * US$ e fora do recebido em reais — o dinheiro ficou em dólar e é convertido
 * depois, juntando vários.
 */
export async function darBaixa(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = baixaSchema.safeParse({
    id: formData.get("id"),
    receivable_id: formData.get("receivable_id"),
    paid_on: formData.get("paid_on"),
    paid_rate: formData.get("paid_rate"),
    moeda: formData.get("moeda"),
  });
  if (!parsed.success) return falhou(parsed.error.issues[0].message);

  const { id, receivable_id, paid_on, paid_rate, moeda } = parsed.data;
  const ctx = await contexto();
  if ("erro" in ctx) return falhou(ctx.erro);

  return gravarLocal(ctx, {
    alvo: id,
    depende: dependenciasDaParcela(await naFila(ctx), { id, receivable_id }),
    rotulo: `Dar baixa na parcela de ${formatarDia(paid_on)}`,
    passos: [
      {
        tipo: "update",
        tabela: "installments",
        id,
        // Em real a cotação é nula, e o banco recusa cotação sem pagamento.
        patch: { paid_on, paid_rate: moeda === "BRL" ? null : paid_rate },
      },
    ],
  });
}

/** Desfaz a baixa — a parcela volta a aparecer em aberto. */
export async function desfazerBaixa(formData: FormData): Promise<ActionState> {
  const id = formData.get("id");
  const receivable_id = formData.get("receivable_id");
  if (typeof id !== "string" || typeof receivable_id !== "string") {
    return falhou("Parcela não informada.");
  }

  const ctx = await contexto();
  if ("erro" in ctx) return falhou(ctx.erro);

  return gravarLocal(ctx, {
    alvo: id,
    depende: dependenciasDaParcela(await naFila(ctx), { id, receivable_id }),
    rotulo: "Desfazer a baixa de uma parcela",
    passos: [
      {
        tipo: "update",
        tabela: "installments",
        id,
        // A cotação sai junto: ela só faz sentido com pagamento, e o banco
        // tem um check dizendo isso.
        patch: { paid_on: null, paid_rate: null },
      },
    ],
  });
}

/**
 * Mudar o vencimento de uma parcela em aberto (24/nov): o cliente combinou
 * pagar depois. A situação da parcela sai de `due_on` (não é guardada, 0033),
 * então ela deixa de aparecer atrasada no Financeiro e na Início.
 *
 * O histórico do cliente guarda a data de antes, no **mesmo** item da fila:
 * sobem juntos, e se o servidor recusar um, o item inteiro fica em conflito
 * com o motivo. A parcela, a cobrança e a data de antes vêm do aparelho (com
 * a fila por cima), para funcionar sem internet.
 */
export async function mudarVencimento(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = vencimentoSchema.safeParse({
    id: formData.get("id"),
    due_on: formData.get("due_on"),
  });
  if (!parsed.success) return falhou(parsed.error.issues[0].message);
  const { id, due_on } = parsed.data;

  const ctx = await contexto();
  if ("erro" in ctx) return falhou(ctx.erro);

  const itens = await pendentesDaFila(ctx.fila);
  const [parcelas, cobrancas] = await Promise.all([
    lerTabela(ctx.banco, "installments", itens),
    lerTabela(ctx.banco, "receivables", itens),
  ]);
  const parcela = (parcelas as Tables<"installments">[]).find((p) => p.id === id);
  const cobranca = parcela
    ? (cobrancas as Tables<"receivables">[]).find((c) => c.id === parcela.receivable_id)
    : undefined;
  if (!parcela || !cobranca) return falhou("Parcela não encontrada neste aparelho.");
  if (parcela.paid_on) return falhou("Parcela paga não muda de vencimento.");

  // A mesma data: nada a gravar, nada a contar no histórico.
  if (parcela.due_on === due_on) return gravou();

  return gravarLocal(ctx, {
    alvo: id,
    depende: dependenciasDaParcela(itens, parcela),
    rotulo: `Mudar o vencimento da parcela ${parcela.number} para ${formatarDia(due_on)}`,
    passos: [
      { tipo: "update", tabela: "installments", id, patch: { due_on } },
      {
        tipo: "insert",
        tabela: "activities",
        linha: {
          id: novoId(),
          organization_id: parcela.organization_id,
          person_id: cobranca.person_id,
          type: "vencimento_alterado",
          description: `Vencimento da parcela ${parcela.number} de ${cobranca.title} mudado de ${formatarDia(parcela.due_on)} para ${formatarDia(due_on)}`,
          // A hora da mudança, não a da subida: offline, o banco carimbaria
          // o dia em que a fila sincronizou.
          occurred_at: new Date().toISOString(),
          created_by: ctx.userId,
        },
      },
    ],
  });
}
