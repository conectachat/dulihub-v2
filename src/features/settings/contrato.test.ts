// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

import { lerModeloDoContrato, salvarModeloDoContrato, type ModeloDoContrato } from "./contrato";

const MUDOU = "O modelo mudou enquanto você olhava. Atualize a página.";

const modelo = (versao: string | null): ModeloDoContrato => ({
  corpo: [{ type: "p", children: [{ text: "Contrato" }] }],
  assinante: { nome: "Fulano", cargo: "Diretor", email: "" },
  frases: { pix: "Frase do Pix." },
  versao,
});

describe("salvarModeloDoContrato", () => {
  it("update que não alcança linha nenhuma diz que o modelo mudou", async () => {
    const select = vi.fn(async () => ({ data: [], error: null }));
    const eq2 = vi.fn(() => ({ select }));
    const eq1 = vi.fn(() => ({ eq: eq2 }));
    const update = vi.fn(() => ({ eq: eq1 }));
    const supabase = { from: vi.fn(() => ({ update })) };

    const r = await salvarModeloDoContrato(supabase as never, "o1", modelo("2026-11-26T10:00:00+00:00"));

    expect(r.error).toBe(MUDOU);
    expect(supabase.from).toHaveBeenCalledWith("contract_templates");
    expect(eq1).toHaveBeenCalledWith("organization_id", "o1");
    expect(eq2).toHaveBeenCalledWith("updated_at", "2026-11-26T10:00:00+00:00");
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ signer_name: "Fulano", signer_email: null, method_phrases: { pix: "Frase do Pix." } }),
    );
  });

  it("update que alcança a linha devolve a versão nova", async () => {
    const select = vi.fn(async () => ({ data: [{ updated_at: "2026-11-26T11:00:00+00:00" }], error: null }));
    const supabase = { from: () => ({ update: () => ({ eq: () => ({ eq: () => ({ select }) }) }) }) };

    const r = await salvarModeloDoContrato(supabase as never, "o1", modelo("v1"));

    expect(r).toMatchObject({ error: null, ok: true, versao: "2026-11-26T11:00:00+00:00" });
  });

  it("insert recusado por duplicado (23505) diz que o modelo mudou", async () => {
    const single = vi.fn(async () => ({ data: null, error: { code: "23505", message: "duplicate" } }));
    const insert = vi.fn(() => ({ select: () => ({ single }) }));
    const supabase = { from: () => ({ insert }) };

    const r = await salvarModeloDoContrato(supabase as never, "o1", modelo(null));

    expect(r.error).toBe(MUDOU);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ organization_id: "o1" }));
  });
});

describe("lerModeloDoContrato", () => {
  it("sem linha, o modelo é nulo e os vistos vêm", async () => {
    const supabase = {
      from: (tabela: string) =>
        tabela === "contract_templates"
          ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }
          : {
              select: () => ({
                eq: () => ({
                  order: async () => ({ data: [{ name: "EB-2", contract_text: [] }], error: null }),
                }),
              }),
            },
    };

    const r = await lerModeloDoContrato(supabase as never, "o1");

    expect(r.error).toBeNull();
    expect(r.modelo).toBeNull();
    expect(r.vistos).toEqual([{ name: "EB-2", contract_text: null }]);
  });
});

describe("queda de rede (resposta, não exceção)", () => {
  const SEM_INTERNET = "Configurações → Contrato precisa de internet.";
  const queda = { message: "TypeError: Failed to fetch", code: "" };

  it("ler com a rede fora diz que precisa de internet", async () => {
    const falha = async () => ({ data: null, error: queda });
    const supabase = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: falha, order: falha }) }) }),
    };

    const r = await lerModeloDoContrato(supabase as never, "o1");

    expect(r.error).toBe(SEM_INTERNET);
  });

  it("salvar (update) com a rede fora diz que precisa de internet", async () => {
    const select = async () => ({ data: null, error: { ...queda, status: 0 } });
    const supabase = { from: () => ({ update: () => ({ eq: () => ({ eq: () => ({ select }) }) }) }) };

    const r = await salvarModeloDoContrato(supabase as never, "o1", modelo("v1"));

    expect(r.error).toBe(SEM_INTERNET);
  });

  it("salvar (insert) com a rede fora diz que precisa de internet", async () => {
    const single = async () => ({ data: null, error: queda });
    const supabase = { from: () => ({ insert: () => ({ select: () => ({ single }) }) }) };

    const r = await salvarModeloDoContrato(supabase as never, "o1", modelo(null));

    expect(r.error).toBe(SEM_INTERNET);
  });
});
