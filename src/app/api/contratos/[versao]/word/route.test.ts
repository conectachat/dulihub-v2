// @vitest-environment node
/**
 * A rota do Word: sessão revalidada (`getUser`), versão lida pela RLS de
 * quem pede, e o arquivo com a data de um envio hoje — o mesmo texto da
 * prévia. O `wordDoContrato` roda de verdade.
 */
import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { pecaDeCampo } from "@/lib/contrato/nos";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  versaoParaOWord: vi.fn(),
  ultimoDiaParaAssinar: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.getUser } }),
}));
vi.mock("@/features/contratos/queries", () => ({
  versaoParaOWord: mocks.versaoParaOWord,
  ultimoDiaParaAssinar: mocks.ultimoDiaParaAssinar,
}));

const { GET } = await import("./route");

const VERSAO = "44444444-4444-4444-8444-444444444444";

function pedir(versao = VERSAO) {
  return GET({} as never, { params: Promise.resolve({ versao }) } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
  mocks.ultimoDiaParaAssinar.mockResolvedValue({ dia: "2026-12-03", error: null });
  mocks.versaoParaOWord.mockResolvedValue({
    versao: {
      nome: "João da Silva",
      body: [{ type: "p", children: [{ text: "Vale até " }, pecaDeCampo("valido_ate", "10/11/2026"), { text: "." }] }],
    },
    error: null,
  });
});

describe("GET /api/contratos/[versao]/word", () => {
  it("sem sessão, 401 e nada é lido", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    const resposta = await pedir();

    expect(resposta.status).toBe(401);
    expect(mocks.versaoParaOWord).not.toHaveBeenCalled();
  });

  it("versão que a RLS não mostra, 404", async () => {
    mocks.versaoParaOWord.mockResolvedValue({ versao: null, error: null });

    expect((await pedir()).status).toBe(404);
  });

  it("id que não é uuid, 404 sem ir ao banco", async () => {
    expect((await pedir("nao-e-uuid")).status).toBe(404);
    expect(mocks.versaoParaOWord).not.toHaveBeenCalled();
  });

  it("leitura que falha não é 404", async () => {
    mocks.versaoParaOWord.mockResolvedValue({ versao: null, error: "Sem conexão com o servidor." });

    const resposta = await pedir();
    expect(resposta.status).toBe(500);
    expect(await resposta.text()).toBe("Sem conexão com o servidor.");
  });

  it("o Word, com o nome da pessoa e o válido até de um envio hoje", async () => {
    const resposta = await pedir();

    expect(resposta.status).toBe(200);
    expect(resposta.headers.get("Content-Type")).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(resposta.headers.get("Content-Disposition")).toBe(
      `attachment; filename="Contrato - Joao da Silva.docx"; filename*=UTF-8''Contrato%20-%20Jo%C3%A3o%20da%20Silva.docx`,
    );
    expect(resposta.headers.get("Cache-Control")).toBe("private, no-store");

    const zip = await JSZip.loadAsync(await resposta.arrayBuffer());
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain("03/12/2026");
    expect(xml).not.toContain("10/11/2026");
  });
});
