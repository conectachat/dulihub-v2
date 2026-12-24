import { cleanup, render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { paraBytea } from "@/lib/bytes";

import { clienteFalso, entregar, novoMundo, type Mundo } from "./supabase-falso";

/**
 * O provedor e o editor de verdade, sobre um Supabase de mentira.
 *
 * `sincronia.test.ts` prova a lógica; este prova a tradução para as tabelas e
 * o canal, e que o Plate monta com o nosso provedor — o que nenhum teste de
 * banco nem a fumaça (o editor não vem no HTML) conseguem ver.
 */

// O jsdom não tem o que o navegador tem e o Plate usa para medir a tela.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

let mundoAtual: Mundo;
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => clienteFalso(mundoAtual),
}));

const { ProvedorSupabase } = await import("./provedor-supabase");

const PAGINA = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";

function abrir(conteudo?: () => unknown) {
  const doc = new Y.Doc();
  const provedor = new ProvedorSupabase({
    doc,
    paginaId: PAGINA,
    organizationId: ORG,
    conteudo,
  });
  abertos.push(provedor);
  return { doc, provedor, sincronizou: provedor.abrir() };
}

const abertos: InstanceType<typeof ProvedorSupabase>[] = [];
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  for (const p of abertos.splice(0)) p.destroy();
});

describe("ProvedorSupabase", () => {
  it("grava a edição como pedaço da página e entrega ao outro pelo canal", async () => {
    mundoAtual = novoMundo(PAGINA);
    const ana = abrir();
    const bia = abrir();
    await Promise.all([ana.sincronizou, bia.sincronizou]);
    await esperar(10);

    ana.doc.getText("t").insert(0, "Carta do Ridauto");
    await esperar(20);
    entregar(mundoAtual);

    expect(bia.doc.getText("t").toString()).toBe("Carta do Ridauto");
    expect(mundoAtual.updates).toHaveLength(1);
    expect(mundoAtual.updates[0]).toMatchObject({
      page_id: PAGINA,
      organization_id: ORG,
    });
    // Formato que o PostgREST aceita para bytea.
    expect(String(mundoAtual.updates[0].update)).toMatch(/^\\x[0-9a-f]+$/);
  });

  it("quem abre depois lê do banco o que já foi escrito", async () => {
    mundoAtual = novoMundo(PAGINA);
    const ana = abrir();
    await ana.sincronizou;
    ana.doc.getText("t").insert(0, "Estratégia do caso");
    await esperar(20);

    const caio = abrir();
    await caio.sincronizou;
    expect(caio.doc.getText("t").toString()).toBe("Estratégia do caso");
  });

  it("numa pausa, grava o conteúdo legível da página", async () => {
    mundoAtual = novoMundo(PAGINA);
    const ana = abrir(() => [{ type: "p", children: [{ text: "oi" }] }]);
    await ana.sincronizou;

    ana.doc.getText("t").insert(0, "oi");
    await esperar(2_300);

    expect(mundoAtual.pages[0].content).toEqual([{ type: "p", children: [{ text: "oi" }] }]);
    expect(mundoAtual.pages[0].updated_by).toBe("u1");
  }, 10_000);

  it("abre inteira com mais pedaços do que o servidor devolve por vez (S3)", async () => {
    mundoAtual = novoMundo(PAGINA);
    const autor = new Y.Doc();
    autor.on("update", (u: Uint8Array) =>
      mundoAtual.updates.push({ id: mundoAtual.proximoId++, page_id: PAGINA, update: paraBytea(u) }),
    );
    for (let i = 0; i < 2_500; i++) autor.getText("t").insert(i, String(i % 10));

    const ana = abrir();
    await ana.sincronizou;
    expect(ana.doc.getText("t").toString()).toBe(autor.getText("t").toString());
  });

  it("com mais de 50 pedaços, compacta ao abrir sem mudar o texto nem o autor", async () => {
    mundoAtual = novoMundo(PAGINA);
    mundoAtual.pages[0].updated_by = "outra";
    const autor = new Y.Doc();
    autor.on("update", (u: Uint8Array) =>
      mundoAtual.updates.push({ id: mundoAtual.proximoId++, page_id: PAGINA, update: paraBytea(u) }),
    );
    for (let i = 0; i < 60; i++) autor.getText("t").insert(i, String(i % 10));

    await abrir().sincronizou;
    await esperar(20);
    expect(mundoAtual.updates).toHaveLength(0);
    expect(mundoAtual.pages[0]).toMatchObject({ snapshot_version: 1, updated_by: "outra" });

    const depois = abrir();
    await depois.sincronizou;
    expect(depois.doc.getText("t").toString()).toBe(autor.getText("t").toString());
  });

  it("trocada a sessão, nada sobe em nome de outra pessoa (S4)", async () => {
    mundoAtual = novoMundo(PAGINA);
    const ana = abrir();
    await ana.sincronizou;
    mundoAtual.usuario = "outra";
    ana.doc.getText("t").insert(0, "da Ana");
    ana.provedor.destroy();
    await esperar(50);
    expect(mundoAtual.updates).toHaveLength(0);
  });

  it("sair avisa os outros, e sair duas vezes não estraga (S5)", async () => {
    mundoAtual = novoMundo(PAGINA);
    const ana = abrir();
    const bia = abrir();
    await Promise.all([ana.sincronizou, bia.sincronizou]);
    await esperar(10);
    ana.provedor.awareness.setLocalStateField("data", { name: "Ana" });
    entregar(mundoAtual);
    expect(bia.provedor.awareness.getStates().has(ana.doc.clientID)).toBe(true);

    ana.provedor.destroy();
    ana.provedor.destroy();
    entregar(mundoAtual);
    expect(bia.provedor.awareness.getStates().has(ana.doc.clientID)).toBe(false);
    expect(mundoAtual.canais.get(`pagina:${PAGINA}`)?.size).toBe(1);
  });
});

describe("editor das Observações", () => {
  const PRAZO = { timeout: 15_000 };
  let ObservacoesEditor: (typeof import("@/components/editor/observacoes-editor"))["default"];

  // Carregar o Plate inteiro no jsdom leva dezenas de segundos sozinho, e
  // mais quando a suíte roda vários arquivos em paralelo — daí a folga.
  beforeEach(async () => {
    mundoAtual = novoMundo(PAGINA);
    ({ default: ObservacoesEditor } = await import("@/components/editor/observacoes-editor"));
  }, 240_000);
  afterEach(cleanup);

  function montar(estados: string[] = []) {
    return render(
      <ObservacoesEditor
        paginaId={PAGINA}
        organizationId={ORG}
        projectId="p"
        usuario={{ id: "u1", nome: "Renato" }}
        equipe={[{ id: "u1", nome: "Renato" }]}
        aoMudarEstado={(e) => estados.push(e)}
      />,
    );
  }
  const area = () => document.querySelector("[data-slate-editor]");
  const apareceu = () => waitFor(() => expect(area()).not.toBeNull(), PRAZO);

  /** Os blocos que quem abrir depois vai ler, direto do banco. */
  async function blocosNoBanco() {
    const leitor = abrir();
    await leitor.sincronizou;
    const raiz = leitor.doc.get("content", Y.XmlText);
    return (raiz.toDelta() as { insert: Y.XmlText }[]).map((d) =>
      (d.insert.toDelta() as { insert: unknown }[]).map((t) => t.insert).join(""),
    );
  }

  async function escreverNoBanco(...textos: string[]) {
    const autor = abrir();
    await autor.sincronizou;
    const raiz = autor.doc.get("content", Y.XmlText);
    autor.doc.transact(() => {
      for (const texto of textos) {
        const bloco = new Y.XmlText();
        bloco.setAttribute("type", "p");
        raiz.insertEmbed(raiz.length, bloco);
        bloco.insert(0, texto);
      }
    });
    await waitFor(() => expect(mundoAtual.updates).toHaveLength(1));
    autor.provedor.destroy();
  }

  it("página vazia abre com um parágrafo só, salvo no banco", async () => {
    const estados: string[] = [];
    montar(estados);
    await apareceu();
    await waitFor(() => expect(mundoAtual.updates.length).toBeGreaterThan(0), PRAZO);
    await waitFor(() => expect(estados.at(-1)).toBe("salvo"), PRAZO);
    expect(await blocosNoBanco()).toEqual([""]);
  }, 60_000);

  it("abrir a página vazia não é editar: não muda autor nem data", async () => {
    mundoAtual.pages[0].updated_by = null;
    montar();
    await apareceu();
    await waitFor(() => expect(mundoAtual.updates.length).toBeGreaterThan(0), PRAZO);
    await esperar(2_500);
    cleanup();
    await esperar(50);
    expect(mundoAtual.pages[0]).toMatchObject({ updated_by: null, content: null });
  }, 60_000);

  it("duas pessoas abrindo a página vazia juntas criam um parágrafo só", async () => {
    montar();
    montar();
    await waitFor(
      () => expect(document.querySelectorAll("[data-slate-editor]")).toHaveLength(2),
      PRAZO,
    );
    await waitFor(() => expect(mundoAtual.updates.length).toBeGreaterThan(1), PRAZO);
    expect(await blocosNoBanco()).toEqual([""]);
  }, 60_000);

  it("página de que apagaram tudo volta a ter onde escrever", async () => {
    montar();
    await apareceu();
    await waitFor(() => expect(mundoAtual.updates.length).toBeGreaterThan(0), PRAZO);
    cleanup();
    const alguem = abrir();
    await alguem.sincronizou;
    alguem.doc.get("content", Y.XmlText).delete(0, 1);
    await esperar(50);
    expect(await blocosNoBanco()).toEqual([]);

    montar();
    await apareceu();
    await waitFor(async () => expect(await blocosNoBanco()).toEqual([""]), PRAZO);
  }, 60_000);

  it("no modo estrito, montar duas vezes abre uma vez, e o tempo real funciona (S5)", async () => {
    await escreverNoBanco("Estratégia");
    render(
      <StrictMode>
        <ObservacoesEditor
          paginaId={PAGINA}
          organizationId={ORG}
          projectId="p"
          usuario={{ id: "u1", nome: "Renato" }}
          equipe={[]}
        />
      </StrictMode>,
    );
    await apareceu();
    expect(mundoAtual.canais.get(`pagina:${PAGINA}`)?.size).toBe(1);

    const bia = abrir();
    await bia.sincronizou;
    await esperar(20);
    entregar(mundoAtual);
    const nomes = [...bia.provedor.awareness.getStates().values()].map(
      (e) => (e as { data?: { name?: string } }).data?.name,
    );
    expect(nomes).toContain("Renato");

    const raiz = bia.doc.get("content", Y.XmlText);
    (raiz.toDelta() as { insert: Y.XmlText }[])[0].insert.insert(0, "Nova ");
    await esperar(20);
    entregar(mundoAtual);
    await waitFor(() => expect(area()!.textContent).toContain("Nova Estratégia"));
  }, 60_000);

  it("abrir página com texto não grava nada", async () => {
    await escreverNoBanco("Estratégia", "Prazos");
    montar();
    await apareceu();
    await esperar(300);
    expect(area()!.textContent).toContain("Estratégia");
    expect(mundoAtual.updates).toHaveLength(1);
  }, 60_000);

  it("leitura de 6 s: não há onde digitar antes, e nada a mais depois (S2)", async () => {
    await escreverNoBanco("Estratégia");
    // Duas leituras, a segunda vazia.
    mundoAtual.atraso = 3_000;
    montar();
    await esperar(5_500);
    expect(area()).toBeNull();
    await apareceu();
    mundoAtual.atraso = 0;
    expect(area()!.querySelectorAll('[data-slate-node="element"]')).toHaveLength(1);
    expect(mundoAtual.updates).toHaveLength(1);
  }, 60_000);

  it("leitura que falha não vira página em branco: avisa, e abre depois (S1)", async () => {
    await escreverNoBanco("Estratégia");
    mundoAtual.falhasDeLeitura = 1;
    const estados: string[] = [];
    montar(estados);
    await waitFor(() => expect(estados).toContain("falhou-ao-abrir"), PRAZO);
    expect(area()).toBeNull();
    expect(document.body.textContent).toContain("Não foi possível abrir");

    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(area()?.textContent).toContain("Estratégia"), { timeout: 2_000 });
  }, 60_000);
});
