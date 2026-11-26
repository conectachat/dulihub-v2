import type { FormaParaOCliente, ParteParaOCliente } from "@/lib/forma-do-cliente";
import { formatarDia } from "@/lib/formatar";
import type { Metodo } from "@/lib/parcelas";
import { somarItensPorMoeda } from "@/lib/totals";

import { valorPorExtenso } from "./extenso";
import { pecaDeCampo, type CorpoDoContrato, type NoDoContrato } from "./nos";

type Moeda = "BRL" | "USD";

/** Sempre com centavos ("US$ 6.000,00"): em contrato o valor não some com o ",00". */
function moeda(valor: number, m: Moeda): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: m,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(valor)
    .replace(/ /g, " ");
}

/** "US$ 6.000,00 (seis mil dólares)". */
const comExtenso = (valor: number, m: Moeda) => `${moeda(valor, m)} (${valorPorExtenso(valor, m)})`;

const paragrafo = (texto: string): NoDoContrato => ({ type: "p", children: [{ text: texto }] });

/** Item de lista no formato do `ListKit` (lista indentada, não `ul/li`). */
const item = (texto: string): NoDoContrato => ({
  type: "p",
  listStyleType: "disc",
  indent: 1,
  children: [{ text: texto }],
});

function moedaConhecida(m: string): m is Moeda {
  return m === "BRL" || m === "USD";
}

function valorDaParte(parte: ParteParaOCliente): string {
  if (parte.usd_equivalent === null) return comExtenso(parte.total, parte.currency);
  return `${comExtenso(parte.usd_equivalent, "USD")} convertidos para ${comExtenso(parte.total, parte.currency)}`;
}

/**
 * A cláusula de pagamento: o total dos vistos (3.1), uma parte por forma de
 * pagamento com a lista de parcelas (3.2, 3.3…) e, no fim, a frase de cada
 * método usado, uma vez só, na ordem em que os métodos aparecem.
 *
 * `validoAte` entra como `peca_campo` dentro do primeiro parágrafo, para a
 * data poder ser trocada no dia do envio sem regerar a cláusula.
 */
export function blocoDePagamento(
  forma: FormaParaOCliente,
  frases: Partial<Record<Metodo, string>>,
  prefixo: string,
  validoAte: string,
): CorpoDoContrato {
  let numero = 0;
  const rotulo = () => {
    numero += 1;
    return prefixo ? `${prefixo}.${numero} ` : "";
  };

  const totais = Object.entries(somarItensPorMoeda(forma.vistos))
    .filter((par): par is [Moeda, number] => moedaConhecida(par[0]))
    .map(([m, valor]) => comExtenso(valor, m))
    .join(" e ");

  const corpo: CorpoDoContrato = [
    {
      type: "p",
      children: [
        {
          text: `${rotulo()}Pela prestação dos serviços avençados, o Contratante pagará à Contratada a importância de ${totais}, válido até o dia `,
        },
        pecaDeCampo("valido_ate", validoAte),
        { text: "." },
      ],
    },
  ];

  for (const parte of forma.partes) {
    const [unica] = parte.parcelas;
    if (parte.parcelas.length === 1 && unica) {
      corpo.push(
        paragrafo(`${rotulo()}Pagamento: ${valorDaParte(parte)}, com vencimento em ${formatarDia(unica.due_on)}.`),
      );
      continue;
    }
    corpo.push(paragrafo(`${rotulo()}Pagamento: ${valorDaParte(parte)}, em ${parte.parcelas.length} parcelas:`));
    for (const parcela of parte.parcelas) {
      corpo.push(item(`${formatarDia(parcela.due_on)} – ${moeda(parcela.amount, parte.currency)}`));
    }
  }

  const jaDitos = new Set<Metodo>();
  for (const parte of forma.partes) {
    if (jaDitos.has(parte.method)) continue;
    jaDitos.add(parte.method);
    const frase = frases[parte.method]?.trim();
    if (frase) corpo.push(paragrafo(`${rotulo()}${frase}`));
  }

  return corpo;
}
