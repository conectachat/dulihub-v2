// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";

import { ESTADO_INICIAL } from "@/lib/action-state";
import { montarContrato, regerarPecas, type DadosDoContrato } from "@/lib/contrato/montagem";
import type { CorpoDoContrato } from "@/lib/contrato/nos";
import { contextoAtual } from "@/lib/organizacao";

import { gerarContrato, gerarDeNovo, salvarContrato } from "./actions";
import { insumosDoNegocio, type InsumosLidos } from "./queries";

/**
 * As três ações do contrato no lead. O banco é falso: o que se prova é o que
 * sai do servidor (o corpo montado, a resposta e a versão da pessoa que a tela
 * leu) e a frase que volta. As recusas de verdade têm a prova em
 * `tests/rls/contrato.test.ts`.
 */

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/organizacao", () => ({ contextoAtual: vi.fn() }));
vi.mock("./queries", () => ({ insumosDoNegocio: vi.fn() }));

const NEGOCIO = "11111111-1111-4111-8111-111111111111";
const VERSAO = "44444444-4444-4444-8444-444444444444";
const RESPOSTA = "55555555-5555-4555-8555-555555555555";
const LIDA = "2026-11-26T10:00:00.123456+00:00";
const PESSOA_VERSAO = "2026-11-25T09:00:00.654321+00:00";

const MODELO: CorpoDoContrato = [
  {
    type: "p",
    children: [{ text: "Contratante: " }, { type: "campo_do_contrato", campo: "nome", children: [{ text: "" }] }],
  },
];

const DADOS = {
  campos: { nome: "Maria Souza" },
  servicos: [],
  forma: { vistos: [], partes: [] },
  frases: {},
} as unknown as DadosDoContrato;

const lidoCompleto = (): InsumosLidos => ({
  insumos: {
    negocioAberto: true,
    ficha: { recebida: true, conferida: true },
    formaConfirmada: true,
    vistos: [],
    modelo: { corpo: MODELO },
  },
  dados: DADOS,
  resposta: RESPOSTA,
  pessoaVersao: PESSOA_VERSAO,
  validoAte: "10/12/2026",
  error: null,
});

type Resposta = { data: unknown; error: { code?: string; message?: string } | null };

function bancoFalso(rpcResposta: Resposta = { data: VERSAO, error: null }, versaoLida: unknown = null) {
  const rpc = vi.fn<(f: string, a: Record<string, unknown>) => Promise<Resposta>>(async () => rpcResposta);
  const maybeSingle = vi.fn(async () => ({ data: versaoLida, error: null }));
  const eq: ReturnType<typeof vi.fn> = vi.fn(() => ({ eq, maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  vi.mocked(contextoAtual).mockResolvedValue({ supabase: { rpc, from }, error: null } as never);
  return { rpc, from, eq };
}

function formulario(campos: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(insumosDoNegocio).mockResolvedValue(lidoCompleto());
});

describe("gerarContrato", () => {
  it("manda à função o corpo montado, a resposta e a versão da pessoa", async () => {
    const { rpc } = bancoFalso();

    const r = await gerarContrato(ESTADO_INICIAL, formulario({ negocio: NEGOCIO }));

    expect(r.error).toBeNull();
    expect(r.ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("gerar_contrato", {
      p_negocio: NEGOCIO,
      p_corpo: montarContrato(MODELO, DADOS),
      p_resposta: RESPOSTA,
      p_pessoa_versao: PESSOA_VERSAO,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/crm/[id]", "page");
    expect(revalidatePath).toHaveBeenCalledWith("/crm/[id]/contrato", "page");
  });

  it("com algo faltando, não chama a função e devolve a frase", async () => {
    const { rpc } = bancoFalso();
    const lido = lidoCompleto();
    vi.mocked(insumosDoNegocio).mockResolvedValue({
      ...lido,
      insumos: { ...lido.insumos!, formaConfirmada: false },
      dados: null,
    });

    const r = await gerarContrato(ESTADO_INICIAL, formulario({ negocio: NEGOCIO }));

    expect(r.error).toBe("Falta a forma de pagamento confirmada.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("negócio que não é um id: não lê nada", async () => {
    const { rpc } = bancoFalso();

    const r = await gerarContrato(ESTADO_INICIAL, formulario({ negocio: "x" }));

    expect(r.error).toBe("Negócio não informado.");
    expect(insumosDoNegocio).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("a frase do banco volta como está", async () => {
    bancoFalso({
      data: null,
      error: { code: "P0001", message: "Só o dono do negócio ou a gestão mexem no contrato." },
    });

    const r = await gerarContrato(ESTADO_INICIAL, formulario({ negocio: NEGOCIO }));

    expect(r.error).toBe("Só o dono do negócio ou a gestão mexem no contrato.");
    expect(r.ok).toBeUndefined();
  });

  it("queda de rede vira frase, não o texto do fetch", async () => {
    bancoFalso({ data: null, error: { code: "", message: "TypeError: Failed to fetch" } });

    const r = await gerarContrato(ESTADO_INICIAL, formulario({ negocio: NEGOCIO }));

    expect(r.error).toMatch(/conexão/);
    expect(r.error).not.toMatch(/fetch/i);
  });
});

describe("salvarContrato", () => {
  it("corpo que não é lista de nós: formato inválido, sem chamar a função", async () => {
    const { rpc } = bancoFalso();

    const r = await salvarContrato(
      ESTADO_INICIAL,
      formulario({ versao: VERSAO, versao_lida: LIDA, corpo: "{}" }),
    );

    expect(r.error).toBe("O contrato veio num formato inválido.");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("JSON quebrado também é formato inválido", async () => {
    bancoFalso();
    const r = await salvarContrato(
      ESTADO_INICIAL,
      formulario({ versao: VERSAO, versao_lida: LIDA, corpo: "[" }),
    );
    expect(r.error).toBe("O contrato veio num formato inválido.");
  });

  it("manda a versão lida em texto, como veio", async () => {
    const { rpc } = bancoFalso({ data: "2026-11-26T10:05:00.000001+00:00", error: null });
    const corpo = [{ type: "p", children: [{ text: "Olá" }] }];

    const r = await salvarContrato(
      ESTADO_INICIAL,
      formulario({ versao: VERSAO, versao_lida: LIDA, corpo: JSON.stringify(corpo) }),
    );

    expect(r.ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("editar_contrato", {
      p_versao: VERSAO,
      p_versao_lida: LIDA,
      p_corpo: corpo,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/crm/[id]/contrato", "page");
  });

  it("sem a versão lida, não grava", async () => {
    const { rpc } = bancoFalso();
    const r = await salvarContrato(ESTADO_INICIAL, formulario({ versao: VERSAO, corpo: "[]" }));
    expect(r.error).not.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("gerarDeNovo", () => {
  const corpoGravado: CorpoDoContrato = [
    { type: "peca_campo", campo: "nome", hash: "x", children: [{ text: "Maria Antiga" }] },
  ];

  it("lê a versão e manda as peças recalculadas com os dados de agora", async () => {
    const { rpc } = bancoFalso(undefined, { id: VERSAO, body: corpoGravado });

    const r = await gerarDeNovo(
      ESTADO_INICIAL,
      formulario({ negocio: NEGOCIO, versao: VERSAO, versao_lida: LIDA }),
    );

    expect(r.ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("regerar_contrato", {
      p_versao: VERSAO,
      p_versao_lida: LIDA,
      p_corpo: regerarPecas(corpoGravado, DADOS),
      p_resposta: RESPOSTA,
      p_pessoa_versao: PESSOA_VERSAO,
    });
  });

  it("com algo faltando, não chama a função", async () => {
    const { rpc } = bancoFalso(undefined, { id: VERSAO, body: corpoGravado });
    const lido = lidoCompleto();
    vi.mocked(insumosDoNegocio).mockResolvedValue({
      ...lido,
      insumos: { ...lido.insumos!, ficha: { recebida: true, conferida: false } },
      dados: null,
    });

    const r = await gerarDeNovo(
      ESTADO_INICIAL,
      formulario({ negocio: NEGOCIO, versao: VERSAO, versao_lida: LIDA }),
    );

    expect(r.error).toMatch(/por conferir/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("versão que não existe (ou não é deste negócio): avisa", async () => {
    const { rpc } = bancoFalso(undefined, null);

    const r = await gerarDeNovo(
      ESTADO_INICIAL,
      formulario({ negocio: NEGOCIO, versao: VERSAO, versao_lida: LIDA }),
    );

    expect(r.error).toBe("O contrato mudou enquanto você olhava. Atualize a página.");
    expect(rpc).not.toHaveBeenCalled();
  });
});
