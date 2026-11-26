import { emCentavos } from "@/lib/totals";

const UNIDADES = [
  "zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez",
  "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove",
];
const DEZENAS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const CENTENAS = [
  "", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos",
  "seiscentos", "setecentos", "oitocentos", "novecentos",
];
const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const LIMITE = 999_999_999;

/** 1 a 999, sem zero. */
function ate999(n: number): string {
  if (n === 100) return "cem";
  const partes: string[] = [];
  if (n >= 100) partes.push(CENTENAS[Math.floor(n / 100)]);
  const resto = n % 100;
  if (resto > 0) {
    partes.push(resto < 20 ? UNIDADES[resto] : DEZENAS[Math.floor(resto / 10)] + (resto % 10 ? ` e ${UNIDADES[resto % 10]}` : ""));
  }
  return partes.join(" e ");
}

/**
 * Um grupo (milhão, milhar, unidades) do número e o que sobra abaixo dele.
 * Entre os dois vai " e " quando o resto é uma palavra só de dezena ou de
 * centena redonda ("mil e um", "dois mil e cem"); senão, vírgula.
 */
function escrever(n: number): string {
  if (n < 1000) return ate999(n);
  const [base, singular, plural] = n >= 1_000_000 ? [1_000_000, "milhão", "milhões"] : [1000, "mil", "mil"];
  const grupo = Math.floor(n / base);
  const resto = n % base;
  const topo = base === 1000 && grupo === 1 ? "mil" : `${ate999(grupo)} ${grupo === 1 ? singular : plural}`;
  if (resto === 0) return topo;
  return `${topo}${restoSimples(resto) ? " e " : ", "}${escrever(resto)}`;
}

/** O resto é um único grupo (g × 10^k) com g < 100 ou centena redonda. */
function restoSimples(resto: number): boolean {
  let g = resto;
  while (g % 1000 === 0) g /= 1000;
  return g < 1000 && (g < 100 || g % 100 === 0);
}

/** Inteiro de 0 a 999.999.999 por extenso. */
export function numeroPorExtenso(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > LIMITE) {
    throw new RangeError(`Número fora do que sei escrever por extenso: ${n}`);
  }
  return n === 0 ? "zero" : escrever(n);
}

const MOEDAS = {
  BRL: { singular: "real", plural: "reais" },
  USD: { singular: "dólar", plural: "dólares" },
} as const;

/** "três mil e novecentos dólares", "um real e cinquenta centavos". */
export function valorPorExtenso(valor: number, moeda: "BRL" | "USD"): string {
  if (!Number.isFinite(valor) || valor < 0) {
    throw new RangeError(`Valor inválido para escrever por extenso: ${valor}`);
  }
  const centavos = emCentavos(valor);
  const inteiro = Math.floor(centavos / 100);
  const frac = centavos % 100;
  const nome = MOEDAS[moeda];

  const partes: string[] = [];
  if (inteiro > 0 || frac === 0) {
    const de = inteiro > 0 && inteiro % 1_000_000 === 0 ? " de" : "";
    partes.push(`${numeroPorExtenso(inteiro)}${de} ${inteiro === 1 ? nome.singular : nome.plural}`);
  }
  if (frac > 0) partes.push(`${numeroPorExtenso(frac)} ${frac === 1 ? "centavo" : "centavos"}`);
  return partes.join(" e ");
}

/** "2026-11-13" → "13 de novembro de 2026"; dia 1 leva ordinal. */
export function dataPorExtenso(dia: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia);
  if (!m) throw new RangeError(`Dia fora do formato AAAA-MM-DD: ${dia}`);
  const [ano, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mes < 1 || mes > 12 || d < 1 || d > 31) throw new RangeError(`Dia inexistente: ${dia}`);
  return `${d === 1 ? "1º" : d} de ${MESES[mes - 1]} de ${ano}`;
}
