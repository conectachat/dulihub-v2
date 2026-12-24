// @vitest-environment node

import { describe, expect, it } from "vitest";

import type { ItemDaFila, Operacao } from "./fila";
import { sobrepor } from "./sobreposicao";

/**
 * A leitura enxergando o que ainda não subiu.
 *
 * O que se prova aqui é que a tela mostra o que a pessoa fez **antes** de o
 * servidor saber, sem que isso encoste no espelho — que continua sendo só a
 * cópia do servidor, e por isso continua podendo ser conferido pelo
 * manifesto.
 */

let relogio = 0;

function item(passos: Operacao[], extra: Partial<ItemDaFila> = {}): ItemDaFila {
  relogio += 1;
  return {
    id: `i${relogio}`,
    alvo: "x",
    depende: [],
    passos,
    rotulo: "",
    criada_em: `2026-09-21T10:00:${String(relogio).padStart(2, "0")}Z`,
    estado: "pendente",
    enviada_em: null,
    motivo: null,
    ...extra,
  };
}

const t1 = { id: "t1", name: "EB-1A", position: 0 };
const t2 = { id: "t2", name: "Indicação", position: 1 };

describe("sobrepor", () => {
  it("fila vazia devolve o espelho como está", () => {
    expect(sobrepor("tags", [t1, t2], [])).toEqual([t1, t2]);
  });

  it("criada no avião aparece na hora, marcada", () => {
    const linhas = sobrepor("tags", [t1], [
      item([{ tipo: "insert", tabela: "tags", linha: { id: "t9", name: "Nova" } }]),
    ]);

    expect(linhas.map((l) => l.id)).toEqual(["t1", "t9"]);
    expect(linhas[1].pendente).toBe(true);
    expect(linhas[0].pendente).toBeUndefined();
  });

  it("editada mostra o valor novo, não o do servidor", () => {
    const linhas = sobrepor("tags", [t1], [
      item([{ tipo: "update", tabela: "tags", id: "t1", patch: { name: "EB-1A ajustada" } }]),
    ]);

    expect(linhas[0].name).toBe("EB-1A ajustada");
    expect(linhas[0].pendente).toBe(true);
  });

  it("apagada some, mesmo continuando no espelho", () => {
    const linhas = sobrepor("tags", [t1, t2], [
      item([{ tipo: "delete", tabela: "tags", id: "t1" }]),
    ]);

    expect(linhas.map((l) => l.id)).toEqual(["t2"]);
  });

  it("criar e depois renomear termina com o nome final, numa linha só", () => {
    const linhas = sobrepor("tags", [], [
      item([{ tipo: "insert", tabela: "tags", linha: { id: "t9", name: "Rascunho" } }]),
      item([{ tipo: "update", tabela: "tags", id: "t9", patch: { name: "Pronta" } }]),
    ]);

    expect(linhas).toHaveLength(1);
    expect(linhas[0].name).toBe("Pronta");
  });

  it("criar e depois apagar não deixa nada para trás", () => {
    const linhas = sobrepor("tags", [], [
      item([{ tipo: "insert", tabela: "tags", linha: { id: "t9", name: "Engano" } }]),
      item([{ tipo: "delete", tabela: "tags", id: "t9" }]),
    ]);

    expect(linhas).toEqual([]);
  });

  it("editar linha que este aparelho não tem não a inventa", () => {
    // Apagada por outra pessoa, ou nunca recebida. Mostrar seria pintar na
    // tela um registro que não existe em lugar nenhum.
    const linhas = sobrepor("tags", [t1], [
      item([{ tipo: "update", tabela: "tags", id: "sumida", patch: { name: "x" } }]),
    ]);

    expect(linhas.map((l) => l.id)).toEqual(["t1"]);
  });

  it("item de outra tabela não encosta nesta", () => {
    const linhas = sobrepor("tags", [t1], [
      item([{ tipo: "delete", tabela: "document_types", id: "t1" }]),
    ]);

    expect(linhas).toEqual([t1]);
  });

  it("recusada continua visível, com o motivo junto", () => {
    const linhas = sobrepor("tags", [t1], [
      item([{ tipo: "update", tabela: "tags", id: "t1", patch: { name: "Recusada" } }], {
        estado: "conflito",
        motivo: "Você não tem permissão para isto.",
      }),
    ]);

    expect(linhas[0].name).toBe("Recusada");
    expect(linhas[0].conflito).toBe("Você não tem permissão para isto.");
  });

  it("criação enviada e alteração pendente: vale a alteração, marcada", () => {
    const linhas = sobrepor("tags", [], [
      item([{ tipo: "insert", tabela: "tags", linha: { id: "t9", name: "Rascunho" } }], {
        estado: "enviada",
      }),
      item([{ tipo: "update", tabela: "tags", id: "t9", patch: { name: "Pronta" } }]),
    ]);

    expect(linhas).toEqual([{ id: "t9", name: "Pronta", pendente: true, conflito: null }]);
  });

  it("apagada e já enviada continua escondida até a leitura", () => {
    const linhas = sobrepor("tags", [t1, t2], [
      item([{ tipo: "delete", tabela: "tags", id: "t1" }], { estado: "enviada" }),
    ]);

    expect(linhas.map((l) => l.id)).toEqual(["t2"]);
  });

  it("trocar o status padrão offline não deixa dois padrões na tela", () => {
    // A troca vai por RPC, porque são dois passos e o índice único não admite
    // os dois marcados ao mesmo tempo. A RPC não diz à tela o que mudou, então
    // ela tem um gêmeo aqui — e a lista é curta de propósito.
    const linhas = sobrepor(
      "stage_statuses",
      [
        { id: "s1", label: "Pendente", is_default: true },
        { id: "s2", label: "Em análise", is_default: false },
      ],
      [item([{ tipo: "rpc", nome: "set_default_stage_status", args: { p_id: "s2" } }])],
    );

    expect(linhas.find((l) => l.id === "s1")!.is_default).toBe(false);
    expect(linhas.find((l) => l.id === "s2")!.is_default).toBe(true);
    expect(linhas.filter((l) => l.is_default)).toHaveLength(1);
  });

  it("tabela sem `id` volta inteira, mesmo com a fila ocupada", () => {
    // `person_tags` tem chave dupla. Indexadas por um `id` que não existe, as
    // linhas viravam uma só, e a etiqueta contava uma pessoa.
    const vinculos = [
      { person_id: "p1", tag_id: "t1" },
      { person_id: "p2", tag_id: "t1" },
      { person_id: "p1", tag_id: "t2" },
    ];

    const linhas = sobrepor("person_tags", vinculos, [
      item([{ tipo: "update", tabela: "tags", id: "t1", patch: { name: "Outra" } }]),
    ]);

    expect(linhas).toEqual(vinculos);
  });

  it("RPC sem gêmeo local não inventa mudança nenhuma", () => {
    const linhas = sobrepor("tags", [t1], [
      item([{ tipo: "rpc", nome: "compactar_pagina", args: { p_page: "x" } }]),
    ]);

    expect(linhas).toEqual([t1]);
  });

  it("reordenação feita offline já aparece na ordem nova", () => {
    const linhas = sobrepor("document_types", [
      { id: "a", position: 0 },
      { id: "b", position: 1 },
    ], [
      item([
        {
          tipo: "rpc",
          nome: "reordenar_irmaos",
          args: { p_tabela: "document_types", p_ids: ["b", "a"] },
        },
      ]),
    ]);

    expect(linhas.find((l) => l.id === "b")!.position).toBe(0);
    expect(linhas.find((l) => l.id === "a")!.position).toBe(1);
  });

  describe("cobrança tudo-ou-nada (criar_cobranca, reprogramar_cobranca)", () => {
    // As funções do banco recebem o plano inteiro; a tela, enquanto o item
    // espera, tem de mostrar o mesmo que o banco vai gravar. A organização
    // vem no passo (D3): a função a ignora, mas a linha inventada aqui não
    // pode sair sem ela.
    const criar = (extra: Partial<ItemDaFila> = {}) =>
      item(
        [
          {
            tipo: "rpc",
            nome: "criar_cobranca",
            args: {
              p_cobranca: {
                id: "c1",
                person_id: "erick",
                title: "EB-2 NIW",
                amount: 31000,
                currency: "BRL",
                organization_id: "org-do-erick",
              },
              // Fora de ordem de data, e um empate: a função numera pela
              // data, e o empate fica na ordem da lista.
              p_parcelas: [
                { id: "p3", amount: 1000, due_on: "2027-01-10", method: "pix", organization_id: "org-do-erick" },
                { id: "p1", amount: 15000, due_on: "2026-11-26", method: "pix", organization_id: "org-do-erick" },
                { id: "p2", amount: 15000, due_on: "2026-11-26", method: "cartao", organization_id: "org-do-erick" },
              ],
            },
          },
        ],
        extra,
      );

    const reprogramar = (amount: number, parcelas: Record<string, unknown>[]) =>
      item([
        {
          tipo: "rpc",
          nome: "reprogramar_cobranca",
          args: { p_id: "c1", p_amount: amount, p_parcelas: parcelas, p_ocorrido_em: "2026-11-27T10:00:00Z" },
        },
      ]);

    const cobranca = { id: "c1", organization_id: "org-do-erick", title: "EB-2 NIW", amount: 31000 };
    const paga = {
      id: "p1", organization_id: "org-do-erick", receivable_id: "c1", number: 1,
      amount: 15500, due_on: "2026-11-26", method: "pix", paid_on: "2026-11-26", paid_rate: 5.4,
    };
    const aberta = {
      id: "p2", organization_id: "org-do-erick", receivable_id: "c1", number: 2,
      amount: 15500, due_on: "2026-12-10", method: "pix", paid_on: null, paid_rate: null,
    };
    const outra = {
      id: "x1", organization_id: "org-do-erick", receivable_id: "c9", number: 1,
      amount: 1, due_on: "2026-01-01", method: "pix", paid_on: null, paid_rate: null,
    };

    it("criar_cobranca pendente aparece como a cobrança, com a organização, marcada", () => {
      const [linha] = sobrepor("receivables", [], [criar()]);

      expect(linha).toMatchObject({
        id: "c1",
        organization_id: "org-do-erick",
        person_id: "erick",
        amount: 31000,
        pendente: true,
      });
    });

    it("criar_cobranca pendente aparece nas parcelas, numeradas pela data e depois pela lista", () => {
      const linhas = sobrepor("installments", [], [criar()]);

      const porId = Object.fromEntries(linhas.map((l) => [l.id, l]));
      expect(porId.p1).toMatchObject({ number: 1, receivable_id: "c1", organization_id: "org-do-erick", paid_on: null, pendente: true });
      expect(porId.p2).toMatchObject({ number: 2, method: "cartao" });
      expect(porId.p3).toMatchObject({ number: 3, amount: 1000, due_on: "2027-01-10" });
    });

    it("reprogramar_cobranca pendente mostra o plano novo, e paga continua paga", () => {
      const itens = [
        reprogramar(32000, [
          { id: "p1", amount: 16000, due_on: "2026-11-26", method: "pix", organization_id: "org-do-erick" },
          { id: "p9", amount: 16000, due_on: "2027-01-10", method: "boleto", organization_id: "org-do-erick" },
        ]),
      ];

      const parcelas = sobrepor("installments", [paga, aberta, outra], itens);
      const porId = Object.fromEntries(parcelas.map((l) => [l.id, l]));
      expect(porId.p1).toMatchObject({ amount: 16000, paid_on: "2026-11-26", paid_rate: 5.4, pendente: true });
      // A que saiu some; a nova aparece com a organização do passo.
      expect(porId.p2).toBeUndefined();
      expect(porId.p9).toMatchObject({
        number: 2, receivable_id: "c1", organization_id: "org-do-erick", method: "boleto", paid_on: null,
      });
      // Parcela de outra cobrança não é tocada.
      expect(porId.x1).toEqual(outra);

      const [linha] = sobrepor("receivables", [cobranca], itens);
      expect(linha).toMatchObject({ amount: 32000, pendente: true });
    });

    it("duas edições em seguida: vale a segunda", () => {
      const parcelas = sobrepor("installments", [paga, aberta], [
        reprogramar(31000, [
          { id: "p1", amount: 15500, due_on: "2026-11-26", method: "pix" },
          { id: "p2", amount: 7750, due_on: "2026-12-10", method: "pix" },
          { id: "p8", amount: 7750, due_on: "2027-01-10", method: "pix", organization_id: "org-do-erick" },
        ]),
        reprogramar(31000, [
          { id: "p1", amount: 15500, due_on: "2026-11-26", method: "pix" },
          { id: "p2", amount: 15500, due_on: "2026-12-20", method: "cartao" },
        ]),
      ]);

      expect(parcelas.map((l) => l.id).sort()).toEqual(["p1", "p2"]);
      expect(parcelas.find((l) => l.id === "p2")).toMatchObject({
        amount: 15500, due_on: "2026-12-20", method: "cartao", number: 2,
      });
    });

    it("criar_cobranca enviada continua na tela, sem a marca de pendente", () => {
      // Já está no servidor; só falta a leitura trazer. "Só neste aparelho"
      // seria mentira.
      const itens = [criar({ estado: "enviada", enviada_em: "2026-12-24T10:00:00Z" })];

      const cobrancas = sobrepor("receivables", [], itens);
      const parcelas = sobrepor("installments", [], itens);

      expect(cobrancas.map((l) => l.id)).toEqual(["c1"]);
      expect(parcelas.map((l) => l.id).sort()).toEqual(["p1", "p2", "p3"]);
      for (const l of [...cobrancas, ...parcelas]) expect(l.pendente).toBeUndefined();
    });

    it("recusada continua mostrando o plano, com o motivo", () => {
      const motivo = "A parcela 1 já foi paga — desfaça a baixa antes de removê-la.";
      const linhas = sobrepor("installments", [], [criar({ estado: "conflito", motivo })]);

      expect(linhas).toHaveLength(3);
      for (const l of linhas) expect(l.conflito).toBe(motivo);
    });
  });
});
