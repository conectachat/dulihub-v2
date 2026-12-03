// @vitest-environment node

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Json } from "@/lib/supabase/database.types";

import { entrarComo, fixture, type Cliente } from "./clientes";

/**
 * `reprogramar_cobranca` (0077; spec, critérios 4, 5, 6, 8, 11, 13, 14, 17, e
 * "Concorrência").
 *
 * O plano inteiro de parcelas numa chamada só, tudo-ou-nada. Cenário base: o
 * caso do Renato — EB-2 NIW de R$ 31.000 em 15.500 Pix em 26/11 (paga) +
 * 15.500 Pix em 10/12, criado pela `criar_cobranca` (0076). Quem chama é a
 * `staff`, que não é da gestão: a função é `security invoker` (critério 13).
 *
 * Cada cenário tem a própria pessoa, para o histórico dela ter só as
 * atividades do cenário. As pessoas saem em `afterAll`, e a cascata leva as
 * cobranças e os anexos.
 */

const MSG = {
  naoEncontrada: "Cobrança não encontrada.",
  pagaSai: "A parcela 1 já foi paga — desfaça a baixa antes de removê-la.",
  pagaVencimento: "Parcela paga não muda de vencimento.",
  anexo: "Remova os anexos antes.",
  soma: "A soma das parcelas precisa fechar com o total.",
  valor: "Informe um valor maior que zero.",
  decimais: "Valor com mais de dois decimais.",
  vazia: "A cobrança precisa de ao menos uma parcela.",
  maximo: "No máximo 36 parcelas.",
  formato: "A cobrança veio num formato inválido.",
};

const OCORRIDO = "2026-11-27T15:30:00.000Z";

type Parcela = { id: string; amount: Json; due_on: string; method: string; organization_id?: string };
type Base = { id: string; pessoa: string; p1: string; p2: string };

const parcela = (id: string, amount: Json, due_on: string, method = "pix"): Parcela => ({ id, amount, due_on, method });
const nova = (amount: Json, due_on: string, method = "pix") => parcela(crypto.randomUUID(), amount, due_on, method);

describe("reprogramar_cobranca", () => {
  let staff: Cliente;
  let dono: Cliente;
  let duli: Cliente;
  let org: string;
  let staffId: string;
  const pessoas: string[] = [];

  async function novaPessoa() {
    const s = crypto.randomUUID().replace(/\D/g, "").padEnd(8, "0").slice(0, 8);
    const { data, error } = await dono
      .from("people")
      .insert({
        organization_id: org,
        full_name: `Reprogramar cobrança ${s}`,
        email: `reprogramar.cobranca.${s}@teste.dulihub`,
        phone_country_code: "+55",
        phone: `31${s}0`,
        lifecycle_stage: "client",
      })
      .select("id")
      .single();
    if (error) throw new Error(`Cliente descartável não criado: ${error.message}`);
    pessoas.push(data.id);
    return data.id;
  }

  /** 31.000 em 15.500 Pix 26/11 (paga) + 15.500 Pix 10/12. */
  async function base(extra: Record<string, Json> = {}): Promise<Base> {
    const pessoa = await novaPessoa();
    const id = crypto.randomUUID();
    const p1 = nova(15500, "2026-11-26");
    const p2 = nova(15500, "2026-12-10");
    const { error } = await staff.rpc("criar_cobranca", {
      p_cobranca: { id, person_id: pessoa, title: "EB-2 NIW", amount: 31000, currency: "BRL", ...extra },
      p_parcelas: [p1, p2],
    });
    if (error) throw new Error(`Cobrança base não criada: ${error.message}`);
    const baixa = await staff.from("installments").update({ paid_on: "2026-11-26", paid_rate: 5.25 }).eq("id", p1.id);
    if (baixa.error) throw new Error(`Baixa não dada: ${baixa.error.message}`);
    return { id, pessoa, p1: p1.id, p2: p2.id };
  }

  async function reprogramar(quem: Cliente, p_id: string, p_amount: number, p_parcelas: Parcela[]) {
    return quem.rpc("reprogramar_cobranca", { p_id, p_amount, p_parcelas, p_ocorrido_em: OCORRIDO });
  }

  async function estado(id: string) {
    const { data: c } = await staff.from("receivables").select("amount").eq("id", id).single();
    const { data: p } = await staff
      .from("installments")
      .select("id, number, amount, due_on, method, paid_on, paid_rate")
      .eq("receivable_id", id)
      .order("number");
    return { amount: c?.amount, parcelas: p ?? [] };
  }

  async function atividades(pessoa: string) {
    const { data, error } = await staff
      .from("activities")
      .select("description, occurred_at, created_by")
      .eq("person_id", pessoa)
      .eq("type", "parcelas_alteradas");
    if (error) throw new Error(`Atividades ilegíveis: ${error.message}`);
    return data;
  }

  async function registro(id: string) {
    const { data, error } = await staff
      .from("receivable_changes")
      .select("installment_id, operation, after")
      .eq("receivable_id", id)
      .order("changed_at")
      .order("seq");
    if (error) throw new Error(`Registro ilegível: ${error.message}`);
    return data;
  }

  beforeAll(async () => {
    staff = await entrarComo("staff");
    dono = await entrarComo("parceiro");
    duli = await entrarComo("colaborador");
    org = (await fixture(dono)).organization_id;
    staffId = (await staff.auth.getUser()).data.user!.id;
  }, 60_000);

  afterAll(async () => {
    for (const id of pessoas) await dono.from("people").delete().eq("id", id);
  });

  it("o caso do Renato: 16.000 Pix (paga, baixa intacta) + 15.000 Cartão, e uma atividade com a frase", async () => {
    const b = await base();
    // A organização mandada na parcela é ignorada (D3).
    const plano = [
      { ...parcela(b.p1, 16000, "2026-11-26", "pix"), organization_id: crypto.randomUUID() },
      parcela(b.p2, 15000, "2026-12-10", "cartao"),
    ];

    expect((await reprogramar(staff, b.id, 31000, plano)).error).toBeNull();

    expect(await estado(b.id)).toEqual({
      amount: 31000,
      parcelas: [
        { id: b.p1, number: 1, amount: 16000, due_on: "2026-11-26", method: "pix", paid_on: "2026-11-26", paid_rate: 5.25 },
        { id: b.p2, number: 2, amount: 15000, due_on: "2026-12-10", method: "cartao", paid_on: null, paid_rate: null },
      ],
    });

    const [atividade, ...outras] = await atividades(b.pessoa);
    expect(outras).toEqual([]);
    expect(atividade.description).toBe(
      "Parcelas de EB-2 NIW alteradas: parcela 1 de R$ 15.500,00 para R$ 16.000,00; parcela 2 de R$ 15.500,00 Pix para R$ 15.000,00 Cartão.",
    );
    expect(new Date(atividade.occurred_at).toISOString()).toBe(OCORRIDO);
    expect(atividade.created_by).toBe(staffId);
  });

  it("o mesmo plano de novo não muda nada e não grava segunda atividade", async () => {
    const b = await base();
    const plano = [parcela(b.p1, 16000, "2026-11-26"), parcela(b.p2, 15000, "2026-12-10", "cartao")];
    expect((await reprogramar(staff, b.id, 31000, plano)).error).toBeNull();
    const depois = await estado(b.id);
    const linhas = (await registro(b.id)).length;

    expect((await reprogramar(staff, b.id, 31000, plano)).error).toBeNull();

    expect(await estado(b.id)).toEqual(depois);
    expect(await registro(b.id)).toHaveLength(linhas);
    expect(await atividades(b.pessoa)).toHaveLength(1);
  });

  it("parcela paga não sai e não muda de vencimento", async () => {
    const b = await base();
    const antes = await estado(b.id);

    expect((await reprogramar(staff, b.id, 31000, [parcela(b.p2, 31000, "2026-12-10")])).error?.message).toBe(MSG.pagaSai);
    const outroDia = [parcela(b.p1, 15500, "2026-11-27"), parcela(b.p2, 15500, "2026-12-10")];
    expect((await reprogramar(staff, b.id, 31000, outroDia)).error?.message).toBe(MSG.pagaVencimento);

    expect(await estado(b.id)).toEqual(antes);
    expect(await atividades(b.pessoa)).toEqual([]);
  });

  it("parcela em aberto fora da lista sai; id novo entra; a removida vem antes na atividade", async () => {
    const b = await base();
    const entra = nova(15500, "2027-01-10", "boleto");

    expect((await reprogramar(staff, b.id, 31000, [parcela(b.p1, 15500, "2026-11-26"), entra])).error).toBeNull();

    const { parcelas } = await estado(b.id);
    expect(parcelas.map((p) => [p.id, p.number, p.method])).toEqual([
      [b.p1, 1, "pix"],
      [entra.id, 2, "boleto"],
    ]);
    const { data: nascida } = await staff.from("installments").select("organization_id").eq("id", entra.id).single();
    expect(nascida).toEqual({ organization_id: org });
    // A removida é a 2 antiga e a nova vira a 2: removida primeiro, senão a
    // linha do tempo lê "2 incluída; 2 removida" (0078).
    expect((await atividades(b.pessoa)).map((a) => a.description)).toEqual([
      "Parcelas de EB-2 NIW alteradas: parcela 2 removida; parcela 2 incluída: R$ 15.500,00 Boleto em 10/01/2027.",
    ]);
  });

  it("parcela com anexo fora da lista: a recusa da 0048, e nada muda", async () => {
    const b = await base();
    const anexo = crypto.randomUUID();
    const { error: erroAnexo } = await staff.from("installment_files").insert({
      id: anexo,
      organization_id: org,
      installment_id: b.p2,
      kind: "boleto",
      filename: "boleto.pdf",
      storage_path: `${org}/${b.pessoa}/${b.id}/${b.p2}/${anexo}/boleto.pdf`,
    });
    if (erroAnexo) throw new Error(`Anexo não criado: ${erroAnexo.message}`);
    const antes = await estado(b.id);

    // Muda também o valor da paga: a recusa tem de desfazer isso junto.
    const plano = [parcela(b.p1, 16000, "2026-11-26"), nova(15000, "2027-01-10")];
    expect((await reprogramar(staff, b.id, 31000, plano)).error?.message).toBe(MSG.anexo);

    expect(await estado(b.id)).toEqual(antes);
    expect(await atividades(b.pessoa)).toEqual([]);
  });

  it("id de parcela de outra cobrança é recusado, e nenhuma das duas muda", async () => {
    const a = await base();
    const b = await base();
    const [antesA, antesB] = [await estado(a.id), await estado(b.id)];

    const plano = [parcela(a.p1, 15500, "2026-11-26"), parcela(b.p2, 15500, "2026-12-10")];
    expect((await reprogramar(staff, a.id, 31000, plano)).error?.message).toBe(MSG.formato);

    expect(await estado(a.id)).toEqual(antesA);
    expect(await estado(b.id)).toEqual(antesB);
  });

  it("parcela nova antes da paga renumera: cada parcela atualizada uma vez, sem número intermediário", async () => {
    const b = await base();
    const entra = nova(1000, "2026-11-01");
    const antes = (await registro(b.id)).length;

    const plano = [parcela(b.p1, 15500, "2026-11-26"), parcela(b.p2, 14500, "2026-12-10"), entra];
    expect((await reprogramar(staff, b.id, 31000, plano)).error).toBeNull();

    const { parcelas } = await estado(b.id);
    expect(parcelas.map((p) => [p.id, p.number, p.paid_on])).toEqual([
      [entra.id, 1, null],
      [b.p1, 2, "2026-11-26"],
      [b.p2, 3, null],
    ]);

    const novas = (await registro(b.id)).slice(antes);
    const numeros = (id: string) =>
      novas.filter((l) => l.installment_id === id).map((l) => [l.operation, (l.after as { number?: number }).number]);
    expect(numeros(entra.id)).toEqual([["insert", 1]]);
    expect(numeros(b.p1)).toEqual([["update", 2]]);
    expect(numeros(b.p2)).toEqual([["update", 3]]);
  });

  it("mudar o total: grava o total novo e conta na atividade; acima do valor de tabela, a recusa do check", async () => {
    const b = await base();
    const plano = [parcela(b.p1, 16000, "2026-11-26"), parcela(b.p2, 16000, "2026-12-10")];
    expect((await reprogramar(staff, b.id, 32000, plano)).error).toBeNull();
    expect((await estado(b.id)).amount).toBe(32000);
    const [atividade] = await atividades(b.pessoa);
    expect(atividade.description).toContain("total de R$ 31.000,00 para R$ 32.000,00");

    const comTabela = await base({ list_amount: 31000 });
    const antes = await estado(comTabela.id);
    const acima = [parcela(comTabela.p1, 16000, "2026-11-26"), parcela(comTabela.p2, 16000, "2026-12-10")];
    const { error } = await reprogramar(staff, comTabela.id, 32000, acima);
    expect(error?.code).toBe("23514");
    expect(error?.message).toContain("receivables_desconto_coerente");
    expect(await estado(comTabela.id)).toEqual(antes);
    expect(await atividades(comTabela.pessoa)).toEqual([]);
  });

  it("as recusas da criação valem aqui: soma, decimais, zero, vazia, 37, texto, forma", async () => {
    const b = await base();
    const antes = await estado(b.id);
    const p1 = (amount: Json) => parcela(b.p1, amount, "2026-11-26");
    const p2 = (amount: Json, method = "pix") => parcela(b.p2, amount, "2026-12-10", method);

    const casos: [number, Parcela[], string][] = [
      [31000, [p1(16000), p2(15500)], MSG.soma],
      [31000, [p1(15500), p2(15499.995), nova(0.005, "2027-01-10")], MSG.decimais],
      [31000, [p1(15500), p2(15500), nova(0, "2027-01-10")], MSG.valor],
      [31000, [], MSG.vazia],
      [31000, [p1(15500), p2(15464), ...Array.from({ length: 35 }, () => nova(1, "2027-01-10"))], MSG.maximo],
      [31000, [p1("16000"), p2(15000)], MSG.formato],
      [31000, [p1(15500), p2(15500, "dinheiro")], MSG.formato],
    ];
    for (const [total, plano, frase] of casos) {
      expect((await reprogramar(staff, b.id, total, plano)).error?.message, frase).toBe(frase);
    }

    expect(await estado(b.id)).toEqual(antes);
    expect(await atividades(b.pessoa)).toEqual([]);
  });

  it("outra organização: cobrança não encontrada, e nada muda", async () => {
    const b = await base();
    const antes = await estado(b.id);

    const plano = [parcela(b.p1, 16000, "2026-11-26"), parcela(b.p2, 15000, "2026-12-10", "cartao")];
    expect((await reprogramar(duli, b.id, 31000, plano)).error?.message).toBe(MSG.naoEncontrada);

    expect(await estado(b.id)).toEqual(antes);
    expect(await atividades(b.pessoa)).toEqual([]);
  });
});
