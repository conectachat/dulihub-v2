// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

import type { Json, Tables } from "@/lib/supabase/database.types";
import { formatarMoeda } from "@/lib/totals";

import { alteracoesDaCobranca, fraseDaAlteracao, numerosNaHora, quemFez } from "./alteracoes";

/**
 * "Alterações" da cobrança (spec §5, critério 12): o registro que o gatilho
 * da 0074/0075 grava, em português. Os `before`/`after` seguem o gatilho: no
 * `insert`, a linha inteira em `after`; no `delete`, em `before`; no
 * `update`, só as colunas que mudaram, sem `created_at`/`updated_at`.
 */

let seq = 0;
function linha(
  parte: Partial<Tables<"receivable_changes">> & { before?: Json; after?: Json },
): Tables<"receivable_changes"> {
  seq += 1;
  return {
    id: `r${seq}`,
    organization_id: "o1",
    receivable_id: "c1",
    installment_id: null,
    person_id: "p1",
    operation: "update",
    before: null,
    after: null,
    changed_by: "u1",
    changed_by_email: "renato@duli.com",
    changed_at: "2026-11-26T15:00:00Z",
    seq,
    ...parte,
  };
}

const COBRANCA = {
  id: "c1",
  organization_id: "o1",
  person_id: "p1",
  title: "EB-2 NIW",
  amount: 31000,
  currency: "BRL",
  list_amount: null,
  notes: null,
  project_id: null,
  payment_plan_part_id: null,
  created_by: "u1",
};
const PARCELA = {
  id: "i2",
  organization_id: "o1",
  receivable_id: "c1",
  number: 2,
  amount: 1000,
  due_on: "2027-01-10",
  method: "pix",
  notes: null,
  paid_on: null,
  paid_rate: null,
};

const R = (v: number) => formatarMoeda(v, "BRL");

describe("fraseDaAlteracao", () => {
  it("criar e excluir a cobrança", () => {
    expect(fraseDaAlteracao(linha({ operation: "insert", after: COBRANCA }), "BRL", "Renato")).toBe(
      "Renato criou a cobrança",
    );
    expect(fraseDaAlteracao(linha({ operation: "delete", before: COBRANCA }), "BRL", "Renato")).toBe(
      "Renato excluiu a cobrança",
    );
  });

  it("renomear a cobrança", () => {
    const l = linha({ before: { title: "EB-2" }, after: { title: "EB-2 NIW" } });
    expect(fraseDaAlteracao(l, "BRL", "Renato")).toBe("Renato renomeou a cobrança para EB-2 NIW");
  });

  it("mudar o total", () => {
    const l = linha({ before: { amount: 31000 }, after: { amount: 32000 } });
    expect(fraseDaAlteracao(l, "BRL", "Renato")).toBe(
      `Renato mudou o total de ${R(31000)} para ${R(32000)}`,
    );
  });

  it("dar e desfazer baixa, com o número da parcela vindo de fora (o update não traz)", () => {
    const baixa = linha({
      installment_id: "i1",
      before: { paid_on: null },
      after: { paid_on: "2026-11-26" },
    });
    expect(fraseDaAlteracao(baixa, "BRL", "Renato", 1)).toBe(
      "Renato deu baixa na parcela 1 em 26/11/2026",
    );

    const desfez = linha({
      installment_id: "i1",
      before: { paid_on: "2026-11-26" },
      after: { paid_on: null },
    });
    expect(fraseDaAlteracao(desfez, "BRL", "Renato", 1)).toBe("Renato desfez a baixa da parcela 1");
  });

  it("mudar o vencimento", () => {
    const l = linha({
      installment_id: "i2",
      before: { due_on: "2026-12-26" },
      after: { due_on: "2026-12-10" },
    });
    expect(fraseDaAlteracao(l, "BRL", "Renato", 2)).toBe(
      "Renato mudou o vencimento da parcela 2 de 26/12/2026 para 10/12/2026",
    );
  });

  it("mudar valor e forma da parcela (reprogramar_cobranca)", () => {
    const l = linha({
      installment_id: "i2",
      before: { amount: 15500, method: "pix" },
      after: { amount: 15000, method: "cartao" },
    });
    expect(fraseDaAlteracao(l, "BRL", "Renato", 2)).toBe(
      `Renato mudou a parcela 2 de ${R(15500)} Pix para ${R(15000)} Cartão`,
    );
  });

  it("renumerada junto com a mudança: o número é o novo, do after", () => {
    const l = linha({
      installment_id: "i2",
      before: { number: 1, due_on: "2026-12-26", amount: 500 },
      after: { number: 2, due_on: "2027-01-10", amount: 600 },
    });
    expect(fraseDaAlteracao(l, "BRL", "Renato", 7)).toBe(
      `Renato mudou a parcela 2 de ${R(500)} em 26/12/2026 para ${R(600)} em 10/01/2027`,
    );
  });

  it("só renumerada", () => {
    const l = linha({ installment_id: "i2", before: { number: 1 }, after: { number: 2 } });
    expect(fraseDaAlteracao(l, "BRL", "Renato")).toBe("Renato mudou o número da parcela 1 para 2");
  });

  it("parcela incluída e removida", () => {
    expect(
      fraseDaAlteracao(
        linha({ operation: "insert", installment_id: "i2", after: PARCELA }),
        "BRL",
        "Renato",
      ),
    ).toBe(`Renato incluiu a parcela 2: ${R(1000)} Pix em 10/01/2027`);
    expect(
      fraseDaAlteracao(
        linha({ operation: "delete", installment_id: "i2", before: PARCELA }),
        "BRL",
        "Renato",
      ),
    ).toBe("Renato removeu a parcela 2");
  });

  it("em dólar, o valor sai em US$", () => {
    const l = linha({ before: { amount: 1000 }, after: { amount: 1200 } });
    expect(fraseDaAlteracao(l, "USD", "Renato")).toBe(
      `Renato mudou o total de ${formatarMoeda(1000, "USD")} para ${formatarMoeda(1200, "USD")}`,
    );
  });

  it("coluna sem frase própria: diz que alterou, sem inventar", () => {
    expect(
      fraseDaAlteracao(linha({ before: { notes: null }, after: { notes: "x" } }), "BRL", "Renato"),
    ).toBe("Renato alterou a cobrança");
    expect(
      fraseDaAlteracao(
        linha({ installment_id: "i1", before: { notes: null }, after: { notes: "x" } }),
        "BRL",
        "Renato",
        1,
      ),
    ).toBe("Renato alterou a parcela 1");
  });

  it("sem login: Sistema", () => {
    const l = linha({ operation: "insert", after: COBRANCA, changed_by: null, changed_by_email: "Sistema" });
    expect(fraseDaAlteracao(l, "BRL", quemFez(l, new Map()))).toBe("Sistema criou a cobrança");
  });
});

describe("quemFez", () => {
  it("nome e e-mail guardado juntos: o nome não esconde quem de fato foi", () => {
    const l = linha({});
    expect(quemFez(l, new Map([["u1", "Renato"]]))).toBe("Renato (renato@duli.com)");
  });

  it("sem nome, o e-mail guardado na hora", () => {
    expect(quemFez(linha({}), new Map())).toBe("renato@duli.com");
  });

  it("sem e-mail: o nome; sem nada, Sistema", () => {
    expect(quemFez(linha({ changed_by_email: "" }), new Map([["u1", "Renato"]]))).toBe("Renato");
    expect(quemFez(linha({ changed_by: null, changed_by_email: "" }), new Map())).toBe("Sistema");
  });
});

describe("numerosNaHora", () => {
  it("o número da parcela na hora de cada linha, voltando do atual pela renumeração", () => {
    // Do mais novo para o mais antigo: baixa (sem número), renumeração 1→2, baixa antiga.
    const novo = linha({ installment_id: "i1", before: { paid_on: null }, after: { paid_on: "2026-12-01" } });
    const renum = linha({ installment_id: "i1", before: { number: 1 }, after: { number: 2 } });
    const velho = linha({ installment_id: "i1", before: { paid_on: "2026-11-01" }, after: { paid_on: null } });
    const saiu = linha({ operation: "delete", installment_id: "i9", before: { ...PARCELA, id: "i9", number: 3 } });

    const n = numerosNaHora([novo, renum, saiu, velho], new Map([["i1", 2]]));

    expect(n.get(novo.id)).toBe(2);
    expect(n.get(renum.id)).toBe(2);
    expect(n.get(saiu.id)).toBe(3);
    expect(n.get(velho.id)).toBe(1);
  });
});

describe("alteracoesDaCobranca", () => {
  it("do mais novo ao mais antigo, e os nomes numa consulta só", async () => {
    const ordens: unknown[][] = [];
    const linhas = [
      linha({ changed_by: "u1" }),
      linha({ changed_by: "u2", changed_by_email: "ana@duli.com" }),
      linha({ changed_by: "u1" }),
      linha({ changed_by: null, changed_by_email: "Sistema" }),
    ];
    const perfis = vi.fn(async () => ({
      data: [
        { id: "u1", full_name: "Renato" },
        { id: "u2", full_name: null },
      ],
      error: null,
    }));
    const consulta = {
      select: () => consulta,
      eq: () => consulta,
      order: (...a: unknown[]) => {
        ordens.push(a);
        return ordens.length === 2 ? Promise.resolve({ data: linhas, error: null }) : consulta;
      },
    };
    const supabase = {
      from: vi.fn((tabela: string) =>
        tabela === "profiles"
          ? { select: () => ({ in: perfis }) }
          : tabela === "installments"
            ? { select: () => ({ eq: async () => ({ data: [], error: null }) }) }
            : consulta,
      ),
    };

    const r = await alteracoesDaCobranca(supabase as never, "c1");

    expect(r.error).toBeNull();
    expect(ordens).toEqual([
      ["changed_at", { ascending: false }],
      ["seq", { ascending: false }],
    ]);
    expect(perfis).toHaveBeenCalledTimes(1);
    expect(perfis).toHaveBeenCalledWith("id", ["u1", "u2"]);
    expect(r.alteracoes.map((a) => a.quem)).toEqual(["Renato (renato@duli.com)", "ana@duli.com", "Renato (renato@duli.com)", "Sistema"]);
  });
});

describe("alteracoesDaCobranca: o número da parcela", () => {
  function banco(linhas: Tables<"receivable_changes">[], parcelas: { id: string; number: number }[]) {
    const consulta = {
      select: () => consulta,
      eq: () => consulta,
      order: (campo: string) =>
        campo === "seq" ? Promise.resolve({ data: linhas, error: null }) : consulta,
    };
    const eqParcelas = vi.fn(async () => ({ data: parcelas, error: null }));
    return {
      eqParcelas,
      supabase: {
        from: (tabela: string) =>
          tabela === "installments"
            ? { select: () => ({ eq: eqParcelas }) }
            : tabela === "profiles"
              ? { select: () => ({ in: async () => ({ data: [], error: null }) }) }
              : consulta,
      },
    };
  }

  it("parte dos números do servidor, não do espelho: a renumeração na fila não muda a baixa antiga", async () => {
    // No servidor, i1 ainda é a parcela 1; no aparelho, uma edição na fila (ou
    // em conflito) a renumerou para 2. O registro não tem essa renumeração.
    const baixa = linha({ installment_id: "i1", before: { paid_on: null }, after: { paid_on: "2026-11-26" } });
    const b = banco([baixa], [{ id: "i1", number: 1 }]);

    const r = await alteracoesDaCobranca(b.supabase as never, "c1");

    expect(b.eqParcelas).toHaveBeenCalledWith("receivable_id", "c1");
    expect(r.alteracoes[0]?.numero).toBe(1);
    const a = r.alteracoes[0]!;
    expect(fraseDaAlteracao(a, "BRL", a.quem, a.numero)).toBe(
      "renato@duli.com deu baixa na parcela 1 em 26/11/2026",
    );
  });

  it("renumeração de outro aparelho que já subiu: as linhas mais novas saem com o número novo", async () => {
    const novo = linha({ installment_id: "i1", before: { due_on: "2026-12-26" }, after: { due_on: "2027-01-10" } });
    const renum = linha({ installment_id: "i1", before: { number: 1 }, after: { number: 2 } });
    const velho = linha({ installment_id: "i1", before: { paid_on: null }, after: { paid_on: "2026-11-26" } });
    const b = banco([novo, renum, velho], [{ id: "i1", number: 2 }]);

    const r = await alteracoesDaCobranca(b.supabase as never, "c1");

    expect(r.alteracoes.map((a) => a.numero)).toEqual([2, 2, 1]);
  });

  it("falha ao ler as parcelas: erro, em vez de número errado", async () => {
    const b = banco([linha({ installment_id: "i1" })], []);
    b.eqParcelas.mockResolvedValueOnce({ data: null, error: { message: "falhou" } } as never);

    const r = await alteracoesDaCobranca(b.supabase as never, "c1");

    expect(r.alteracoes).toEqual([]);
    expect(r.error).toBeTruthy();
  });
});
