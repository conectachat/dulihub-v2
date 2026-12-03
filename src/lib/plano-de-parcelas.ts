import { hojeEmSaoPaulo } from "@/lib/formatar";
import { novoId } from "@/lib/id";
import { parseMoney } from "@/lib/numbers";
import { gerarParcelas, somarMeses, type Metodo } from "@/lib/parcelas";
import { emCentavos, emMoeda } from "@/lib/totals";

/**
 * A conta da tabela de parcelas: pura, em centavos inteiros. As mesmas
 * checagens das funções do banco (`criar_cobranca`/`reprogramar_cobranca`),
 * com as mesmas frases, para o aparelho recusar antes de enfileirar.
 */

export type LinhaDoPlano = {
  /** Estável para o React; não vai ao banco. */
  chave: string;
  id: string;
  /** Como foi digitado. */
  amount: string;
  due_on: string;
  method: Metodo;
  paga: boolean;
  paidOn: string | null;
  temAnexo: boolean;
};

export const comoDigitado = (centavos: number) => String(emMoeda(centavos)).replace(".", ",");

function nova(amount: string, due_on: string, method: Metodo): LinhaDoPlano {
  const id = novoId();
  return { chave: id, id, amount, due_on, method, paga: false, paidOn: null, temAnexo: false };
}

/** As parcelas gravadas, como linhas da tabela ("Editar parcelas"). */
export function linhasDasParcelas(
  parcelas: { id: string; amount: number; due_on: string; method: string; paid_on: string | null }[],
): LinhaDoPlano[] {
  return parcelas.map((p) => ({
    chave: p.id,
    id: p.id,
    amount: comoDigitado(emCentavos(p.amount)),
    due_on: p.due_on,
    method: p.method as Metodo,
    paga: p.paid_on !== null,
    paidOn: p.paid_on,
    temAnexo: false,
  }));
}

export function planoGerado(
  total: number,
  quantidade: number,
  primeiroVencimento: string,
  metodo: Metodo,
): LinhaDoPlano[] {
  return gerarParcelas({ total, quantidade, primeiroVencimento }).map((p) =>
    nova(comoDigitado(emCentavos(p.amount)), p.due_on, metodo),
  );
}

const centavosDe = (l: LinhaDoPlano) => {
  const v = parseMoney(l.amount);
  return v === null ? 0 : emCentavos(v);
};

/** Total menos a soma; positivo = falta. */
export function diferencaEmCentavos(total: number, linhas: LinhaDoPlano[]): number {
  return emCentavos(total) - linhas.reduce((s, l) => s + centavosDe(l), 0);
}

export function ajustadoNaUltima(total: number, linhas: LinhaDoPlano[]): LinhaDoPlano[] {
  const i = linhas.findLastIndex((l) => !l.paga);
  if (i < 0) return linhas;
  const novoValor = centavosDe(linhas[i]) + diferencaEmCentavos(total, linhas);
  return linhas.map((l, j) => (j === i ? { ...l, amount: comoDigitado(novoValor) } : l));
}

export function linhaNova(linhas: LinhaDoPlano[], total: number): LinhaDoPlano {
  const ultima = linhas[linhas.length - 1];
  const falta = diferencaEmCentavos(total, linhas);
  const valor = falta > 0 ? comoDigitado(falta) : "";
  // Tabela vazia (todas removidas): recomeça hoje, em pix.
  if (!ultima) return nova(valor, hojeEmSaoPaulo(), "pix");
  return nova(valor, somarMeses(ultima.due_on, 1), ultima.method);
}

/** O número que a parcela terá depois de salvar: pela data, e o empate na ordem da lista. */
export function numeroAposSalvar(linhas: LinhaDoPlano[], indice: number): number {
  const { due_on } = linhas[indice];
  return linhas.filter((l, i) => l.due_on < due_on || (l.due_on === due_on && i < indice)).length + 1;
}

export function erroDoPlano(total: number, linhas: LinhaDoPlano[]): string | null {
  if (linhas.length === 0) return "A cobrança precisa de ao menos uma parcela.";
  if (linhas.length > 36) return "No máximo 36 parcelas.";

  const valores = linhas.map((l) => parseMoney(l.amount));
  if (valores.some((v) => v === null || v <= 0)) return "Informe um valor maior que zero.";
  // 1e-6 absorve o ruído do ponto flutuante (333.34 * 100).
  if (valores.some((v) => Math.abs(v! * 100 - Math.round(v! * 100)) > 1e-6)) {
    return "Valor com mais de dois decimais.";
  }
  if (diferencaEmCentavos(total, linhas) !== 0) {
    return "A soma das parcelas precisa fechar com o total.";
  }
  return null;
}

export function paraEnvio(linhas: LinhaDoPlano[], organizationId: string) {
  return linhas.map((l) => ({
    id: l.id,
    amount: parseMoney(l.amount) as number,
    due_on: l.due_on,
    method: l.method,
    organization_id: organizationId,
  }));
}
