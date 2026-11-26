import type { CorpoDoContrato } from "./nos";

/**
 * O que a tela do lead leu para decidir se o contrato pode ser gerado.
 *
 * É a mesma conferência de `private.erro_do_contrato` (0072), na mesma ordem
 * e com as mesmas frases onde o banco as tem: a tela explica antes do clique, o
 * banco recusa de novo na gravação. Pura, para a tela e a ação dizerem a mesma
 * coisa.
 */
export type InsumosDoContrato = {
  negocioAberto: boolean;
  /** `recebida`: algum link com `submitted_at`; `conferida`: o mais recente tem `reviewed_at`. */
  ficha: { recebida: boolean; conferida: boolean };
  formaConfirmada: boolean;
  /** Os vistos do negócio, na ordem; `tipo` nulo quando o visto não está ligado ao catálogo. */
  vistos: { visa_name: string; tipo: { contract_text: CorpoDoContrato | null } | null }[];
  modelo: { corpo: CorpoDoContrato } | null;
};

/** A primeira coisa que impede o contrato, ou `null` se nada impede. */
export function oQueFaltaParaOContrato(i: InsumosDoContrato): string | null {
  if (!i.negocioAberto) return "O negócio está encerrado; reabra para mexer no contrato.";
  if (!i.ficha.recebida) return "Falta a ficha de cadastro do cliente.";
  if (!i.ficha.conferida) {
    return "Há uma ficha recebida por conferir. Confira antes de gerar o contrato.";
  }
  if (!i.formaConfirmada) return "Falta a forma de pagamento confirmada.";
  for (const visto of i.vistos) {
    if (!visto.tipo) return `O visto ${visto.visa_name} não está ligado a um tipo de visto.`;
    if (!visto.tipo.contract_text) {
      return `O visto ${visto.visa_name} não tem texto do contrato. Configure em Tipos de visto.`;
    }
  }
  if (!i.modelo) return "Configure o modelo do contrato em Configurações → Contrato.";
  return null;
}
