// @vitest-environment node
import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BancoDaFila } from "./banco-da-fila";
import { abrirPagina, recusaDefinitiva, subirObservacoes } from "./observacoes";

/**
 * O texto das Observações que ficou no aparelho sobe sem ninguém reabrir a
 * página (S4 da correção geral de dezembro). Antes, digitar offline e sair
 * deixava o texto parado ali até alguém voltar àquele processo.
 */

type Erro = { code?: string; message: string };

let banco: BancoDaFila;
let paginas: { id: string; organization_id: string }[];
let gravadas: Record<string, unknown>[];
let erroPorPagina: Record<string, Erro>;

let sessao: string | null;

const supabase = {
  auth: {
    getSession: async () => ({ data: { session: sessao ? { user: { id: sessao } } : null } }),
  },
  from: (tabela: string) =>
    tabela === "project_pages"
      ? {
          select: () => ({
            eq: (_c: string, id: string) => ({
              maybeSingle: async () => ({
                data: paginas.find((p) => p.id === id) ?? null,
                error: null,
              }),
            }),
          }),
        }
      : {
          insert: async (linhas: Record<string, unknown>[]) => {
            const erro = erroPorPagina[linhas[0].page_id as string];
            if (erro) return { error: erro };
            gravadas.push(...linhas);
            return { error: null };
          },
        },
};
const subir = () => subirObservacoes(banco, "ana", supabase as never);
const pedaco = (page_id: string, organization_id?: string) => ({
  page_id,
  organization_id,
  update: new Uint8Array([1, 2]),
  criada_em: "2026-12-24T10:00:00Z",
});

beforeEach(() => {
  banco = new BancoDaFila(`u${Math.random()}`);
  paginas = [{ id: "a", organization_id: "org-a" }];
  gravadas = [];
  sessao = "ana";
  erroPorPagina = {};
});
afterEach(() => banco.close());

describe("subirObservacoes", () => {
  it("sobe os pedaços na ordem e só então os apaga do aparelho", async () => {
    await banco.observacoes.bulkAdd([pedaco("a", "org-a"), pedaco("a", "org-a")]);
    await subir();
    expect(gravadas).toEqual([
      { page_id: "a", organization_id: "org-a", update: "\\x0102", created_by: "ana" },
      { page_id: "a", organization_id: "org-a", update: "\\x0102", created_by: "ana" },
    ]);
    expect(await banco.observacoes.count()).toBe(0);
  });

  it("pedaço antigo, sem organização, usa a da página", async () => {
    await banco.observacoes.add(pedaco("a"));
    await subir();
    expect(gravadas[0].organization_id).toBe("org-a");
  });

  it("sem rede, nada sai do aparelho e nada vira recusa", async () => {
    erroPorPagina.a = { code: "", message: "TypeError: Failed to fetch" };
    await banco.observacoes.add(pedaco("a", "org-a"));
    await subir();
    const [linha] = await banco.observacoes.toArray();
    expect(linha.recusada).toBeUndefined();
  });

  it("página inexistente não segura as outras, e não é tentada de novo", async () => {
    erroPorPagina.morta = { code: "23503", message: "fk" };
    await banco.observacoes.bulkAdd([
      pedaco("morta", "org-a"),
      pedaco("sumida"),
      pedaco("a", "org-a"),
    ]);
    await subir();
    expect(gravadas.map((g) => g.page_id)).toEqual(["a"]);

    const restam = await banco.observacoes.toArray();
    expect(restam.map((r) => r.page_id)).toEqual(["morta", "sumida"]);
    expect(restam.every((r) => r.recusada)).toBe(true);

    erroPorPagina = {};
    await subir();
    expect(gravadas).toHaveLength(1);
  });

  it("recusa com a conta já trocada não vira \"sem acesso\"", async () => {
    erroPorPagina.a = { code: "42501", message: "rls" };
    await banco.observacoes.add(pedaco("a", "org-a"));
    sessao = "bia";
    await subir();
    expect((await banco.observacoes.toArray())[0].recusada).toBeUndefined();
    sessao = "ana";
    await subir();
    expect((await banco.observacoes.toArray())[0].recusada).toBeTruthy();
  });

  it("pula a página aberta nesta aba, e a sobe depois de solta", async () => {
    await banco.observacoes.add(pedaco("a", "org-a"));
    const soltar = abrirPagina("a");
    const soltarOutra = abrirPagina("a");
    soltar();
    soltar();
    await subir();
    expect(gravadas).toHaveLength(0);

    soltarOutra();
    await subir();
    expect(gravadas).toHaveLength(1);
  });
});

describe("recusaDefinitiva", () => {
  it("separa a recusa do banco da queda de rede", () => {
    expect(recusaDefinitiva({ code: "42501" })).toBe(true);
    expect(recusaDefinitiva({ code: "23503" })).toBe(true);
    expect(recusaDefinitiva({ code: "" })).toBe(false);
    expect(recusaDefinitiva(new TypeError("Failed to fetch"))).toBe(false);
    expect(recusaDefinitiva(null)).toBe(false);
  });
});
