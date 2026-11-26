import type { FormaParaOCliente } from "@/lib/forma-do-cliente";
import { formatarDia } from "@/lib/formatar";
import type { Metodo } from "@/lib/parcelas";

import { dataPorExtenso } from "./extenso";
import {
  hashDaPeca,
  pecaDeBloco,
  pecaDeCampo,
  ROTULO_DO_BLOCO,
  ROTULO_DO_CAMPO,
  TIPO,
  type BlocoDoContrato,
  type CampoDoContrato,
  type CorpoDoContrato,
  type NoDoContrato,
} from "./nos";
import { blocoDePagamento } from "./pagamento";

export type DadosDoContrato = {
  campos: Record<CampoDoContrato, string>;
  /** O texto de cada tipo de serviço, na ordem. */
  servicos: CorpoDoContrato[];
  forma: FormaParaOCliente;
  frases: Partial<Record<Metodo, string>>;
};

/** O pagamento é a cláusula 3 do modelo da Duli: sem prefixo no nó, numera 3.1, 3.2… */
export const PREFIXO_DO_PAGAMENTO = "3";

function conteudoDoBloco(bloco: BlocoDoContrato, prefixo: string | undefined, dados: DadosDoContrato) {
  if (bloco === "servicos") return structuredClone(dados.servicos.flat());
  return blocoDePagamento(dados.forma, dados.frases, prefixo ?? PREFIXO_DO_PAGAMENTO, dados.campos.valido_ate);
}

/**
 * Percorre a árvore devolvendo uma cópia; `troca` decide o que vira cada nó
 * (devolver `null` deixa o nó como está e desce nos filhos).
 */
function percorrer(corpo: NoDoContrato[], troca: (no: NoDoContrato) => NoDoContrato | null): NoDoContrato[] {
  return corpo.map((no) => {
    const novo = troca(no);
    if (novo) return novo;
    return no.children ? { ...no, children: percorrer(no.children, troca) } : structuredClone(no);
  });
}

function pecaNova(no: NoDoContrato, dados: DadosDoContrato): NoDoContrato | null {
  if (no.type === TIPO.campo || no.type === TIPO.pecaCampo) {
    const campo = no.campo as CampoDoContrato;
    return pecaDeCampo(campo, dados.campos[campo]);
  }
  if (no.type === TIPO.bloco || no.type === TIPO.pecaBloco) {
    const bloco = no.bloco as BlocoDoContrato;
    const prefixo = typeof no.prefixo === "string" ? no.prefixo : undefined;
    return pecaDeBloco(bloco, prefixo, conteudoDoBloco(bloco, prefixo, dados));
  }
  return null;
}

/** Troca cada marcador do modelo pela peça calculada. O modelo não é alterado. */
export function montarContrato(modelo: CorpoDoContrato, dados: DadosDoContrato): CorpoDoContrato {
  return percorrer(modelo, (no) =>
    no.type === TIPO.campo || no.type === TIPO.bloco ? pecaNova(no, dados) : null,
  );
}

/** Recalcula todas as peças com os dados novos; o texto livre em volta fica como está. */
export function regerarPecas(corpo: CorpoDoContrato, dados: DadosDoContrato): CorpoDoContrato {
  return percorrer(corpo, (no) =>
    no.type === TIPO.pecaCampo || no.type === TIPO.pecaBloco ? pecaNova(no, dados) : null,
  );
}

/** Os rótulos das peças cujo texto já não bate com o hash, sem repetir, na ordem do texto. */
export function pecasEditadas(corpo: CorpoDoContrato): string[] {
  const rotulos: string[] = [];
  const ir = (no: NoDoContrato) => {
    if (no.type === TIPO.pecaCampo || no.type === TIPO.pecaBloco) {
      if (hashDaPeca(no) !== no.hash) {
        const rotulo =
          no.type === TIPO.pecaCampo
            ? ROTULO_DO_CAMPO[no.campo as CampoDoContrato]
            : ROTULO_DO_BLOCO[no.bloco as BlocoDoContrato];
        if (!rotulos.includes(rotulo)) rotulos.push(rotulo);
      }
    }
    no.children?.forEach(ir);
  };
  corpo.forEach(ir);
  return rotulos;
}

const ehDia = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * Atualiza a data do contrato e o "válido até" para o dia do envio. Peça que
 * alguém editou à mão fica como está. Aceita o texto pronto ("13 de novembro
 * de 2026" e "18/11/2026") ou o dia em `AAAA-MM-DD`.
 */
export function noDiaDoEnvio(
  corpo: CorpoDoContrato,
  dia: { dataDoContrato: string; validoAte: string },
): CorpoDoContrato {
  const texto: Partial<Record<CampoDoContrato, string>> = {
    data_do_contrato: ehDia(dia.dataDoContrato) ? dataPorExtenso(dia.dataDoContrato) : dia.dataDoContrato,
    valido_ate: ehDia(dia.validoAte) ? formatarDia(dia.validoAte) : dia.validoAte,
  };
  return percorrer(corpo, (no) => {
    if (no.type !== TIPO.pecaCampo) return null;
    const novo = texto[no.campo as CampoDoContrato];
    if (novo === undefined || hashDaPeca(no) !== no.hash) return null;
    return pecaDeCampo(no.campo as CampoDoContrato, novo);
  });
}
