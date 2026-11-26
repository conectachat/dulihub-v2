// @vitest-environment node

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ACEITE, anonimoDeTeste, fichaCompleta } from "../ficha-de-teste";
import { entrarComo, fixture, type Cliente } from "./clientes";

/**
 * O banco do contrato (0072, contrato etapa A).
 *
 * - A versão do contrato só se grava por `gerar_contrato`, `editar_contrato` e
 *   `regerar_contrato`, que conferem dono ou gestão, negócio aberto, ficha
 *   conferida, forma confirmada e que a ficha e a forma são as que a tela leu.
 * - A versão que a tela viu é o `updated_at` como texto.
 * - Pela API, a versão não nasce, não muda e não se apaga; só a cascata leva.
 * - O modelo (`contract_templates`): membros leem, só a gestão grava.
 * - `ultimo_dia_para_assinar()`: 3 dias úteis a partir de hoje, como o link.
 *
 * Tudo em pessoas descartáveis da organização de teste, apagadas no fim.
 */

const s = crypto.randomUUID().replace(/-/g, "").slice(0, 8);

const MSG = {
  naoEncontrado: "Negócio não encontrado.",
  semPoder: "Só o dono do negócio ou a gestão mexem no contrato.",
  encerrado: "O negócio está encerrado; reabra para mexer no contrato.",
  semFicha: "Falta a ficha de cadastro do cliente.",
  porConferir: "Há uma ficha recebida por conferir. Confira antes de gerar o contrato.",
  semForma: "Falta a forma de pagamento confirmada.",
  mudouAoGerar: "A ficha ou a forma mudaram enquanto você olhava. Atualize a página.",
  mudouAoEditar: "A ficha ou a forma mudaram: use Gerar de novo.",
  versao: "O contrato mudou enquanto você olhava. Atualize a página.",
  jaTemRascunho: "Este negócio já tem um contrato em rascunho.",
  formato: "O contrato veio num formato inválido.",
  tamanho: "O contrato passou do tamanho máximo.",
  pelaTela: "Mude o contrato pela tela do negócio.",
};

const HISTORICO = {
  gerado: (n: number) => `Contrato gerado (versão ${n})`,
  geradoDeNovo: (n: number) => `Contrato gerado de novo (versão ${n})`,
};

const CORPO = (texto = "Contrato de prestação de serviços") => [
  { type: "p", children: [{ text: texto }] },
];

/** O dia de hoje em São Paulo, mais `dias`, como `AAAA-MM-DD`. */
function hojeMais(dias: number): string {
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const d = new Date(`${hoje}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * O oráculo do prazo, copiado de `forma-enviada.test.ts`: o dia de `de` em São
 * Paulo, mais 3 dias de segunda a sexta, e o instante 00h00 de São Paulo do dia
 * seguinte. São Paulo não tem horário de verão desde 2019: 00h00 é 03h00 UTC.
 */
function fimDoPrazo(de: Date): number {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(de);
  const d = new Date(`${dia}T12:00:00Z`);
  let uteis = 0;
  while (uteis < 3) {
    d.setUTCDate(d.getUTCDate() + 1);
    const semana = d.getUTCDay();
    if (semana !== 0 && semana !== 6) uteis += 1;
  }
  d.setUTCDate(d.getUTCDate() + 1);
  return Date.parse(`${d.toISOString().slice(0, 10)}T03:00:00Z`);
}

/** O último dia para assinar pelo oráculo: o fim do prazo menos um dia. */
function ultimoDiaPeloOraculo(de: Date): string {
  const d = new Date(fimDoPrazo(de));
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const FORMA = () => ({
  partes: [
    {
      label: "Entrada",
      method: "transferencia",
      currency: "USD",
      total: 2100,
      installments_count: 1,
      usd_equivalent: null,
      parcelas: [{ number: 1, amount: 2100, due_on: hojeMais(10) }],
    },
  ],
});

describe("o banco do contrato (0072)", { timeout: 120_000 }, () => {
  let parceiro: Cliente;
  let executora: Cliente;
  let duli: Cliente;
  let parceiroId: string;
  let org: string;
  let funilId: string;
  let primeiraAberta: string;
  let perdaId: string;
  let vistoId: string;
  const criadas: string[] = [];
  let contador = 0;

  async function novaPessoa(): Promise<string> {
    contador += 1;
    const { data, error } = await parceiro
      .from("people")
      .insert({ organization_id: org, full_name: `Contrato ${s} ${contador}`, lifecycle_stage: "opportunity" })
      .select("id")
      .single();
    if (error) throw new Error(`Pessoa descartável não criada: ${error.message}`);
    criadas.push(data.id);
    return data.id;
  }

  async function novoNegocio(pessoaId: string): Promise<string> {
    const { data, error } = await parceiro
      .from("opportunities")
      .insert({
        organization_id: org,
        person_id: pessoaId,
        pipeline_id: funilId,
        stage_id: primeiraAberta,
        title: `Contrato ${s}`,
        owner_id: parceiroId,
      })
      .select("id")
      .single();
    if (error) throw new Error(`Negócio não criado: ${error.message}`);
    return data.id;
  }

  /** Um link comum, a ficha enviada pelo anônimo de teste. Devolve o id do link. */
  async function fichaEnviada(pessoaId: string): Promise<string> {
    const { data: link, error } = await parceiro
      .from("registration_forms")
      .insert({
        organization_id: org,
        person_id: pessoaId,
        token: `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", ""),
        expires_at: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString(),
      })
      .select("id, token")
      .single();
    if (error) throw new Error(`Link não criado: ${error.message}`);
    const ficha = await anonimoDeTeste().rpc("enviar_ficha_de_cadastro", {
      p_token: link.token,
      p_dados: fichaCompleta(`Contrato ${s} ficha`),
      p_consentimento: ACEITE,
    });
    if (ficha.error) throw new Error(`Ficha não enviada: ${ficha.error.message}`);
    return link.id;
  }

  /** O "Conferi" da equipe, como `marcarConferida`. */
  async function conferir(linkId: string) {
    const { error } = await parceiro
      .from("registration_forms")
      .update({ reviewed_at: new Date().toISOString(), reviewed_by: parceiroId })
      .eq("id", linkId);
    if (error) throw new Error(`Ficha não conferida: ${error.message}`);
  }

  async function formaConfirmada(negocioId: string) {
    const item = await parceiro.from("opportunity_items").insert({
      organization_id: org,
      opportunity_id: negocioId,
      visa_type_id: vistoId,
      visa_name: "EB-2 NIW",
      amount: 6000,
      currency: "USD",
    });
    if (item.error) throw new Error(`Visto não criado: ${item.error.message}`);
    const salvo = await parceiro.rpc("salvar_forma_de_pagamento", { p_negocio: negocioId, p_forma: FORMA() });
    if (salvo.error) throw new Error(`Forma não salva: ${salvo.error.message}`);
    const ok = await parceiro.rpc("confirmar_forma_de_pagamento_pela_equipe", { p_negocio: negocioId });
    if (ok.error) throw new Error(`Forma não confirmada: ${ok.error.message}`);
  }

  /** O que a tela leu: a última resposta confirmada e a versão da pessoa, como texto. */
  async function lido(negocioId: string, pessoaId: string) {
    const { data: forma } = await parceiro
      .from("payment_plans")
      .select("id")
      .eq("opportunity_id", negocioId)
      .single();
    const { data: respostas, error } = await parceiro
      .from("payment_plan_responses")
      .select("id")
      .eq("plan_id", forma!.id)
      .in("decision", ["confirmada", "confirmada_pela_equipe"])
      .order("answered_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw new Error(`Respostas ilegíveis: ${error.message}`);
    const { data: pessoa } = await parceiro.from("people").select("updated_at").eq("id", pessoaId).single();
    return { resposta: respostas[0]!.id, pessoaVersao: pessoa!.updated_at };
  }

  /** Pessoa e negócio com a ficha conferida e a forma confirmada pela equipe. */
  async function leadPronto() {
    const pessoa = await novaPessoa();
    const negocio = await novoNegocio(pessoa);
    await conferir(await fichaEnviada(pessoa));
    await formaConfirmada(negocio);
    return { pessoa, negocio, ...(await lido(negocio, pessoa)) };
  }

  const gerar = (
    quem: Cliente,
    negocio: string,
    corpo: unknown,
    resposta: string,
    pessoaVersao: string,
  ) =>
    quem.rpc("gerar_contrato", {
      p_negocio: negocio,
      p_corpo: corpo as never,
      p_resposta: resposta,
      p_pessoa_versao: pessoaVersao,
    });

  const editar = (quem: Cliente, versao: string, lida: string, corpo: unknown) =>
    quem.rpc("editar_contrato", { p_versao: versao, p_versao_lida: lida, p_corpo: corpo as never });

  const regerar = (
    quem: Cliente,
    versao: string,
    lida: string,
    corpo: unknown,
    resposta: string,
    pessoaVersao: string,
  ) =>
    quem.rpc("regerar_contrato", {
      p_versao: versao,
      p_versao_lida: lida,
      p_corpo: corpo as never,
      p_resposta: resposta,
      p_pessoa_versao: pessoaVersao,
    });

  async function versaoDoContrato(id: string, quem: Cliente = parceiro) {
    const { data, error } = await quem
      .from("contract_versions")
      .select("id, number, status, body, updated_at, plan_response_id, person_updated_at")
      .eq("id", id);
    if (error) throw new Error(`Versão ilegível: ${error.message}`);
    return data[0] ?? null;
  }

  async function historico(pessoaId: string) {
    const { data, error } = await parceiro
      .from("activities")
      .select("type, description")
      .eq("person_id", pessoaId);
    if (error) throw new Error(`Histórico ilegível: ${error.message}`);
    return data;
  }

  /** Um lead pronto com o contrato gerado. */
  async function comContrato() {
    const lead = await leadPronto();
    const { data, error } = await gerar(parceiro, lead.negocio, CORPO(), lead.resposta, lead.pessoaVersao);
    if (error) throw new Error(`Contrato não gerado: ${error.message}`);
    const versao = (await versaoDoContrato(data as string))!;
    return { ...lead, versao: versao.id, lida: versao.updated_at };
  }

  beforeAll(async () => {
    [parceiro, executora, duli] = await Promise.all([
      entrarComo("parceiro"),
      entrarComo("executora"),
      entrarComo("colaborador"),
    ]);
    parceiroId = (await parceiro.auth.getUser()).data.user!.id;
    org = (await fixture(parceiro)).organization_id;

    const { data: funil, error: erroFunil } = await parceiro
      .from("pipelines")
      .select("id")
      .eq("organization_id", org)
      .eq("is_default", true)
      .single();
    if (erroFunil) throw new Error(`Funil ilegível: ${erroFunil.message}`);
    funilId = funil.id;

    const { data: etapas, error: erroEtapas } = await parceiro
      .from("pipeline_stages")
      .select("id, is_won, is_lost, position")
      .eq("pipeline_id", funilId);
    if (erroEtapas) throw new Error(`Etapas ilegíveis: ${erroEtapas.message}`);
    primeiraAberta = etapas
      .filter((e) => !e.is_won && !e.is_lost)
      .sort((a, b) => a.position - b.position)[0]!.id;
    perdaId = etapas.find((e) => e.is_lost)!.id;

    const { data: visto, error: erroVisto } = await parceiro
      .from("visa_types")
      .select("id")
      .eq("name", "Visto do Parceiro")
      .maybeSingle();
    if (erroVisto || !visto) throw new Error("Visto da fixture não existe. Aplique a 0021.");
    vistoId = visto.id;
  }, 60_000);

  // A limpeza do `finally`: roda mesmo com teste vermelho. A cascata da pessoa
  // leva negócio, forma, versões e histórico.
  afterAll(async () => {
    if (!criadas.length) return;
    const { error } = await parceiro.from("people").delete().in("id", criadas);
    if (error) throw new Error(`Pessoas descartáveis não apagadas: ${error.message}`);
  });

  it("gerar com tudo certo: rascunho, versão 1 e o histórico (1)", async () => {
    const lead = await leadPronto();
    const { data, error } = await gerar(parceiro, lead.negocio, CORPO(), lead.resposta, lead.pessoaVersao);
    expect(error).toBeNull();
    expect(data).toMatch(/^[0-9a-f-]{36}$/);

    const versao = (await versaoDoContrato(data as string))!;
    expect(versao).toMatchObject({
      status: "rascunho",
      number: 1,
      body: CORPO(),
      plan_response_id: lead.resposta,
    });
    expect(new Date(versao.person_updated_at).getTime()).toBe(new Date(lead.pessoaVersao).getTime());

    expect(await historico(lead.pessoa)).toContainEqual({
      type: "contrato",
      description: HISTORICO.gerado(1),
    });

    // Gerar de novo pela mesma função recusa (2).
    const outra = await gerar(parceiro, lead.negocio, CORPO(), lead.resposta, lead.pessoaVersao);
    expect(outra.error?.message).toBe(MSG.jaTemRascunho);
  });

  it("editar: com a versão lida grava e devolve a nova; com a antiga, recusa (3)", async () => {
    const { versao, lida } = await comContrato();

    const { data: nova, error } = await editar(parceiro, versao, lida, CORPO("Editado à mão"));
    expect(error).toBeNull();
    expect(typeof nova).toBe("string");
    expect(nova).not.toBe(lida);
    const gravada = (await versaoDoContrato(versao))!;
    expect(gravada.body).toEqual(CORPO("Editado à mão"));
    expect(new Date(gravada.updated_at).getTime()).toBe(new Date(nova as string).getTime());

    // Duas pessoas no mesmo rascunho: a segunda leu antes do Salvar da primeira.
    const segunda = await editar(parceiro, versao, lida, CORPO("Outra edição"));
    expect(segunda.error?.message).toBe(MSG.versao);
    expect((await versaoDoContrato(versao))!.body).toEqual(CORPO("Editado à mão"));

    // A devolvida serve para o próximo Salvar.
    expect((await editar(parceiro, versao, nova as string, CORPO("De novo"))).error).toBeNull();
  });

  it("contato editado: editar pede Gerar de novo; gerar de novo com o novo passa (4) e com o velho, não (5)", async () => {
    const { pessoa, versao, lida, resposta, pessoaVersao } = await comContrato();

    const mudou = await parceiro.from("people").update({ full_name: `Contrato ${s} mudou` }).eq("id", pessoa);
    expect(mudou.error).toBeNull();
    const { data: depois } = await parceiro.from("people").select("updated_at").eq("id", pessoa).single();
    expect(depois!.updated_at).not.toBe(pessoaVersao);

    expect((await editar(parceiro, versao, lida, CORPO("Editado"))).error?.message).toBe(MSG.mudouAoEditar);

    // (5) A pessoa velha: a tela não leu o que mudou.
    const velho = await regerar(parceiro, versao, lida, CORPO("Gerado de novo"), resposta, pessoaVersao);
    expect(velho.error?.message).toBe(MSG.mudouAoGerar);

    const { data: nova, error } = await regerar(
      parceiro,
      versao,
      lida,
      CORPO("Gerado de novo"),
      resposta,
      depois!.updated_at,
    );
    expect(error).toBeNull();
    expect(nova).not.toBe(lida);
    const gravada = (await versaoDoContrato(versao))!;
    expect(gravada).toMatchObject({ number: 1, status: "rascunho", body: CORPO("Gerado de novo") });
    expect(new Date(gravada.person_updated_at).getTime()).toBe(new Date(depois!.updated_at).getTime());
    expect(await historico(pessoa)).toContainEqual({
      type: "contrato",
      description: HISTORICO.geradoDeNovo(1),
    });

    // Depois de gerar de novo, editar volta a passar.
    expect((await editar(parceiro, versao, nova as string, CORPO("Editado"))).error).toBeNull();
  });

  it("forma voltada a rascunho (Refazer): gerar recusa, e editar pede Gerar de novo (6)", async () => {
    const lead = await leadPronto();
    const refazer = await parceiro.rpc("voltar_forma_para_rascunho", { p_negocio: lead.negocio, p_de: "confirmada" });
    expect(refazer.error).toBeNull();
    expect((await gerar(parceiro, lead.negocio, CORPO(), lead.resposta, lead.pessoaVersao)).error?.message).toBe(
      MSG.semForma,
    );

    const outro = await comContrato();
    expect(
      (await parceiro.rpc("voltar_forma_para_rascunho", { p_negocio: outro.negocio, p_de: "confirmada" })).error,
    ).toBeNull();
    expect((await editar(parceiro, outro.versao, outro.lida, CORPO("x"))).error?.message).toBe(MSG.mudouAoEditar);
  });

  it("sem ficha, e com ficha nova por conferir, gerar recusa (7)", async () => {
    const pessoa = await novaPessoa();
    const negocio = await novoNegocio(pessoa);
    await formaConfirmada(negocio);
    const semFicha = await lido(negocio, pessoa);
    expect((await gerar(parceiro, negocio, CORPO(), semFicha.resposta, semFicha.pessoaVersao)).error?.message).toBe(
      MSG.semFicha,
    );

    const lead = await leadPronto();
    await fichaEnviada(lead.pessoa);
    const novo = await lido(lead.negocio, lead.pessoa);
    expect((await gerar(parceiro, lead.negocio, CORPO(), novo.resposta, novo.pessoaVersao)).error?.message).toBe(
      MSG.porConferir,
    );
  });

  it("negócio encerrado: gerar recusa", async () => {
    const lead = await leadPronto();
    const perdido = await parceiro
      .from("opportunities")
      .update({ status: "lost", stage_id: perdaId, closed_at: new Date().toISOString() })
      .eq("id", lead.negocio);
    expect(perdido.error).toBeNull();
    expect((await gerar(parceiro, lead.negocio, CORPO(), lead.resposta, lead.pessoaVersao)).error?.message).toBe(
      MSG.encerrado,
    );
  });

  it("staff que não é dono do negócio não gera, não edita nem gera de novo (8)", async () => {
    const lead = await leadPronto();
    expect((await gerar(executora, lead.negocio, CORPO(), lead.resposta, lead.pessoaVersao)).error?.message).toBe(
      MSG.semPoder,
    );

    const { versao, lida, resposta, pessoaVersao } = await comContrato();
    expect((await editar(executora, versao, lida, CORPO("x"))).error?.message).toBe(MSG.semPoder);
    expect((await regerar(executora, versao, lida, CORPO("x"), resposta, pessoaVersao)).error?.message).toBe(
      MSG.semPoder,
    );
  });

  it("pela API, a versão não nasce, não muda e não se apaga (9)", async () => {
    const { negocio, versao, resposta, pessoaVersao } = await comContrato();

    const inserida = await parceiro.from("contract_versions").insert({
      organization_id: org,
      opportunity_id: negocio,
      number: 2,
      status: "rascunho",
      body: CORPO(),
      plan_response_id: resposta,
      person_updated_at: pessoaVersao,
    });
    expect(inserida.error?.message).toBe(MSG.pelaTela);

    const mudada = await parceiro.from("contract_versions").update({ status: "assinada" }).eq("id", versao);
    expect(mudada.error?.message).toBe(MSG.pelaTela);
    const corpo = await parceiro.from("contract_versions").update({ body: CORPO("forjado") }).eq("id", versao);
    expect(corpo.error?.message).toBe(MSG.pelaTela);

    const apagada = await parceiro.from("contract_versions").delete().eq("id", versao).select("id");
    expect(apagada.error).toBeNull();
    expect(apagada.data).toEqual([]);
    expect(await versaoDoContrato(versao)).toMatchObject({ status: "rascunho", body: CORPO() });
  });

  it("corpo que não é lista de nós, ou grande demais, recusa (10)", async () => {
    const lead = await leadPronto();
    for (const corpo of [{ a: 1 }, "texto", null]) {
      const { error } = await gerar(parceiro, lead.negocio, corpo, lead.resposta, lead.pessoaVersao);
      expect(error?.message).toBe(MSG.formato);
    }
    const grande = [{ type: "p", children: [{ text: "x".repeat(1024 * 1024 + 10) }] }];
    expect((await gerar(parceiro, lead.negocio, grande, lead.resposta, lead.pessoaVersao)).error?.message).toBe(
      MSG.tamanho,
    );

    const { versao, lida } = await comContrato();
    expect((await editar(parceiro, versao, lida, { a: 1 })).error?.message).toBe(MSG.formato);
  });

  it("negócio que não se enxerga: não encontrado; a versão não aparece para outra organização (11)", async () => {
    const { negocio, versao, lida, resposta, pessoaVersao } = await comContrato();

    expect(await versaoDoContrato(versao, duli)).toBeNull();
    expect((await gerar(duli, negocio, CORPO(), resposta, pessoaVersao)).error?.message).toBe(MSG.naoEncontrado);
    expect((await editar(duli, versao, lida, CORPO())).error?.message).toBe(MSG.naoEncontrado);
  });

  it("o modelo: membro lê, staff não grava, gestão grava (12)", async () => {
    const assinante = `Assinante ${s}`;
    const gravado = await parceiro
      .from("contract_templates")
      .upsert(
        { organization_id: org, body: CORPO("Modelo"), signer_name: assinante, method_phrases: { pix: "via PIX" } },
        { onConflict: "organization_id" },
      )
      .select("id, signer_name");
    expect(gravado.error).toBeNull();
    expect(gravado.data).toEqual([expect.objectContaining({ signer_name: assinante })]);

    const lido = await executora.from("contract_templates").select("signer_name").eq("organization_id", org);
    expect(lido.error).toBeNull();
    expect(lido.data).toEqual([{ signer_name: assinante }]);

    const mudado = await executora
      .from("contract_templates")
      .update({ signer_name: "Forjado" })
      .eq("organization_id", org)
      .select("id");
    // A policy de update esconde a linha (0 linhas); um 42501 também serve.
    if (mudado.error) expect(mudado.error.code).toBe("42501");
    else expect(mudado.data).toEqual([]);

    const inserido = await executora.from("contract_templates").insert({ organization_id: org });
    expect(inserido.error?.code).toBe("42501");

    const apagado = await parceiro.from("contract_templates").delete().eq("organization_id", org).select("id");
    expect(apagado.data ?? []).toEqual([]);

    const depois = await parceiro.from("contract_templates").select("signer_name").eq("organization_id", org);
    expect(depois.data).toEqual([{ signer_name: assinante }]);

    // Outra organização não lê o modelo desta.
    expect((await duli.from("contract_templates").select("id").eq("organization_id", org)).data).toEqual([]);
  });

  it("o texto do visto: lista de nós ou nulo", async () => {
    const naoLista = await parceiro.from("visa_types").update({ contract_text: { a: 1 } }).eq("id", vistoId);
    expect(naoLista.error?.code).toBe("23514");
  });

  it("ultimo_dia_para_assinar bate com o oráculo do prazo (13)", async () => {
    const antes = new Date();
    const { data, error } = await parceiro.rpc("ultimo_dia_para_assinar");
    const depois = new Date();
    expect(error).toBeNull();
    expect([ultimoDiaPeloOraculo(antes), ultimoDiaPeloOraculo(depois)]).toContain(data);
  });

  it("apagar o lead de teste leva a versão junto (14)", async () => {
    // O negócio com forma confirmada não se exclui direto (0058: a prova fica);
    // a cascata chega pela pessoa, que a gestão apaga na organização de teste.
    const { pessoa, versao } = await comContrato();
    const apagada = await parceiro.from("people").delete().eq("id", pessoa).select("id");
    expect(apagada.error).toBeNull();
    expect(apagada.data).toEqual([{ id: pessoa }]);
    expect(await versaoDoContrato(versao)).toBeNull();
  });
});
