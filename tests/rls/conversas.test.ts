// @vitest-environment node

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { entrarComo, fixture, pessoaDescartavel, type Cliente } from "./clientes";

/**
 * Conversas com o Claude (0079, 0080): só o dono e o robô dele enxergam.
 *
 * A `teste-parceiro` é o dono; a `teste-robo` é o robô dela (grant da 0080) e
 * não tem organização nenhuma — enxerga a conversa pelo grant, e nada mais.
 * Quem prova "outra pessoa da gestão não vê" é a `teste-executora`, `admin`
 * de outra organização e `staff` da do parceiro (D3): a policy de leitura não
 * consulta papel, só `user_id = auth.uid()` ou o robô.
 *
 * Sem policy, `update` e `delete` não dão erro: afetam 0 linhas. Por isso
 * cada recusa relê a linha e confere que ela ficou igual.
 *
 * Tudo nasce num processo de uma pessoa descartável; apagar a pessoa leva o
 * processo, e a cascata leva as conversas e as mensagens.
 */

describe("conversas com o Claude", () => {
  let parceiro: Cliente;
  let robo: Cliente;
  let executora: Cliente;
  let staff: Cliente;
  let colaborador: Cliente;
  let orgParceiro: string;
  let orgExecutora: string;
  let roboId: string;
  let pessoaId: string;
  let pessoaExecutoraId: string | null = null;
  let processoId: string;
  let processoExecutoraId: string;
  let conversaId: string;
  let mensagemId: string;

  beforeAll(async () => {
    parceiro = await entrarComo("parceiro");
    robo = await entrarComo("robo");
    executora = await entrarComo("executora");
    staff = await entrarComo("staff");
    colaborador = await entrarComo("colaborador");
    roboId = (await robo.auth.getUser()).data.user!.id;

    orgParceiro = (await fixture(parceiro)).organization_id;
    pessoaId = await pessoaDescartavel(parceiro, orgParceiro, "Conversas da suíte");

    const { data: processo, error } = await parceiro.rpc("criar_processo", {
      p_person: pessoaId,
      p_visa_type: (
        await parceiro.from("visa_types").select("id").eq("name", "Visto do Parceiro").single()
      ).data!.id,
      p_title: "Processo das conversas",
    });
    if (error) throw new Error(`criar_processo falhou: ${error.message}`);
    processoId = processo as string;

    const { data: org } = await executora
      .from("organizations")
      .select("id")
      .eq("slug", "executora-teste")
      .single();
    orgExecutora = org!.id;
    pessoaExecutoraId = await pessoaDescartavel(executora, orgExecutora, "Conversas da executora");
    const { data: procExec, error: erroExec } = await executora
      .from("projects")
      .insert({
        organization_id: orgExecutora,
        person_id: pessoaExecutoraId,
        title: "Processo da executora",
      })
      .select("id")
      .single();
    if (erroExec) throw new Error(`Processo da executora não criado: ${erroExec.message}`);
    processoExecutoraId = procExec.id;

    const { data: conversa, error: erroConversa } = await parceiro.rpc("criar_conversa", {
      p_project_id: processoId,
      p_client_folder: "Fulano de Tal",
      p_title: "Montar o caso",
      p_text: "Leia a pasta e resuma.",
    });
    if (erroConversa) throw new Error(`criar_conversa falhou: ${erroConversa.message}`);
    conversaId = conversa as string;

    const { data: mensagem } = await parceiro
      .from("conversation_messages")
      .select("id")
      .eq("conversation_id", conversaId)
      .single();
    mensagemId = mensagem!.id;
  }, 60_000);

  afterAll(async () => {
    // A cascata leva processo, conversas e mensagens.
    if (pessoaId) await parceiro.from("people").delete().eq("id", pessoaId);
    if (pessoaExecutoraId) {
      await executora.from("people").delete().eq("id", pessoaExecutoraId);
    }
  });

  async function conversa(quem: Cliente = parceiro) {
    const { data, error } = await quem
      .from("conversations")
      .select("*")
      .eq("id", conversaId)
      .maybeSingle();
    expect(error).toBeNull();
    return data;
  }

  async function mensagem(id: string, quem: Cliente = parceiro) {
    const { data, error } = await quem
      .from("conversation_messages")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    expect(error).toBeNull();
    return data;
  }

  describe("o dono", () => {
    it("cria a conversa e a primeira mensagem, e lê as duas", async () => {
      const c = await conversa();
      expect(c).toMatchObject({
        project_id: processoId,
        organization_id: orgParceiro,
        client_folder: "Fulano de Tal",
        title: "Montar o caso",
        claude_session_id: null,
      });
      const m = await mensagem(mensagemId);
      expect(m).toMatchObject({
        role: "user",
        status: "pending",
        text: "Leia a pasta e resuma.",
        organization_id: orgParceiro,
      });
    });

    it("cria mensagem user/pending na própria conversa", async () => {
      const { error } = await parceiro.from("conversation_messages").insert({
        conversation_id: conversaId,
        organization_id: orgParceiro,
        role: "user",
        status: "pending",
        text: "E agora?",
      });
      expect(error).toBeNull();
    });

    it("não cria mensagem assistant", async () => {
      const { error } = await parceiro.from("conversation_messages").insert({
        conversation_id: conversaId,
        organization_id: orgParceiro,
        role: "assistant",
        status: "done",
        text: "Resposta forjada",
      });
      expect(error).not.toBeNull();
    });

    it("não muda o text da própria mensagem", async () => {
      await parceiro
        .from("conversation_messages")
        .update({ text: "Reescrita" })
        .eq("id", mensagemId);
      expect((await mensagem(mensagemId))!.text).toBe("Leia a pasta e resuma.");
    });

    it("não apaga a conversa", async () => {
      await parceiro.from("conversations").delete().eq("id", conversaId);
      expect(await conversa()).not.toBeNull();
    });

    it("corrige o client_folder da própria conversa", async () => {
      const { error } = await parceiro
        .from("conversations")
        .update({ client_folder: "Fulano de Tal Silva" })
        .eq("id", conversaId);
      expect(error).toBeNull();
      expect((await conversa())!.client_folder).toBe("Fulano de Tal Silva");
      await parceiro
        .from("conversations")
        .update({ client_folder: "Fulano de Tal" })
        .eq("id", conversaId);
    });

    it("não muda o claude_session_id nem o title", async () => {
      const sessao = await parceiro
        .from("conversations")
        .update({ claude_session_id: "sessao-forjada" })
        .eq("id", conversaId);
      expect(sessao.error).not.toBeNull();
      const titulo = await parceiro
        .from("conversations")
        .update({ title: "Outro título" })
        .eq("id", conversaId);
      expect(titulo.error).not.toBeNull();

      const c = await conversa();
      expect(c!.claude_session_id).toBeNull();
      expect(c!.title).toBe("Montar o caso");
    });
  });

  describe("nome de pasta perigoso", () => {
    for (const nome of ["..", ".", "a/b", "a\\b", "   ", " Fulano", "Fulano ", "Ful\nano", ""]) {
      it(`recusa ${JSON.stringify(nome)}`, async () => {
        const { data, error } = await parceiro.rpc("criar_conversa", {
          p_project_id: processoId,
          p_client_folder: nome,
          p_title: "Pasta ruim",
          p_text: "Oi",
        });
        expect(error).not.toBeNull();
        expect(data).toBeNull();
      });
    }

    it("recusa mais de 200 caracteres", async () => {
      const { error } = await parceiro.rpc("criar_conversa", {
        p_project_id: processoId,
        p_client_folder: "a".repeat(201),
        p_title: "Pasta longa",
        p_text: "Oi",
      });
      expect(error).not.toBeNull();
    });

    it("recusa também na correção pelo dono", async () => {
      const { error } = await parceiro
        .from("conversations")
        .update({ client_folder: "../outro" })
        .eq("id", conversaId);
      expect(error).not.toBeNull();
      expect((await conversa())!.client_folder).toBe("Fulano de Tal");
    });
  });

  describe("criar_conversa", () => {
    it("com a mensagem recusada (texto vazio), não sobra conversa", async () => {
      const { error } = await parceiro.rpc("criar_conversa", {
        p_project_id: processoId,
        p_client_folder: "Fulano de Tal",
        p_title: "Sem texto",
        p_text: "   ",
      });
      expect(error).not.toBeNull();
      const { data } = await parceiro
        .from("conversations")
        .select("id")
        .eq("project_id", processoId)
        .eq("title", "Sem texto");
      expect(data).toEqual([]);
    });
  });

  describe("quem não é o dono nem o robô", () => {
    it("a executora não vê a conversa nem as mensagens", async () => {
      expect(await conversa(executora)).toBeNull();
      expect(await mensagem(mensagemId, executora)).toBeNull();
    });

    it("a executora não cria conversa num processo da Executora de Teste", async () => {
      const { error } = await executora.rpc("criar_conversa", {
        p_project_id: processoExecutoraId,
        p_client_folder: "Fulano de Tal",
        p_title: "Sem robô",
        p_text: "Oi",
      });
      expect(error).not.toBeNull();
    });

    // Quem tem robô, mas não é da gestão da organização do processo: só a
    // `current_user_manages` da policy segura. A chave estrangeira não olha a
    // RLS, então o processo da outra organização seria aceito sem ela.
    it("o dono, com robô, não cria conversa direto num processo de outra organização", async () => {
      const { data, error } = await parceiro
        .from("conversations")
        .insert({
          organization_id: orgExecutora,
          project_id: processoExecutoraId,
          title: "Fora da gestão",
          client_folder: "Fulano de Tal",
        })
        .select("id");
      expect(error).not.toBeNull();
      expect(data).toBeNull();
    });

    it("staff e colaborador não veem", async () => {
      for (const quem of [staff, colaborador]) {
        expect(await conversa(quem)).toBeNull();
        expect(await mensagem(mensagemId, quem)).toBeNull();
      }
    });
  });

  describe("o robô", () => {
    let respostaId: string;

    it("vê a conversa e a mensagem", async () => {
      expect((await conversa(robo))!.id).toBe(conversaId);
      expect((await mensagem(mensagemId, robo))!.id).toBe(mensagemId);
    });

    it("cria a resposta e atualiza text e status", async () => {
      const { data, error } = await robo
        .from("conversation_messages")
        .insert({
          conversation_id: conversaId,
          organization_id: orgParceiro,
          role: "assistant",
          status: "running",
        })
        .select("id")
        .single();
      expect(error).toBeNull();
      respostaId = data!.id;

      const { error: erroTexto } = await robo
        .from("conversation_messages")
        .update({ text: "Resumo pronto.", status: "done" })
        .eq("id", respostaId);
      expect(erroTexto).toBeNull();
      expect(await mensagem(respostaId)).toMatchObject({
        text: "Resumo pronto.",
        status: "done",
        role: "assistant",
      });
    });

    it("atualiza o status da mensagem user, mas não o text", async () => {
      const { error } = await robo
        .from("conversation_messages")
        .update({ status: "done" })
        .eq("id", mensagemId);
      expect(error).toBeNull();
      expect((await mensagem(mensagemId))!.status).toBe("done");

      const texto = await robo
        .from("conversation_messages")
        .update({ text: "Reescrita pelo robô" })
        .eq("id", mensagemId);
      expect(texto.error).not.toBeNull();
      expect((await mensagem(mensagemId))!.text).toBe("Leia a pasta e resuma.");
    });

    it("não muda o role da resposta", async () => {
      const { error } = await robo
        .from("conversation_messages")
        .update({ role: "user" })
        .eq("id", respostaId);
      expect(error).not.toBeNull();
      expect((await mensagem(respostaId))!.role).toBe("assistant");
    });

    it("não cria mensagem user", async () => {
      const { error } = await robo.from("conversation_messages").insert({
        conversation_id: conversaId,
        organization_id: orgParceiro,
        role: "user",
        status: "pending",
        text: "Pergunta forjada",
      });
      expect(error).not.toBeNull();
    });

    it("atualiza o claude_session_id", async () => {
      const { error } = await robo
        .from("conversations")
        .update({ claude_session_id: "sessao-1" })
        .eq("id", conversaId);
      expect(error).toBeNull();
      expect((await conversa())!.claude_session_id).toBe("sessao-1");
    });

    it("não muda client_folder, user_id nem organization_id", async () => {
      const antes = await conversa();
      for (const mudanca of [
        { client_folder: "Outro Cliente" },
        { user_id: roboId },
        { organization_id: orgExecutora },
      ]) {
        const { error } = await robo.from("conversations").update(mudanca).eq("id", conversaId);
        expect(error).not.toBeNull();
      }
      const depois = await conversa();
      expect(depois!.client_folder).toBe(antes!.client_folder);
      expect(depois!.user_id).toBe(antes!.user_id);
      expect(depois!.organization_id).toBe(antes!.organization_id);
    });

    it("não apaga mensagem", async () => {
      await robo.from("conversation_messages").delete().eq("id", mensagemId);
      expect(await mensagem(mensagemId)).not.toBeNull();
    });

    it("grava e relê o próprio claude_runner_status", async () => {
      const agora = new Date().toISOString();
      const { error } = await robo
        .from("claude_runner_status")
        .upsert({ runner_user_id: roboId, last_seen_at: agora, version: "suite" });
      expect(error).toBeNull();
      const { data } = await robo
        .from("claude_runner_status")
        .select("last_seen_at, version")
        .eq("runner_user_id", roboId)
        .single();
      expect(data!.version).toBe("suite");
      expect(new Date(data!.last_seen_at).getTime()).toBe(new Date(agora).getTime());
    });

    it("lê lista vazia em people, projects, installments e organization_members", async () => {
      for (const tabela of [
        "people",
        "projects",
        "installments",
        "organization_members",
      ] as const) {
        const { data, error } = await robo.from(tabela).select("*").limit(1);
        expect(error).toBeNull();
        expect(data).toEqual([]);
      }
    });
  });

  describe("sinal de vida", () => {
    it("o parceiro lê o claude_runner_status do robô dele; o colaborador não", async () => {
      await robo
        .from("claude_runner_status")
        .upsert({ runner_user_id: roboId, last_seen_at: new Date().toISOString() });

      const dono = await parceiro
        .from("claude_runner_status")
        .select("runner_user_id")
        .eq("runner_user_id", roboId);
      expect(dono.data).toEqual([{ runner_user_id: roboId }]);

      const outro = await colaborador
        .from("claude_runner_status")
        .select("runner_user_id")
        .eq("runner_user_id", roboId);
      expect(outro.data).toEqual([]);
    });

    it("ninguém além do robô grava o sinal dele", async () => {
      const { error } = await parceiro
        .from("claude_runner_status")
        .upsert({ runner_user_id: roboId, last_seen_at: new Date().toISOString() });
      expect(error).not.toBeNull();
    });
  });

  it("mensagem nova muda o updated_at da conversa", async () => {
    const antes = (await conversa())!.updated_at;
    await new Promise((r) => setTimeout(r, 20));
    const { error } = await parceiro.from("conversation_messages").insert({
      conversation_id: conversaId,
      organization_id: orgParceiro,
      role: "user",
      status: "pending",
      text: "Mais uma",
    });
    expect(error).toBeNull();
    const depois = (await conversa())!.updated_at;
    expect(new Date(depois).getTime()).toBeGreaterThan(new Date(antes).getTime());
  });
});
