/**
 * Os nós do contrato (Plate/Slate) e o hash das peças calculadas.
 *
 * Uma "peça" é um trecho que o sistema calcula (um campo da ficha, os
 * serviços, a cláusula de pagamento). O modelo guarda o marcador
 * (`campo_do_contrato`, `bloco_do_contrato`); a montagem troca o marcador pela
 * peça (`peca_campo`, `peca_bloco`) com o texto e o `hash` do que foi
 * calculado. Se o texto da peça deixar de bater com o hash, alguém editou à
 * mão — é assim que a tela avisa antes de regerar.
 *
 * Puro, sem dependência de editor: testado em `montagem.test.ts`.
 */

export const CAMPOS_DO_CONTRATO = [
  "nome",
  "cpf",
  "rg",
  "orgao_expedidor",
  "email",
  "telefone",
  "endereco",
  "estado_civil",
  "nacionalidade",
  "profissao",
  "data_do_contrato",
  "valido_ate",
  "assinante_nome",
  "assinante_cargo",
] as const;

export type CampoDoContrato = (typeof CAMPOS_DO_CONTRATO)[number];

export const ROTULO_DO_CAMPO: Record<CampoDoContrato, string> = {
  nome: "Nome",
  cpf: "CPF",
  rg: "RG",
  orgao_expedidor: "Órgão expedidor",
  email: "E-mail",
  telefone: "Telefone",
  endereco: "Endereço",
  estado_civil: "Estado civil",
  nacionalidade: "Nacionalidade",
  profissao: "Profissão",
  data_do_contrato: "Data do contrato",
  valido_ate: "Válido até",
  assinante_nome: "Assinante da Duli",
  assinante_cargo: "Cargo do assinante",
};

export const BLOCOS_DO_CONTRATO = ["servicos", "pagamento"] as const;

export type BlocoDoContrato = (typeof BLOCOS_DO_CONTRATO)[number];

export const ROTULO_DO_BLOCO: Record<BlocoDoContrato, string> = {
  servicos: "Serviços",
  pagamento: "Pagamento",
};

export const TIPO = {
  campo: "campo_do_contrato",
  bloco: "bloco_do_contrato",
  pecaCampo: "peca_campo",
  pecaBloco: "peca_bloco",
} as const;

export type NoDoContrato = {
  type?: string;
  text?: string;
  children?: NoDoContrato[];
  [k: string]: unknown;
};

export type CorpoDoContrato = NoDoContrato[];

/** Os filhos, com o conteúdo de qualquer `peca_campo` aninhado esvaziado. */
function filhosSemPecasAninhadas(filhos: NoDoContrato[]): NoDoContrato[] {
  return filhos.map((filho) => {
    if (filho.type === TIPO.pecaCampo) {
      // Sem o texto e sem o hash dele: trocar o "válido até" no dia do envio
      // não pode mudar o hash do bloco que o contém.
      const resto: NoDoContrato = { ...filho, children: [] };
      delete resto.hash;
      return resto;
    }
    if (filho.children) return { ...filho, children: filhosSemPecasAninhadas(filho.children) };
    return filho;
  });
}

/**
 * Forma canônica: sem `id` (o Plate acrescenta) e com as chaves em ordem, para
 * o hash não mudar com o que o editor ou o banco fazem ao nó sem ninguém
 * editar o texto.
 */
function canonico(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(canonico);
  if (valor && typeof valor === "object") {
    return Object.fromEntries(
      Object.entries(valor)
        .filter(([chave]) => chave !== "id")
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([chave, v]) => [chave, canonico(v)]),
    );
  }
  return valor;
}

/**
 * FNV-1a de 32 bits, em 8 dígitos hexadecimais minúsculos, sobre o JSON dos
 * `children` da peça. O texto de um `peca_campo` aninhado não conta: editar só
 * o "válido até" dentro do pagamento não torna o pagamento "editado".
 */
export function hashDaPeca(no: NoDoContrato): string {
  const json = JSON.stringify(canonico(filhosSemPecasAninhadas(no.children ?? [])));
  let h = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Um `peca_campo` pronto, com o hash do texto. */
export function pecaDeCampo(campo: CampoDoContrato, texto: string): NoDoContrato {
  const peca: NoDoContrato = { type: TIPO.pecaCampo, campo, children: [{ text: texto }] };
  return { ...peca, hash: hashDaPeca(peca) };
}

/** Um `peca_bloco` pronto, com o hash dos blocos. */
export function pecaDeBloco(
  bloco: BlocoDoContrato,
  prefixo: string | undefined,
  filhos: NoDoContrato[],
): NoDoContrato {
  const peca: NoDoContrato = {
    type: TIPO.pecaBloco,
    bloco,
    ...(prefixo === undefined ? {} : { prefixo }),
    children: filhos,
  };
  return { ...peca, hash: hashDaPeca(peca) };
}
