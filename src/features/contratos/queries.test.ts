// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { insumosDoNegocio } from "./queries";

/**
 * A leitura do que o contrato precisa. O banco é falso e responde por tabela:
 * o que se prova é o que `insumosDoNegocio` monta (um texto por tipo de
 * visto, a frase da falha, e que a tela do lead não monta `dados`).
 */

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

type Resposta = { data: unknown; error: { code?: string; message?: string } | null };

/** Cadeia de consulta falsa: qualquer método devolve ela mesma, e ela é "esperável". */
function consulta(resposta: Resposta) {
  const c: Record<string, unknown> = {};
  for (const metodo of ["select", "eq", "not", "order", "in", "limit"]) c[metodo] = () => c;
  c.maybeSingle = async () => resposta;
  c.then = (resolve: (r: Resposta) => unknown) => resolve(resposta);
  return c;
}

const TEXTO_A = [{ type: "p", children: [{ text: "Clausula do EB-1A." }] }];
const TEXTO_B = [{ type: "p", children: [{ text: "Clausula do O-1." }] }];

const item = (nome: string, tipo: string | null, texto: unknown, position: number) => ({
  visa_name: nome,
  position,
  created_at: `2026-11-0${position}T10:00:00+00:00`,
  visa_type_id: tipo,
  visa_types: tipo ? { name: nome, contract_text: texto } : null,
});

const PESSOA = {
  full_name: "Maria Souza",
  tax_id: null,
  national_id: null,
  national_id_issuer: null,
  email: null,
  phone_country_code: null,
  phone: null,
  address_street: null,
  address_number: null,
  address_complement: null,
  address_district: null,
  address_city: null,
  address_state: null,
  address_postal_code: null,
  marital_status: null,
  nationality: null,
  job_title: null,
  updated_at: "2026-11-25T09:00:00.654321+00:00",
};

type Tabelas = Partial<Record<string, Resposta>> & { rpc?: Resposta };

function banco(itens: unknown[], sobrescrever: Tabelas = {}) {
  const tabelas: Record<string, Resposta> = {
    opportunities: {
      data: { organization_id: "org", person_id: "pes", status: "open", itens },
      error: null,
    },
    people: { data: PESSOA, error: null },
    registration_forms: {
      data: [{ created_at: "2026-11-20T10:00:00+00:00", reviewed_at: "2026-11-21T10:00:00+00:00" }],
      error: null,
    },
    contract_templates: {
      data: { body: [{ type: "p", children: [{ text: "Modelo" }] }], signer_name: "Ana", signer_title: "Diretora", method_phrases: {} },
      error: null,
    },
    payment_plans: { data: { id: "plano", status: "confirmada" }, error: null },
    payment_plan_responses: {
      data: [{ id: "resp", snapshot: { vistos: [], partes: [] } }],
      error: null,
    },
    ...Object.fromEntries(Object.entries(sobrescrever).filter(([k]) => k !== "rpc")) as Record<string, Resposta>,
  };
  const rpc = vi.fn(async () => sobrescrever.rpc ?? { data: "2026-12-10", error: null });
  vi.mocked(createClient).mockResolvedValue({
    from: (tabela: string) => consulta(tabelas[tabela]),
    rpc,
  } as never);
  return { rpc };
}

beforeEach(() => vi.clearAllMocks());

describe("insumosDoNegocio", () => {
  it("dois vistos do mesmo tipo: o texto do serviço entra uma vez só", async () => {
    banco([item("EB-1A", "t1", TEXTO_A, 1), item("EB-1A", "t1", TEXTO_A, 2)]);

    const r = await insumosDoNegocio("neg");

    expect(r.error).toBeNull();
    expect(r.insumos?.vistos).toHaveLength(2);
    expect(r.dados?.servicos).toEqual([TEXTO_A]);
  });

  it("tipos diferentes: um texto por tipo, na ordem do negócio", async () => {
    banco([item("O-1", "t2", TEXTO_B, 2), item("EB-1A", "t1", TEXTO_A, 1), item("O-1", "t2", TEXTO_B, 3)]);

    const r = await insumosDoNegocio("neg");

    expect(r.dados?.servicos).toEqual([TEXTO_A, TEXTO_B]);
  });

  it("queda de rede na leitura vira a frase, não o texto do fetch", async () => {
    banco([], { opportunities: { data: null, error: { code: "", message: "TypeError: fetch failed" } } });

    const r = await insumosDoNegocio("neg");

    expect(r.error).toBe("Sem conexão com o servidor. Tente de novo.");
  });

  it("falha comum de leitura passa pela tradução do banco", async () => {
    banco([], { people: { data: null, error: { code: "42501", message: "permission denied for table people" } } });

    const r = await insumosDoNegocio("neg");

    expect(r.error).toBe("Você não tem permissão para isto.");
  });

  describe("sem `dados` (a tela do lead)", () => {
    it("não monta os dados: forma confirmada sem resposta, snapshot ruim e prazo nulo não são erro", async () => {
      const { rpc } = banco([item("EB-1A", "t1", TEXTO_A, 1)], {
        payment_plan_responses: { data: [{ id: "r", snapshot: { lixo: true } }], error: null },
        rpc: { data: null, error: null },
      });

      const r = await insumosDoNegocio("neg", { comDados: false });

      expect(r.error).toBeNull();
      expect(r.insumos?.formaConfirmada).toBe(true);
      expect(r.dados).toBeNull();
      expect(rpc).not.toHaveBeenCalled();
    });

    it("as mesmas condições, para quem precisa dos dados, são erro com frase", async () => {
      banco([item("EB-1A", "t1", TEXTO_A, 1)], {
        payment_plan_responses: { data: [{ id: "r", snapshot: { lixo: true } }], error: null },
      });

      const r = await insumosDoNegocio("neg");

      expect(r.error).toBe("A forma de pagamento confirmada veio num formato inesperado.");
    });
  });
});
