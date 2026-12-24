import { describe, expect, it } from "bun:test";

import { PASTAS_DE_STATUS, acharPasta, pastaDaConversa, validarNome } from "./pasta";

const vazio = () => ["documentos.pdf"];
const listagens = (extra: Partial<Record<string, string[]>> = {}) => ({
  "1. Em Andamento": [],
  "2. Finalizados": [],
  "3. Suspenso": [],
  "4. Aguardando": [],
  ...extra,
});

describe("PASTAS_DE_STATUS", () => {
  it("são as quatro do OneDrive, na ordem", () => {
    expect(PASTAS_DE_STATUS).toEqual(["1. Em Andamento", "2. Finalizados", "3. Suspenso", "4. Aguardando"]);
  });
});

describe("acharPasta", () => {
  it("nome em uma pasta → o caminho relativo", () => {
    expect(acharPasta("Fulano", listagens({ "1. Em Andamento": ["Beltrano", "Fulano"] }), vazio)).toEqual({
      ok: true,
      relativo: "1. Em Andamento/Fulano",
    });
  });

  it("em nenhuma → a frase com as quatro pastas", () => {
    expect(acharPasta("Fulano", listagens(), vazio)).toEqual({
      ok: false,
      erro: "Pasta “Fulano” não encontrada. Procurei em: 1. Em Andamento, 2. Finalizados, 3. Suspenso, 4. Aguardando.",
    });
  });

  it("em duas → a frase com as duas", () => {
    expect(
      acharPasta("Fulano", listagens({ "1. Em Andamento": ["Fulano"], "4. Aguardando": ["Fulano"] }), vazio),
    ).toEqual({
      ok: false,
      erro: "Pasta “Fulano” encontrada em mais de um lugar: 1. Em Andamento, 4. Aguardando. Deixe só uma.",
    });
  });

  describe("sem o nome exato", () => {
    const clientes = listagens({
      "1. Em Andamento": ["16. Fulano de Tal Souza", "22. Fulano Beltrano", "7. Ciclano Prado"],
      "3. Suspenso": ["3. João da Silva"],
    });

    it("sem o número, em minúsculas → acha a pasta e devolve o nome do disco", () => {
      expect(acharPasta("fulano de tal", clientes, vazio)).toEqual({
        ok: true,
        relativo: "1. Em Andamento/16. Fulano de Tal Souza",
      });
    });

    it("sem acento → acha", () => {
      expect(acharPasta("Joao", clientes, vazio)).toEqual({ ok: true, relativo: "3. Suspenso/3. João da Silva" });
    });

    it("“fulano” acha “Fulano” quando é o único", () => {
      expect(acharPasta("fulano", listagens({ "1. Em Andamento": ["Fulano"] }), vazio)).toEqual({
        ok: true,
        relativo: "1. Em Andamento/Fulano",
      });
    });

    it("mais de um cliente com o nome → a frase com os dois, sem escolher", () => {
      expect(acharPasta("Fulano", clientes, vazio)).toEqual({
        ok: false,
        erro: "Encontrei mais de uma pasta para “Fulano”: 16. Fulano de Tal Souza, 22. Fulano Beltrano. Corrija o nome da pasta desta conversa.",
      });
    });

    it("palavra pela metade não conta", () => {
      expect(acharPasta("Ful", clientes, vazio).ok).toBe(false);
    });

    it("o nome exato ganha, mesmo que o solto achasse dois", () => {
      const dois = listagens({ "1. Em Andamento": ["Fulano", "16. Fulano de Tal"] });
      expect(acharPasta("Fulano", dois, vazio)).toEqual({ ok: true, relativo: "1. Em Andamento/Fulano" });
    });

    it("não achou → sugere os parecidos", () => {
      expect(acharPasta("Fulano Pereira", listagens({ "1. Em Andamento": ["16. Fulano de Tal Souza", "Outro"] }), vazio))
        .toEqual({
          ok: false,
          erro: "Pasta “Fulano Pereira” não encontrada. Procurei em: 1. Em Andamento, 2. Finalizados, 3. Suspenso, 4. Aguardando. Você quis dizer: 16. Fulano de Tal Souza?",
        });
    });

    it("subpasta digitada no lugar do cliente → não acha e não inventa sugestão", () => {
      expect(acharPasta("Prong II", clientes, vazio)).toEqual({
        ok: false,
        erro: "Pasta “Prong II” não encontrada. Procurei em: 1. Em Andamento, 2. Finalizados, 3. Suspenso, 4. Aguardando.",
      });
    });

    it("a sobra com só a _Claude também não conta no achado solto", () => {
      const conteudo = (relativo: string) => (relativo.includes("22.") ? ["_Claude"] : ["a.pdf"]);
      expect(acharPasta("Fulano", listagens({ "1. Em Andamento": ["16. Fulano Souza", "22. Fulano Beltrano"] }), conteudo))
        .toEqual({ ok: true, relativo: "1. Em Andamento/16. Fulano Souza" });
    });
  });

  it("acha “José” em NFD com a pasta em NFC, e devolve o nome como está no disco", () => {
    const nfc = "José".normalize("NFC");
    const nfd = "José".normalize("NFD");
    expect(nfc).not.toBe(nfd);
    expect(acharPasta(nfd, listagens({ "2. Finalizados": [nfc] }), vazio)).toEqual({
      ok: true,
      relativo: `2. Finalizados/${nfc}`,
    });
    expect(acharPasta(nfc, listagens({ "2. Finalizados": [nfd] }), vazio)).toEqual({
      ok: true,
      relativo: `2. Finalizados/${nfd}`,
    });
  });

  it("pasta com só a _Claude → a frase da D19", () => {
    expect(acharPasta("Fulano", listagens({ "1. Em Andamento": ["Fulano"] }), () => ["_Claude"])).toEqual({
      ok: false,
      erro: "Pasta “Fulano” não está mais no OneDrive (só sobrou a _Claude aqui). Ela foi renomeada? Corrija o nome da pasta desta conversa.",
    });
  });

  it("a sobra com só a _Claude não conta como segundo lugar", () => {
    const conteudo = (relativo: string) => (relativo.startsWith("1.") ? ["_Claude"] : ["a.pdf", "_Claude"]);
    expect(
      acharPasta("Fulano", listagens({ "1. Em Andamento": ["Fulano"], "2. Finalizados": ["Fulano"] }), conteudo),
    ).toEqual({ ok: true, relativo: "2. Finalizados/Fulano" });
  });

  it("pasta vazia conta como encontrada (cliente novo)", () => {
    expect(acharPasta("Fulano", listagens({ "3. Suspenso": ["Fulano"] }), () => []).ok).toBe(true);
  });

  it("status que não veio na listagem conta como vazio", () => {
    expect(acharPasta("Fulano", { "1. Em Andamento": ["Fulano"] }, vazio)).toEqual({
      ok: true,
      relativo: "1. Em Andamento/Fulano",
    });
  });

  it("nome perigoso é recusado antes de comparar", () => {
    expect(acharPasta("..", listagens({ "1. Em Andamento": [".."] }), vazio).ok).toBe(false);
  });
});

describe("validarNome (D6, a mesma regra do banco)", () => {
  it.each([
    [".."],
    ["."],
    ["a/b"],
    ["a\\b"],
    ["   "],
    [""],
    [" Fulano"],
    ["Fulano "],
    ["Ful\nano"],
    ["Ful\u0000ano"],
    ["Ful\u007fano"],
    ["x".repeat(201)],
  ])("recusa %j", (nome) => {
    const r = validarNome(nome);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro.length).toBeGreaterThan(0);
  });

  it.each([["Fulano de Tal"], ["José da Silva"], ["Maria (NIW) 2026"], ["x".repeat(200)], ["ç".repeat(200)]])(
    "aceita %j",
    (nome) => {
      expect(validarNome(nome)).toEqual({ ok: true });
    },
  );
});

describe("pastaDaConversa", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";

  it("fica em <trabalho>/conversas/<id>", () => {
    expect(pastaDaConversa("/t", id)).toBe(`/t/conversas/${id}`);
  });

  it("recusa id que não é uuid", () => {
    expect(() => pastaDaConversa("/t", "../../etc")).toThrow();
    expect(() => pastaDaConversa("/t", "")).toThrow();
  });
});
