import { z } from "zod";

import { erroDoValorDigitado, parseCotacao, parseMoney } from "@/lib/numbers";
import { METODOS } from "@/lib/parcelas";
import { erroDoPlano, type LinhaDoPlano } from "@/lib/plano-de-parcelas";

/**
 * O que vale como entrada no a receber — puro, e o mesmo dos dois lados.
 *
 * `parseMoney` existe porque duas cópias antigas tiravam todos os pontos e
 * trocavam vírgula por ponto, transformando `2000.00` em `200000`: cem vezes
 * o valor, gravado em silêncio num campo que vira cobrança.
 */

// O texto cru é conferido antes de virar número: depois de `parseMoney`,
// "3000,500" já é três milhões e não há como saber o que foi digitado.
const dinheiro = z
  .string()
  .nullish()
  .transform((texto, ctx) => {
    const erro = erroDoValorDigitado(texto);
    if (erro) {
      ctx.addIssue({ code: "custom", message: erro });
      return z.NEVER;
    }
    return parseMoney(texto);
  });

/** Opcional: vazio é nulo; preenchido, tem de ser um valor que se guarda. */
const valorDeTabela = z
  .string()
  .nullish()
  .transform((texto, ctx) => {
    const n = parseMoney(texto);
    if (texto?.trim() && (n === null || erroDoValorDigitado(texto))) {
      ctx.addIssue({ code: "custom", message: "Confira o valor de tabela." });
      return z.NEVER;
    }
    return n;
  });

const dataISO = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data do primeiro vencimento");

/** A frase do banco (0076/0077) para o que não é um plano de parcelas. */
const FORMATO = "A cobrança veio num formato inválido.";

const parcelaDoEnvio = z.object({
  id: z.string().uuid(),
  amount: z.number().finite(),
  due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  method: z.enum(METODOS),
});

// `parseMoney` lê "333,335" como milhar; com quatro casas não há leitura dupla.
const comoDigitado = (n: number) => String(n).replace(".", ",").replace(/(,\d{3})$/, "$10");

/**
 * O campo `parcelas`: o texto JSON de `paraEnvio`, de volta a linhas da
 * tabela, para `erroDoPlano` conferir com as frases do banco. A organização
 * que vier é ignorada: quem a põe é a ação, tirada da pessoa.
 */
const plano = z.unknown().transform((texto, ctx): LinhaDoPlano[] => {
  let lido: unknown = null;
  try {
    if (typeof texto === "string") lido = JSON.parse(texto);
  } catch {}
  const lista = z.array(parcelaDoEnvio).safeParse(lido);
  if (!lista.success) {
    ctx.addIssue({ code: "custom", message: FORMATO });
    return z.NEVER;
  }
  return lista.data.map((p) => ({
    chave: p.id,
    id: p.id,
    amount: comoDigitado(p.amount),
    due_on: p.due_on,
    method: p.method,
    paga: false,
    paidOn: null,
    temAnexo: false,
  }));
});

const valorDaCobranca = (d: { amount: number | null }) => d.amount !== null && d.amount > 0;

const planoFecha = (d: { amount: number | null; parcelas: LinhaDoPlano[] }, ctx: z.RefinementCtx) => {
  const erro = erroDoPlano(d.amount ?? 0, d.parcelas);
  if (erro) ctx.addIssue({ code: "custom", message: erro, path: ["parcelas"] });
};

export const cobrancaSchema = z
  .object({
    person_id: z.string().uuid("Cliente não informado"),
    project_id: z
      .string()
      .nullish()
      .transform((v) => (typeof v === "string" && v ? v : null)),
    title: z
      .string()
      .trim()
      .min(1, "Informe o que está sendo cobrado")
      .max(120, "O nome da cobrança é longo demais. Use até 120 caracteres."),
    amount: dinheiro,
    list_amount: valorDeTabela,
    currency: z.enum(["BRL", "USD"]).default("BRL"),
    parcelas: plano,
  })
  .refine(valorDaCobranca, { message: "Informe o valor da cobrança", path: ["amount"] })
  // Desconto é abater. Valor de tabela menor que o cobrado seria acréscimo
  // disfarçado, e o banco recusaria depois — melhor recusar na frente de quem
  // digitou.
  .refine((d) => d.list_amount === null || d.list_amount >= (d.amount ?? 0), {
    message: "O valor de tabela não pode ser menor que o valor cobrado",
    path: ["list_amount"],
  })
  .superRefine(planoFecha)
  .transform((d) => ({ ...d, amount: d.amount as number }));

/** Editar parcelas: o total (fixo, ou mudado de propósito) e o plano inteiro. */
export const parcelasSchema = z
  .object({
    id: z.string().uuid("Cobrança não informada"),
    amount: dinheiro,
    parcelas: plano,
  })
  .refine(valorDaCobranca, { message: "Informe o valor da cobrança", path: ["amount"] })
  .superRefine(planoFecha)
  .transform((d) => ({ ...d, amount: d.amount as number }));

export const baixaSchema = z
  .object({
    id: z.string().uuid("Parcela não informada"),
    receivable_id: z.string().min(1, "Parcela não informada"),
    paid_on: dataISO,
    // Cotação tem regra própria: "5,425" é cinco e quatrocentos e vinte e
    // cinco milésimos, não milhar (G3). Lida abaixo, depois de saber se veio
    // texto: digitado e ilegível não pode virar "sem cotação" calado.
    paid_rate: z.string().nullish(),
    moeda: z.enum(["BRL", "USD"]),
  })
  .transform((d) => ({
    ...d,
    digitada: Boolean(d.paid_rate?.trim()),
    paid_rate: parseCotacao(d.paid_rate),
  }))
  // Em dólar a cotação é opcional (24/nov): o dinheiro pode ficar em dólar
  // (Nomad, C6 Global, Binance) e ser convertido depois, juntando vários — não
  // há cotação do dia. Sem ela, a parcela fica paga em US$ e fora do recebido
  // em reais (`recebidoNoMes`), em vez de inventar quanto entrou.
  //
  // Digitada, tem de ser de verdade: zero o banco recusa (0063), e um dólar
  // nunca valeu cem reais — passou disso, foi dígito a mais ou separador
  // trocado, e o erro iria direto para o fechamento do mês.
  .refine((d) => (d.paid_rate === null ? !d.digitada : d.paid_rate > 0 && d.paid_rate < 100), {
    message: "Cotação fora do normal — confira (ex.: 5,42)",
    path: ["paid_rate"],
  })
  .transform(({ id, receivable_id, paid_on, paid_rate, moeda }) => ({ id, receivable_id, paid_on, paid_rate, moeda }));

/**
 * Mudar o vencimento de uma parcela em aberto (24/nov): o cliente combinou
 * pagar depois, e a parcela não pode aparecer como atrasada.
 */
export const vencimentoSchema = z.object({
  id: z.string().uuid("Parcela não informada"),
  due_on: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe o novo vencimento"),
});
