// @vitest-environment node

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Json } from "@/lib/supabase/database.types";

import { entrarComo, fixture, type Cliente } from "./clientes";

/**
 * `criar_cobranca` (0076; spec, critérios 1, 3, 8, 9, 14, 16).
 *
 * A cobrança e as parcelas nascem numa chamada só, tudo-ou-nada, com a
 * organização tirada da pessoa — não do argumento, que o aparelho manda só
 * para a sobreposição (D3). Quem chama é a `staff` do parceiro, que não é da
 * gestão: a função é `security invoker`, vale a RLS dela.
 *
 * As pessoas criadas aqui saem em `afterAll`, e a cascata leva as cobranças.
 */

const MSG = {
  soma: "A soma das parcelas precisa fechar com o total.",
  valor: "Informe um valor maior que zero.",
  decimais: "Valor com mais de dois decimais.",
  vazia: "A cobrança precisa de ao menos uma parcela.",
  maximo: "No máximo 36 parcelas.",
  formato: "A cobrança veio num formato inválido.",
  pessoa: "Cliente não encontrado.",
};

type Parcela = { id: string; amount: Json; due_on: string; method: string; organization_id?: string };

function parcela(amount: Json, due_on = "2026-12-10", method = "pix"): Parcela {
  return { id: crypto.randomUUID(), amount, due_on, method };
}

describe("criar_cobranca", () => {
  let staff: Cliente;
  let dono: Cliente;
  let duli: Cliente;
  let executora: Cliente;
  let org: string;
  let pessoaId: string;
  const pessoas: { quem: () => Cliente; id: string }[] = [];

  function cobranca(amount: Json, extra: Record<string, Json> = {}) {
    return { id: crypto.randomUUID(), person_id: pessoaId, title: "Montagem do processo", amount, currency: "BRL", ...extra };
  }

  async function criar(quem: Cliente, p_cobranca: Record<string, Json>, p_parcelas: Parcela[]) {
    return quem.rpc("criar_cobranca", { p_cobranca, p_parcelas });
  }

  async function gravada(id: string) {
    const { data: c } = await staff.from("receivables").select("*").eq("id", id);
    const { data: p } = await staff
      .from("installments")
      .select("id, number, amount, due_on, method, organization_id, paid_on")
      .eq("receivable_id", id)
      .order("number");
    return { cobranca: c ?? [], parcelas: p ?? [] };
  }

  beforeAll(async () => {
    staff = await entrarComo("staff");
    dono = await entrarComo("parceiro");
    duli = await entrarComo("colaborador");
    executora = await entrarComo("executora");
    org = (await fixture(dono)).organization_id;

    const s = crypto.randomUUID().replace(/\D/g, "").padEnd(8, "0").slice(0, 8);
    const { data, error } = await dono
      .from("people")
      .insert({
        organization_id: org,
        full_name: `Criar cobrança ${s}`,
        email: `criar.cobranca.${s}@teste.dulihub`,
        phone_country_code: "+55",
        phone: `31${s}0`,
        lifecycle_stage: "client",
      })
      .select("id")
      .single();
    if (error) throw new Error(`Cliente descartável não criado: ${error.message}`);
    pessoaId = data.id;
    pessoas.push({ quem: () => dono, id: pessoaId });
  }, 60_000);

  afterAll(async () => {
    for (const { quem, id } of pessoas) await quem().from("people").delete().eq("id", id);
  });

  it("31.000 em 16.000 Pix + 15.000 Cartão: cobrança e duas parcelas, com a organização da pessoa", async () => {
    // A organização mandada no argumento é ignorada (D3): vem da pessoa.
    const c = cobranca(31000, { organization_id: crypto.randomUUID() });
    const ps = [
      { ...parcela(16000, "2026-11-26", "pix"), organization_id: crypto.randomUUID() },
      parcela(15000, "2026-12-10", "cartao"),
    ];

    const { data, error } = await criar(staff, c, ps);
    expect(error).toBeNull();
    expect(data).toBe(c.id);

    const { cobranca: [cab], parcelas } = await gravada(c.id);
    expect(cab).toMatchObject({ organization_id: org, person_id: pessoaId, amount: 31000, currency: "BRL" });
    expect(parcelas).toEqual([
      { id: ps[0].id, number: 1, amount: 16000, due_on: "2026-11-26", method: "pix", organization_id: org, paid_on: null },
      { id: ps[1].id, number: 2, amount: 15000, due_on: "2026-12-10", method: "cartao", organization_id: org, paid_on: null },
    ]);

    // O registro de alterações (0074) continua valendo pela função.
    const { data: registro } = await staff
      .from("receivable_changes")
      .select("operation, installment_id, changed_by_email")
      .eq("receivable_id", c.id);
    expect(registro).toHaveLength(3);
    const email = (await staff.auth.getUser()).data.user!.email;
    for (const linha of registro!) {
      expect(linha.operation).toBe("insert");
      expect(linha.changed_by_email).toBe(email);
    }
  });

  it("numera pela data do vencimento; empate mantém a ordem da lista", async () => {
    const c = cobranca(400);
    const ps = [
      parcela(100, "2027-02-10"),
      parcela(100, "2026-12-10"),
      parcela(100, "2027-01-10"),
      parcela(100, "2026-12-10"),
    ];

    expect((await criar(staff, c, ps)).error).toBeNull();

    const { parcelas } = await gravada(c.id);
    expect(parcelas.map((p) => p.id)).toEqual([ps[1].id, ps[3].id, ps[2].id, ps[0].id]);
    expect(parcelas.map((p) => p.number)).toEqual([1, 2, 3, 4]);
  });

  it("soma que não fecha é recusada, e nada é gravado (nem a cobrança)", async () => {
    const c = cobranca(31000);
    const { error } = await criar(staff, c, [parcela(15500), parcela(15000)]);
    expect(error?.message).toBe(MSG.soma);
    expect(await gravada(c.id)).toEqual({ cobranca: [], parcelas: [] });
  });

  it("recusa no meio da gravação desfaz a cobrança inteira", async () => {
    // Id de parcela repetido só cai no `insert` da segunda parcela, depois da
    // cobrança e da primeira já gravadas: a recusa leva as duas junto.
    const c = cobranca(200);
    const repetida = parcela(100);
    const { error } = await criar(staff, c, [repetida, { ...parcela(100), id: repetida.id }]);
    expect(error).not.toBeNull();
    expect(await gravada(c.id)).toEqual({ cobranca: [], parcelas: [] });
  });

  it("valor zero ou negativo é recusado", async () => {
    for (const ps of [[parcela(0), parcela(31000)], [parcela(-1), parcela(31001)]]) {
      const c = cobranca(31000);
      expect((await criar(staff, c, ps)).error?.message).toBe(MSG.valor);
      expect((await gravada(c.id)).cobranca).toEqual([]);
    }
  });

  it("valor com mais de dois decimais é recusado, mesmo quando a soma bate", async () => {
    const c = cobranca(1000);
    const { error } = await criar(staff, c, [parcela(333.335), parcela(333.335), parcela(333.33)]);
    expect(error?.message).toBe(MSG.decimais);
    expect((await gravada(c.id)).cobranca).toEqual([]);
  });

  it("valor como texto é recusado, na parcela e no total", async () => {
    const naParcela = cobranca(31000);
    expect((await criar(staff, naParcela, [parcela("16000"), parcela(15000)])).error?.message).toBe(MSG.formato);

    const noTotal = cobranca("31000");
    expect((await criar(staff, noTotal, [parcela(16000), parcela(15000)])).error?.message).toBe(MSG.formato);

    expect((await gravada(naParcela.id)).cobranca).toEqual([]);
    expect((await gravada(noTotal.id)).cobranca).toEqual([]);
  });

  it("lista vazia, mais de 36 parcelas e forma fora da lista são recusadas", async () => {
    expect((await criar(staff, cobranca(100), [])).error?.message).toBe(MSG.vazia);

    const muitas = Array.from({ length: 37 }, () => parcela(1));
    expect((await criar(staff, cobranca(37), muitas)).error?.message).toBe(MSG.maximo);

    const c = cobranca(100);
    expect((await criar(staff, c, [parcela(100, "2026-12-10", "dinheiro")])).error?.message).toBe(MSG.formato);
    expect((await gravada(c.id)).cobranca).toEqual([]);
  });

  it("a mesma chamada duas vezes grava uma cobrança só", async () => {
    const c = cobranca(200);
    const ps = [parcela(100, "2026-12-10"), parcela(100, "2027-01-10")];

    expect((await criar(staff, c, ps)).data).toBe(c.id);
    const segunda = await criar(staff, c, ps);
    expect(segunda.error).toBeNull();
    expect(segunda.data).toBe(c.id);

    const { cobranca: cab, parcelas } = await gravada(c.id);
    expect(cab).toHaveLength(1);
    expect(parcelas).toHaveLength(2);
  });

  it("reenviada depois de renomear e dar baixa, conta como gravada e não muda nada", async () => {
    const c = cobranca(200);
    const ps = [parcela(100, "2026-12-10"), parcela(100, "2027-01-10")];
    expect((await criar(staff, c, ps)).error).toBeNull();

    expect((await staff.from("receivables").update({ title: "Renomeada" }).eq("id", c.id)).error).toBeNull();
    expect((await staff.from("installments").update({ paid_on: "2026-11-26" }).eq("id", ps[0].id)).error).toBeNull();

    const reenvio = await criar(staff, c, ps);
    expect(reenvio.error).toBeNull();
    expect(reenvio.data).toBe(c.id);

    const { cobranca: [cab], parcelas } = await gravada(c.id);
    expect(cab.title).toBe("Renomeada");
    expect(parcelas.map((p) => p.paid_on)).toEqual(["2026-11-26", null]);
  });

  it("cliente de parceiro: nasce com a organização do cliente, não a de quem chama", async () => {
    const { data: orgs, error: erroOrgs } = await executora
      .from("organizations")
      .select("id, slug")
      .in("slug", ["executora-teste", "parceiro-teste"]);
    if (erroOrgs) throw new Error(`Organizações ilegíveis: ${erroOrgs.message}`);
    const orgExecutora = orgs!.find((o) => o.slug === "executora-teste")!.id;
    const orgParceiro = orgs!.find((o) => o.slug === "parceiro-teste")!.id;

    const { data: criado, error: erroCliente } = await executora.rpc("criar_cliente", {
      p_organizacao: orgExecutora,
      p_parceiro: orgParceiro,
      p_novo_contato: { full_name: `Cobrança de parceiro ${crypto.randomUUID().slice(0, 8)}` },
      p_confirmar_contato_parecido: true,
    });
    if (erroCliente) throw new Error(`Cliente de parceiro não criado: ${erroCliente.message}`);
    const clienteId = (criado as { pessoa: string }).pessoa;
    pessoas.push({ quem: () => executora, id: clienteId });

    // O aparelho da executora poderia carimbar a organização do parceiro
    // (o I24); a função tira a do cliente.
    const c = { ...cobranca(3000), person_id: clienteId, currency: "USD", organization_id: orgParceiro };
    const { error } = await criar(executora, c, [parcela(1500, "2026-12-10"), parcela(1500, "2027-01-10")]);
    expect(error).toBeNull();

    const { data: cab } = await executora.from("receivables").select("organization_id, currency").eq("id", c.id).single();
    expect(cab).toEqual({ organization_id: orgExecutora, currency: "USD" });
    const { data: parcelas } = await executora.from("installments").select("organization_id").eq("receivable_id", c.id);
    expect(parcelas).toEqual([{ organization_id: orgExecutora }, { organization_id: orgExecutora }]);
  });

  it("outra organização não enxerga a pessoa: recusada, e nada é gravado", async () => {
    const c = cobranca(100);
    const { error } = await criar(duli, c, [parcela(100)]);
    expect(error?.message).toBe(MSG.pessoa);
    expect((await gravada(c.id)).cobranca).toEqual([]);
  });
});
