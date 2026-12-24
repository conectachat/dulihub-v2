// @vitest-environment node

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { entrarComo, fixture, pessoaDescartavel, type Cliente } from "./clientes";

/**
 * Observações do processo: a página, os pedaços de edição, o canal em tempo
 * real e os arquivos colados nela.
 *
 * O texto das observações é o que há de mais sensível no app — estratégia do
 * caso, nomes de quem assina carta. O tempo real abre uma porta que as outras
 * tabelas não têm: um canal onde as mudanças passam **antes** de chegar ao
 * banco. Por isso o canal também é testado, e não só as tabelas.
 */

/** Pedaço de edição de mentira: o banco guarda bytes, não entende Yjs. */
const BYTES = "\\x0102030405";

type Mensagem = { event: string; payload: unknown };

/**
 * Assina um canal e espera o resultado da assinatura.
 * Resolve com o status final: `SUBSCRIBED`, `CHANNEL_ERROR` ou `TIMED_OUT`.
 */
function assinar(
  cliente: Cliente,
  topico: string,
  privado: boolean,
  recebidas: Mensagem[] = [],
) {
  const canal = cliente.channel(topico, {
    config: { private: privado, broadcast: { self: false } },
  });
  canal.on("broadcast", { event: "*" }, (m) =>
    recebidas.push({ event: m.event, payload: m.payload }),
  );
  const status = new Promise<string>((resolve) => {
    canal.subscribe((s) => {
      if (s !== "CLOSED") resolve(s);
    });
    setTimeout(() => resolve("TIMED_OUT"), 10_000);
  });
  return { canal, status };
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("observações do processo", () => {
  let parceiro: Cliente;
  let duli: Cliente;
  let orgParceiro: string;
  let processoId: string;
  let pessoaId: string;
  let paginaId: string;
  const arquivos: string[] = [];

  beforeAll(async () => {
    parceiro = await entrarComo("parceiro");
    duli = await entrarComo("colaborador");
    orgParceiro = (await fixture(parceiro)).organization_id;
    // Processo não se apaga (0051): pessoa descartável, apagada no fim.
    pessoaId = await pessoaDescartavel(parceiro, orgParceiro, "Observações da suíte");

    const { data: visto } = await parceiro
      .from("visa_types")
      .select("id")
      .eq("name", "Visto do Parceiro")
      .single();
    const { data, error } = await parceiro.rpc("criar_processo", {
      p_person: pessoaId,
      p_visa_type: visto!.id,
      p_title: "Processo das observações",
    });
    if (error) throw new Error(`criar_processo falhou: ${error.message}`);
    processoId = data;

    const pagina = await parceiro
      .from("project_pages")
      .insert({ organization_id: orgParceiro, project_id: processoId, kind: "notes" })
      .select("id")
      .single();
    if (pagina.error) throw new Error(`Página não criada: ${pagina.error.message}`);
    paginaId = pagina.data.id;
  }, 60_000);

  afterAll(async () => {
    if (arquivos.length) await parceiro.storage.from("observacoes").remove(arquivos);
    // A cascata da pessoa leva processo, página e pedaços junto.
    if (pessoaId) await parceiro.from("people").delete().eq("id", pessoaId);
    await parceiro.removeAllChannels();
    await duli.removeAllChannels();
  });

  it("uma página por processo e tipo", async () => {
    const { error } = await parceiro
      .from("project_pages")
      .insert({ organization_id: orgParceiro, project_id: processoId, kind: "notes" });
    expect(error?.code).toBe("23505");
  });

  it("a organização dona grava e lê os pedaços de edição", async () => {
    const gravou = await parceiro
      .from("project_page_updates")
      .insert({ organization_id: orgParceiro, page_id: paginaId, update: BYTES })
      .select("id");
    expect(gravou.error).toBeNull();

    const { data } = await parceiro
      .from("project_page_updates")
      .select("update")
      .eq("page_id", paginaId);
    expect(data).toEqual([{ update: BYTES }]);
  });

  it("pedaço gravado não se reescreve nem se apaga direto", async () => {
    // Só a compactação apaga, e em transação com o snapshot: apagar solto
    // perderia texto que ainda não está em snapshot nenhum.
    const alterou = await parceiro
      .from("project_page_updates")
      .update({ update: "\\x09" })
      .eq("page_id", paginaId)
      .select("id");
    expect(alterou.data ?? []).toEqual([]);

    const apagou = await parceiro
      .from("project_page_updates")
      .delete()
      .eq("page_id", paginaId)
      .select("id");
    expect(apagou.data ?? []).toEqual([]);
  });

  it("a Duli não lê a página nem os pedaços do parceiro", async () => {
    const pagina = await duli.from("project_pages").select("id").eq("id", paginaId);
    const pedacos = await duli
      .from("project_page_updates")
      .select("id")
      .eq("page_id", paginaId);
    expect(pagina.data).toEqual([]);
    expect(pedacos.data).toEqual([]);
  });

  it("a Duli não escreve na página do parceiro", async () => {
    const { error } = await duli
      .from("project_page_updates")
      .insert({ organization_id: orgParceiro, page_id: paginaId, update: BYTES });
    expect(error?.code).toBe("42501");
  });

  it("ninguém grava pedaço em nome de outra pessoa (B4)", async () => {
    const { data: outra } = await duli.auth.getUser();
    const { error } = await parceiro.from("project_page_updates").insert({
      organization_id: orgParceiro,
      page_id: paginaId,
      update: BYTES,
      created_by: outra.user!.id,
    });
    expect(error?.code).toBe("42501");
  });

  it("a página não se apaga pela API (B3)", async () => {
    const { data } = await parceiro.from("project_pages").delete().eq("id", paginaId).select("id");
    expect(data ?? []).toEqual([]);
    const ficou = await parceiro.from("project_pages").select("id").eq("id", paginaId);
    expect(ficou.data).toHaveLength(1);
    const pedacos = await parceiro.from("project_page_updates").select("id").eq("page_id", paginaId);
    expect(pedacos.data!.length).toBeGreaterThan(0);
  });

  describe("compactar (B1)", () => {
    const COLUNAS = "content, updated_at, updated_by, snapshot, snapshot_version";
    const pagina = async () =>
      (await parceiro.from("project_pages").select(COLUNAS).eq("id", paginaId).single()).data!;
    const pedacos = async () =>
      (
        await parceiro
          .from("project_page_updates")
          .select("id")
          .eq("page_id", paginaId)
          .order("id")
      ).data!.map((p) => p.id);
    const gravar = async () =>
      (
        await parceiro
          .from("project_page_updates")
          .insert({ organization_id: orgParceiro, page_id: paginaId, update: BYTES })
          .select("id")
          .single()
      ).data!.id;
    const compactar = (quem: Cliente, ids: number[], versao: number, snapshot = "\\x0f0f") =>
      quem.rpc("compactar_pagina", {
        p_page: paginaId,
        p_snapshot: snapshot,
        p_ids: ids,
        p_versao: versao,
      });

    it("grava o snapshot e apaga só os da lista, mesmo com id menor de fora", async () => {
      const naoLido = await gravar();
      const lido = await gravar();
      const antes = await pagina();

      const { data, error } = await compactar(parceiro, [lido], antes.snapshot_version);
      expect(error).toBeNull();
      expect(data).toBe(antes.snapshot_version + 1);

      const restam = await pedacos();
      expect(restam).toContain(naoLido);
      expect(restam).not.toContain(lido);

      // Compactar acontece ao abrir, e abrir não é editar.
      const depois = await pagina();
      expect(depois.snapshot).toBe("\\x0f0f");
      expect(depois.updated_at).toBe(antes.updated_at);
      expect(depois.updated_by).toBe(antes.updated_by);
      expect(depois.content).toEqual(antes.content);
    });

    it("duas com a mesma versão: a segunda não grava nem apaga", async () => {
      const id = await gravar();
      const { snapshot_version: versao } = await pagina();
      expect((await compactar(parceiro, [], versao)).data).toBe(versao + 1);

      const segunda = await compactar(parceiro, [id], versao, "\\x00");
      expect(segunda.error).toBeNull();
      expect(segunda.data).toBeNull();
      expect((await pagina()).snapshot).toBe("\\x0f0f");
      expect(await pedacos()).toContain(id);
    });

    it("a Duli não compacta a página do parceiro", async () => {
      const ids = await pedacos();
      const antes = await pagina();
      const { data } = await compactar(duli, ids, antes.snapshot_version, "\\x00");
      expect(data).toBeNull();
      expect(await pagina()).toEqual(antes);
      expect(await pedacos()).toEqual(ids);
    });

    it("editar continua carimbando a data", async () => {
      const antes = await pagina();
      await parceiro.from("project_pages").update({ content: [] }).eq("id", paginaId);
      expect((await pagina()).updated_at).not.toBe(antes.updated_at);
    });
  });

  describe("arquivos colados na página", () => {
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });

    it("o parceiro sobe, a Duli não baixa", async () => {
      const caminho = `${orgParceiro}/${processoId}/${crypto.randomUUID()}-foto.png`;
      const subiu = await parceiro.storage.from("observacoes").upload(caminho, png);
      expect(subiu.error).toBeNull();
      arquivos.push(caminho);

      const { data } = await duli.storage.from("observacoes").download(caminho);
      expect(data).toBeNull();
    });

    it("ninguém sobe no espaço de outra organização", async () => {
      const { data: org } = await duli
        // Pelo slug: quem é da raiz enxerga as associações de todo mundo, e
        // "a primeira" podia ser a de um parceiro.
        .from("organizations")
        .select("organization_id:id")
        .eq("slug", "duli")
        .single();
      const { error } = await parceiro.storage
        .from("observacoes")
        .upload(`${org!.organization_id}/x/${crypto.randomUUID()}-a.png`, png);
      expect(error).not.toBeNull();
    });
  });

  describe("canal em tempo real", () => {
    it("quem é da organização entra no canal privado da página", async () => {
      const { status } = assinar(parceiro, `pagina:${paginaId}`, true);
      expect(await status).toBe("SUBSCRIBED");
    }, 20_000);

    it("a Duli não entra no canal privado do parceiro", async () => {
      const { status } = assinar(duli, `pagina:${paginaId}`, true);
      expect(await status).toBe("CHANNEL_ERROR");
    }, 20_000);

    it("canal público de mesmo nome não escuta o privado", async () => {
      // A dúvida que a documentação não responde: um canal público com o
      // mesmo tópico recebe o que passa no privado? Se receber, a separação
      // depende de desligar "Allow public access" no painel do Supabase.
      //
      // Sessões novas: `channel()` devolve o canal já aberto com o mesmo
      // tópico, e o das provas anteriores está recusado ou assinado.
      const [outraDuli, outroParceiro] = await Promise.all([
        entrarComo("colaborador"),
        entrarComo("parceiro"),
      ]);
      const escutadas: Mensagem[] = [];
      const intruso = assinar(outraDuli, `pagina:${paginaId}`, false, escutadas);
      expect(await intruso.status).toBe("SUBSCRIBED");

      const dono = assinar(outroParceiro, `pagina:${paginaId}`, true);
      expect(await dono.status).toBe("SUBSCRIBED");
      await dono.canal.send({
        type: "broadcast",
        event: "update",
        payload: { segredo: "estratégia do caso" },
      });
      await esperar(2_000);

      expect(escutadas).toEqual([]);
      await outraDuli.removeAllChannels();
      await outroParceiro.removeAllChannels();
    }, 40_000);
  });
});
