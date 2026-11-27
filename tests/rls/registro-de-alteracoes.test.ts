// @vitest-environment node

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Tables } from "@/lib/supabase/database.types";

import { entrarComo, fixture, type Cliente } from "./clientes";

/**
 * Registro de quem alterou cobrança e parcela (0074, spec §5).
 *
 * Quem escreve é o gatilho, e só ele: a fila, o Ganho e um `update` pela API
 * caem todos no mesmo lugar. O que se prova aqui é o que a tela vai mostrar —
 * uma linha por mudança de verdade, só as colunas que mudaram, o nome de quem
 * fez — e o que ninguém consegue: mexer no registro, ler o da outra
 * organização, ou perder o registro quando a cobrança (ou a pessoa) some.
 *
 * As linhas ficam nas organizações de teste depois da suíte, de propósito: o
 * registro não se apaga, nem para limpar teste (spec §5).
 */

type Linha = Tables<"receivable_changes">;

/**
 * Cliente descartável, criado pela gestão: cobrança em contato que ainda não é
 * cliente só nasce pela gestão (o gatilho da cobrança promove), e o registro
 * aqui é o da `staff`. Apagado em `afterAll`, com a cascata.
 */
async function clienteDescartavel(gestao: Cliente, organizationId: string, rotulo: string) {
  const s = crypto.randomUUID().replace(/\D/g, "").padEnd(8, "0").slice(0, 8);
  const { data, error } = await gestao
    .from("people")
    .insert({
      organization_id: organizationId,
      full_name: `${rotulo} ${s}`,
      email: `registro.${s}@teste.dulihub`,
      phone_country_code: "+55",
      phone: `31${s}0`,
      lifecycle_stage: "client",
    })
    .select("id")
    .single();
  if (error) throw new Error(`Cliente descartável não criado: ${error.message}`);
  return data.id;
}

describe("registro de alterações", () => {
  let staff: Cliente;
  let dono: Cliente;
  let duli: Cliente;
  let org: string;
  let staffId: string;
  let staffNome: string;
  let pessoaId: string;
  let cobrancaId: string;
  let parcelaIds: string[] = [];
  const pessoas: string[] = [];

  async function linhas(cliente: Cliente, receivableId: string): Promise<Linha[]> {
    const { data, error } = await cliente
      .from("receivable_changes")
      .select("*")
      .eq("receivable_id", receivableId)
      .order("changed_at");
    if (error) throw new Error(`Registro ilegível: ${error.message}`);
    return data;
  }

  beforeAll(async () => {
    staff = await entrarComo("staff");
    dono = await entrarComo("parceiro");
    duli = await entrarComo("colaborador");

    org = (await fixture(dono)).organization_id;

    const { data: eu } = await staff.auth.getUser();
    staffId = eu.user!.id;
    const { data: perfil, error: erroPerfil } = await staff
      .from("profiles")
      .select("full_name, email")
      .eq("id", staffId)
      .single();
    if (erroPerfil) throw new Error(`Perfil ilegível: ${erroPerfil.message}`);
    // Sem nome no perfil, o registro guarda o e-mail (as contas de teste não
    // têm nome).
    staffNome = perfil.full_name?.trim() || perfil.email!;

    pessoaId = await clienteDescartavel(dono, org, "Registro de alterações");
    pessoas.push(pessoaId);

    const { data: cobranca, error } = await staff
      .from("receivables")
      .insert({ organization_id: org, person_id: pessoaId, title: "A", amount: 200 })
      .select("id")
      .single();
    if (error) throw new Error(`Cobrança não criada: ${error.message}`);
    cobrancaId = cobranca.id;

    const { data: parcelas, error: erroParcelas } = await staff
      .from("installments")
      .insert([
        { organization_id: org, receivable_id: cobrancaId, number: 1, amount: 100, due_on: "2026-12-10", method: "pix" },
        { organization_id: org, receivable_id: cobrancaId, number: 2, amount: 100, due_on: "2027-01-10", method: "pix" },
      ])
      .select("id, number")
      .order("number");
    if (erroParcelas) throw new Error(`Parcelas não criadas: ${erroParcelas.message}`);
    parcelaIds = parcelas.map((p) => p.id);
  }, 60_000);

  afterAll(async () => {
    // A cascata da pessoa leva cobrança e parcelas; o registro fica.
    if (pessoas.length) await dono.from("people").delete().in("id", pessoas);
  });

  it("criar a cobrança com duas parcelas grava três linhas de inclusão, com quem fez", async () => {
    const registro = await linhas(staff, cobrancaId);

    expect(registro).toHaveLength(3);
    for (const linha of registro) {
      expect(linha.operation).toBe("insert");
      expect(linha.organization_id).toBe(org);
      expect(linha.person_id).toBe(pessoaId);
      expect(linha.changed_by).toBe(staffId);
      expect(linha.changed_by_name).toBe(staffNome);
      expect(linha.before).toBeNull();
    }

    const daCobranca = registro.filter((l) => l.installment_id === null);
    expect(daCobranca).toHaveLength(1);
    expect(daCobranca[0].after).toMatchObject({ id: cobrancaId, title: "A" });

    expect(registro.map((l) => l.installment_id).filter(Boolean).sort()).toEqual([...parcelaIds].sort());
  });

  it("renomear grava só o título, sem updated_at", async () => {
    const { error } = await staff.from("receivables").update({ title: "B" }).eq("id", cobrancaId);
    expect(error).toBeNull();

    const registro = await linhas(staff, cobrancaId);
    const updates = registro.filter((l) => l.operation === "update");
    expect(updates).toHaveLength(1);
    expect(updates[0].installment_id).toBeNull();
    expect(updates[0].before).toEqual({ title: "A" });
    expect(updates[0].after).toEqual({ title: "B" });
  });

  it("dar baixa grava uma linha; update sem mudança não grava nada", async () => {
    const baixa = await staff.from("installments").update({ paid_on: "2026-11-26" }).eq("id", parcelaIds[0]);
    expect(baixa.error).toBeNull();

    let registro = await linhas(staff, cobrancaId);
    const daParcela = registro.filter((l) => l.operation === "update" && l.installment_id === parcelaIds[0]);
    expect(daParcela).toHaveLength(1);
    expect(daParcela[0].before).toEqual({ paid_on: null });
    expect(daParcela[0].after).toEqual({ paid_on: "2026-11-26" });
    expect(daParcela[0].person_id).toBe(pessoaId);

    const antes = registro.length;
    const igual = await staff.from("installments").update({ paid_on: "2026-11-26" }).eq("id", parcelaIds[0]);
    expect(igual.error).toBeNull();
    const mesmoTitulo = await staff.from("receivables").update({ title: "B" }).eq("id", cobrancaId);
    expect(mesmoTitulo.error).toBeNull();

    registro = await linhas(staff, cobrancaId);
    expect(registro).toHaveLength(antes);
  });

  it("ninguém altera nem apaga o registro, nem a gestão", async () => {
    const [primeira] = await linhas(dono, cobrancaId);
    expect(primeira).toBeDefined();

    for (const cliente of [dono, staff]) {
      const alterado = await cliente
        .from("receivable_changes")
        .update({ changed_by_name: "Forjado" })
        .eq("id", primeira.id)
        .select("id");
      expect(alterado.error).not.toBeNull();

      const apagado = await cliente.from("receivable_changes").delete().eq("id", primeira.id).select("id");
      expect(apagado.error).not.toBeNull();

      const incluido = await cliente.from("receivable_changes").insert({
        organization_id: org,
        receivable_id: cobrancaId,
        operation: "insert",
        changed_by_name: "Forjado",
      });
      expect(incluido.error).not.toBeNull();
    }

    const depois = await linhas(dono, cobrancaId);
    expect(depois.find((l) => l.id === primeira.id)?.changed_by_name).toBe(staffNome);
    expect(depois.some((l) => l.changed_by_name === "Forjado")).toBe(false);
  });

  it("outra organização não lê o registro", async () => {
    expect(await linhas(duli, cobrancaId)).toEqual([]);
  });

  it("excluir a cobrança grava a exclusão dela e das parcelas, e o registro fica", async () => {
    const antes = (await linhas(staff, cobrancaId)).length;

    const apagada = await staff.from("receivables").delete().eq("id", cobrancaId).select("id");
    expect(apagada.error).toBeNull();
    expect(apagada.data).toHaveLength(1);

    const registro = await linhas(staff, cobrancaId);
    const exclusoes = registro.filter((l) => l.operation === "delete");
    expect(registro).toHaveLength(antes + 3);
    expect(exclusoes).toHaveLength(3);

    const daCobranca = exclusoes.filter((l) => l.installment_id === null);
    expect(daCobranca).toHaveLength(1);
    expect(daCobranca[0].person_id).toBe(pessoaId);
    expect(daCobranca[0].after).toBeNull();
    expect(daCobranca[0].before).toMatchObject({ id: cobrancaId, title: "B" });

    // As parcelas saem em cascata depois do cabeçalho: a cobrança já não
    // existe para dizer a pessoa, e a linha fica com `person_id` nulo.
    const dasParcelas = exclusoes.filter((l) => l.installment_id !== null);
    expect(dasParcelas.map((l) => l.installment_id).sort()).toEqual([...parcelaIds].sort());
    for (const linha of dasParcelas) {
      expect(linha.person_id).toBeNull();
      expect(linha.receivable_id).toBe(cobrancaId);
      expect(linha.after).toBeNull();
    }

    expect(registro.filter((l) => l.operation === "insert")).toHaveLength(3);
  });

  it("excluir uma pessoa com cobrança continua funcionando, e o registro fica", async () => {
    const outra = await clienteDescartavel(dono, org, "Registro pessoa excluída");
    pessoas.push(outra);

    const { data: cobranca, error } = await staff
      .from("receivables")
      .insert({ organization_id: org, person_id: outra, title: "Da pessoa excluída", amount: 50 })
      .select("id")
      .single();
    if (error) throw new Error(`Cobrança não criada: ${error.message}`);

    const parcela = await staff.from("installments").insert({
      organization_id: org,
      receivable_id: cobranca.id,
      number: 1,
      amount: 50,
      due_on: "2026-12-10",
      method: "pix",
    });
    expect(parcela.error).toBeNull();

    const apagada = await dono.from("people").delete().eq("id", outra).select("id");
    expect(apagada.error).toBeNull();
    expect(apagada.data).toHaveLength(1);

    const registro = await linhas(staff, cobranca.id);
    expect(registro.map((l) => l.operation).sort()).toEqual(["delete", "delete", "insert", "insert"]);
  });
});
