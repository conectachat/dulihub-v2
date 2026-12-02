import { emCentavos, emMoeda } from "@/lib/totals";

/**
 * Parcelas e métodos de pagamento, comuns ao Financeiro (cobrança manual) e à
 * forma de pagamento do negócio (entrega 4a). Moram em `lib/` porque uma
 * feature não importa de outra.
 */

export type ParcelaNova = { number: number; amount: number; due_on: string };

export const METODOS = ["pix", "boleto", "cartao", "transferencia", "cripto"] as const;

export type Metodo = (typeof METODOS)[number];

export const ROTULO_DO_METODO: Record<Metodo, string> = {
  pix: "Pix",
  boleto: "Boleto",
  cartao: "Cartão",
  transferencia: "Transferência",
  cripto: "Cripto",
};

/**
 * Soma meses a uma data `AAAA-MM-DD`, **grudando no último dia do mês**.
 *
 * O jeito ingênuo (`setMonth`) transforma 31 de janeiro em 3 de março, e a
 * parcela de fevereiro simplesmente deixa de existir — sem erro nenhum, que é
 * como esse defeito sobrevive.
 */
export function somarMeses(data: string, meses: number): string {
  const [ano, mes, dia] = data.slice(0, 10).split("-").map(Number);

  const alvo = new Date(Date.UTC(ano, mes - 1 + meses, 1));
  // Dia 0 do mês seguinte é o último dia do mês corrente.
  const ultimoDia = new Date(
    Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0),
  ).getUTCDate();

  alvo.setUTCDate(Math.min(dia, ultimoDia));
  return alvo.toISOString().slice(0, 10);
}

/**
 * As parcelas de uma cobrança, fechando a soma **por construção**.
 *
 * A sobra de centavos vai na primeira: 1000 em 3 vezes dá 333,34 + 333,33 +
 * 333,33. O app antigo dividia igual e conferia a soma na tela com tolerância
 * de dois centavos — conferir o que se podia garantir.
 */
export function gerarParcelas({
  total,
  quantidade,
  primeiroVencimento,
}: {
  total: number;
  quantidade: number;
  primeiroVencimento: string;
}): ParcelaNova[] {
  if (!Number.isInteger(quantidade) || quantidade < 1) {
    throw new Error("A cobrança precisa de ao menos uma parcela.");
  }

  const totalCent = emCentavos(total);
  const base = Math.floor(totalCent / quantidade);
  const sobra = totalCent - base * quantidade;

  return Array.from({ length: quantidade }, (_, i) => ({
    number: i + 1,
    amount: emMoeda(base + (i === 0 ? sobra : 0)),
    due_on: somarMeses(primeiroVencimento, i),
  }));
}
