/**
 * Lê valor em dinheiro digitado à mão.
 *
 * Existia em duas cópias, com o mesmo defeito e o mesmo comentário por cima
 * prometendo o contrário: tiravam **todos** os pontos e trocavam a vírgula por
 * ponto. Isso lê `12.500,00` certo e transforma `2000.00` em `200000` — cem
 * vezes o valor, gravado em silêncio num campo que vira contrato e cobrança.
 *
 * A regra aqui é a que as pessoas usam de verdade: **manda o último
 * separador.** Se o último for vírgula, os pontos são de milhar; se for ponto,
 * as vírgulas é que são. Havendo um separador só, três casas depois dele
 * indicam milhar — `1.500` é mil e quinhentos, `1.50` é um e cinquenta.
 *
 * Devolve `null` para vazio ou lixo, e `0` para zero. Distinguir os dois
 * importa: preço zero é cortesia, preço nulo é "ainda não definido".
 */
export function parseMoney(entrada: string | null | undefined): number | null {
  return lerNumero(entrada, { tresCasasEhMilhar: true });
}

/**
 * Lê cotação digitada à mão: quantos reais vale um dólar naquele dia.
 *
 * A regra do dinheiro não serve. Em dinheiro, `1.500` é mil e quinhentos; em
 * cotação, três casas depois da vírgula são o normal (`5,425`), e pela regra
 * do dinheiro viravam milhar — um pagamento de US$ 1.000 entrava no
 * fechamento do mês como R$ 5.425.000 (G3 da revisão de novembro).
 *
 * Aqui um separador só é **sempre** o decimal. Com os dois, manda o último,
 * como no dinheiro.
 */
export function parseCotacao(entrada: string | null | undefined): number | null {
  return lerNumero(entrada, { tresCasasEhMilhar: false });
}

/**
 * Símbolo de moeda, espaço e qualquer outro enfeite saem; sobram dígitos,
 * separadores, e o sinal vai à parte.
 */
function limpar(entrada: string) {
  const limpo = entrada.replace(/[^\d.,-]/g, "").trim();
  if (!limpo || !/\d/.test(limpo)) return null;

  return { negativo: limpo.startsWith("-"), semSinal: limpo.replace(/-/g, "") };
}

/** Qual separador é o dos centavos; vazio quando todos são de milhar. */
function separadorDecimal(semSinal: string, tresCasasEhMilhar: boolean): string {
  const ultimoPonto = semSinal.lastIndexOf(".");
  const ultimaVirgula = semSinal.lastIndexOf(",");

  // Os dois presentes: o que vem por último separa os centavos.
  if (ultimoPonto >= 0 && ultimaVirgula >= 0) return ultimoPonto > ultimaVirgula ? "." : ",";
  if (ultimoPonto < 0 && ultimaVirgula < 0) return "";

  const separador = ultimoPonto >= 0 ? "." : ",";
  const posicao = Math.max(ultimoPonto, ultimaVirgula);
  const casasDepois = semSinal.length - posicao - 1;
  const apareceUmaVez = semSinal.split(separador).length === 2;

  // "1.500" é milhar; "1.50" é decimal. Separador repetido é sempre milhar.
  // Na cotação, três casas também são decimal.
  const milhar = tresCasasEhMilhar && casasDepois === 3;
  return apareceUmaVez && !milhar ? separador : "";
}

function lerNumero(
  entrada: string | null | undefined,
  { tresCasasEhMilhar }: { tresCasasEhMilhar: boolean },
): number | null {
  if (typeof entrada !== "string") return null;

  const partes = limpar(entrada);
  if (!partes) return null;
  const { negativo, semSinal } = partes;

  const decimal = separadorDecimal(semSinal, tresCasasEhMilhar);

  const semMilhar = decimal
    ? semSinal.split(decimal === "." ? "," : ".").join("")
    : semSinal.replace(/[.,]/g, "");

  const normalizado = decimal ? semMilhar.replace(decimal, ".") : semMilhar;

  const n = Number(normalizado);
  if (!Number.isFinite(n)) return null;

  return negativo ? -n : n;
}

/** O maior valor que cabe no `numeric(14,2)` do banco. */
const TETO_DO_VALOR = 999_999_999_999.99;

// Um a três dígitos sem zero à esquerda, e grupos de três com o mesmo separador.
const MILHAR_BEM_FORMADO = /^[1-9]\d{0,2}([.,])\d{3}(\1\d{3})*$/;

/**
 * Por que um valor em dinheiro digitado não pode ser guardado; nulo quando
 * pode. Vazio e texto sem número também dão nulo: quem os recusa é a
 * obrigatoriedade do campo.
 *
 * `parseMoney` é tolerante e lê "3000,500" como três milhões. Aqui o que foi
 * lido como milhar tem de estar escrito como milhar.
 */
export function erroDoValorDigitado(texto: string | null | undefined): string | null {
  const n = parseMoney(texto);
  if (typeof texto !== "string" || n === null) return null;

  const { semSinal } = limpar(texto)!;
  const decimal = separadorDecimal(semSinal, true);
  const inteira = decimal ? semSinal.slice(0, semSinal.lastIndexOf(decimal)) : semSinal;
  if (/[.,]/.test(inteira) && !MILHAR_BEM_FORMADO.test(inteira)) {
    return `Confira o valor: ${texto}.`;
  }

  if (Number(n.toFixed(2)) !== n) return "Valor com mais de dois decimais.";
  if (Math.abs(n) > TETO_DO_VALOR) return "Valor alto demais. Confira.";
  return null;
}

/**
 * Lê inteiro não-negativo digitado à mão: prazo em dias, contagem, ordem.
 *
 * Existe porque `Number(v) || null` está em quatro lugares no projeto e
 * **transforma zero em nulo** — que é errado onde zero significa alguma coisa.
 * Prazo de zero dia é "no mesmo dia", não "sem prazo definido".
 */
export function parseWholeNumber(
  entrada: string | null | undefined,
): number | null {
  if (typeof entrada !== "string") return null;

  const limpo = entrada.trim();
  if (!limpo || !/^\d+$/.test(limpo)) return null;

  const n = Number(limpo);
  return Number.isSafeInteger(n) ? n : null;
}
