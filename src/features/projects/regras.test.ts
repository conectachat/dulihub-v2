import { describe, expect, it } from "vitest";

import {
  caminhoDoArquivo,
  caminhoPertence,
  filtrarProcessos,
  filtroPedido,
  motivoDeRecusa,
  podeResolver,
  prazoDaPasta,
  progressoDasPastas,
  resumoDosArquivos,
  tipoDeVisualizacao,
} from "./regras";

/**
 * Regras do processo que não dependem do banco.
 *
 * Cada uma decide algo que o Renato vê e em que confia: a contagem de pastas,
 * o prazo de uma pasta, onde o arquivo do cliente mora, e se uma recusa diz ao
 * cliente o que ele precisa trocar.
 */

describe("progressoDasPastas", () => {
  const pasta = (is_required: boolean, resolvida: boolean) => ({
    is_required,
    resolved_at: resolvida ? "2026-09-18T12:00:00Z" : null,
  });

  it("conta só as pastas obrigatórias", () => {
    // Opcional resolvida não empurra a barra: ela mede o que falta para o
    // processo poder seguir, e opcional nunca impede de seguir.
    expect(
      progressoDasPastas([pasta(true, true), pasta(true, false), pasta(false, true)]),
    ).toEqual({ resolvidas: 1, total: 2, percentual: 50 });
  });

  it("arredonda para baixo — 99% não pode virar 100% com pasta faltando", () => {
    const pastas = [
      ...Array.from({ length: 199 }, () => pasta(true, true)),
      pasta(true, false),
    ];
    expect(progressoDasPastas(pastas).percentual).toBe(99);
  });

  it("sem pasta obrigatória, não há o que medir", () => {
    // Nulo e não 100%: um processo sem exigência nenhuma não está "completo",
    // está sem configuração. A tela mostra isso em vez de uma barra cheia.
    expect(progressoDasPastas([pasta(false, false)])).toEqual({
      resolvidas: 0,
      total: 0,
      percentual: null,
    });
    expect(progressoDasPastas([]).percentual).toBeNull();
  });
});

describe("prazoDaPasta", () => {
  it("soma os dias corridos à data de início do processo", () => {
    expect(prazoDaPasta("2026-09-18", 15)).toBe("2026-10-03");
  });

  it("atravessa virada de mês e de ano", () => {
    expect(prazoDaPasta("2026-12-20", 15)).toBe("2027-01-04");
  });

  it("não sofre com fuso: meia-noite continua sendo o mesmo dia", () => {
    // Data sem hora, tratada como data. Com `new Date("2026-09-18")` o fuso de
    // São Paulo devolveria dia 17 à noite e o prazo andaria um dia para trás.
    expect(prazoDaPasta("2026-09-18", 0)).toBe("2026-09-18");
  });

  it("sem prazo configurado, não inventa um", () => {
    expect(prazoDaPasta("2026-09-18", null)).toBeNull();
  });
});

describe("caminhoDoArquivo", () => {
  const ids = {
    organizacao: "11111111-1111-1111-1111-111111111111",
    processo: "22222222-2222-2222-2222-222222222222",
    pasta: "33333333-3333-3333-3333-333333333333",
    arquivo: "44444444-4444-4444-4444-444444444444",
  };

  it("começa pela organização — é por ela que o Storage separa quem vê o quê", () => {
    const caminho = caminhoDoArquivo({ ...ids, nome: "passaporte.pdf" });
    expect(caminho.split("/")[0]).toBe(ids.organizacao);
    expect(caminho).toBe(
      `${ids.organizacao}/${ids.processo}/${ids.pasta}/${ids.arquivo}-passaporte.pdf`,
    );
  });

  it("limpa o nome: acento, espaço e barra não entram no caminho", () => {
    const caminho = caminhoDoArquivo({
      ...ids,
      nome: "Holerite de Março/2026 (1).PDF",
    });
    expect(caminho.endsWith(`${ids.arquivo}-holerite-de-marco-2026-1.pdf`)).toBe(
      true,
    );
    // Uma barra no nome criaria uma pasta a mais e tiraria o arquivo da pasta
    // do processo, fora do alcance da policy.
    expect(caminho.split("/")).toHaveLength(4);
  });

  it("nome sem nada aproveitável ainda gera caminho válido", () => {
    const caminho = caminhoDoArquivo({ ...ids, nome: "///.pdf" });
    expect(caminho.endsWith(`${ids.arquivo}-arquivo.pdf`)).toBe(true);
  });
});

describe("caminhoPertence", () => {
  it("aceita só caminho do processo e da pasta informados", () => {
    // O navegador sobe o arquivo e o servidor registra. O servidor não pode
    // registrar, numa pasta, um caminho que aponta para outra.
    const base = "org/proc/pasta/arq-x.pdf";
    expect(caminhoPertence(base, { organizacao: "org", processo: "proc", pasta: "pasta" })).toBe(true);
    expect(caminhoPertence(base, { organizacao: "org", processo: "proc", pasta: "outra" })).toBe(false);
    expect(caminhoPertence("org/proc/pasta/../../x", { organizacao: "org", processo: "proc", pasta: "pasta" })).toBe(false);
    expect(caminhoPertence("org/proc/pasta/sub/x.pdf", { organizacao: "org", processo: "proc", pasta: "pasta" })).toBe(false);
  });
});

describe("motivoDeRecusa", () => {
  it("exige texto — é o que o cliente lê para saber o que trocar", () => {
    expect(motivoDeRecusa("")).toEqual({ ok: false, erro: expect.any(String) });
    expect(motivoDeRecusa("   ")).toEqual({ ok: false, erro: expect.any(String) });
  });

  it("recusa motivo curto demais para orientar alguém", () => {
    expect(motivoDeRecusa("ruim").ok).toBe(false);
  });

  it("aceita e limpa espaços das pontas", () => {
    expect(motivoDeRecusa("  Documento ilegível, envie foto com mais luz  ")).toEqual({
      ok: true,
      motivo: "Documento ilegível, envie foto com mais luz",
    });
  });
});

describe("resumoDosArquivos", () => {
  it("conta por estado — o selo da linha da pasta", () => {
    expect(
      resumoDosArquivos([
        { review_status: "pending" },
        { review_status: "pending" },
        { review_status: "approved" },
        { review_status: "rejected" },
      ]),
    ).toEqual({ pendentes: 2, aprovados: 1, recusados: 1, total: 4 });
  });
});

describe("podeResolver", () => {
  const a = (review_status: string) => ({ review_status });

  it("pasta vazia ou toda aprovada resolve", () => {
    expect(podeResolver([])).toEqual({ ok: true });
    expect(podeResolver([a("approved"), a("approved")])).toEqual({ ok: true });
  });

  it("bloqueia e diz quantos faltam, em português de gente", () => {
    // Mesma regra do gatilho da 0026; aqui é para a tela explicar antes do
    // clique, em vez de mostrar o erro do banco depois.
    expect(podeResolver([a("pending"), a("pending"), a("rejected")])).toEqual({
      ok: false,
      motivo: "Falta revisar: 2 em análise e 1 recusado.",
    });
    expect(podeResolver([a("pending")])).toEqual({
      ok: false,
      motivo: "Falta revisar: 1 em análise.",
    });
    expect(podeResolver([a("rejected"), a("rejected")])).toEqual({
      ok: false,
      motivo: "Falta revisar: 2 recusados.",
    });
  });
});

describe("tipoDeVisualizacao", () => {
  it("PDF e imagem abrem no app; o resto baixa", () => {
    expect(tipoDeVisualizacao("application/pdf", "a.pdf")).toBe("pdf");
    expect(tipoDeVisualizacao("image/png", "a.png")).toBe("imagem");
    expect(tipoDeVisualizacao("image/jpeg", "a.jpg")).toBe("imagem");
    expect(
      tipoDeVisualizacao(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "a.docx",
      ),
    ).toBe("baixar");
  });

  it("HEIC do iPhone baixa — o navegador não desenha", () => {
    expect(tipoDeVisualizacao("image/heic", "foto.heic")).toBe("baixar");
  });

  it("sem tipo, decide pela extensão", () => {
    expect(tipoDeVisualizacao(null, "Passaporte.PDF")).toBe("pdf");
    expect(tipoDeVisualizacao("", "rg.jpeg")).toBe("imagem");
  });
});

describe("filtroPedido", () => {
  it("lê a busca sem espaços nas pontas e o status conhecido", () => {
    expect(filtroPedido({ q: "  ana ", status: "filed" })).toEqual({ busca: "ana", status: "filed" });
  });

  it("status desconhecido, ou nome herdado de objeto, vale como todos", () => {
    expect(filtroPedido({ status: "xyz" }).status).toBeNull();
    expect(filtroPedido({ status: "toString" }).status).toBeNull();
    expect(filtroPedido({}).status).toBeNull();
  });

  it("parâmetro repetido na URL vale o primeiro", () => {
    expect(filtroPedido({ q: ["ana", "bia"], status: ["filed", "active"] })).toEqual({
      busca: "ana",
      status: "filed",
    });
  });
});

describe("filtrarProcessos", () => {
  const processo = (id: string, title: string, nome: string | null, status = "active") => ({
    id,
    title,
    status,
    person: nome === null ? null : { full_name: nome },
  });
  const lista = [
    processo("1", "EB-2 NIW", "José Souza"),
    processo("2", "O-1 · Conceição", "Maria da Silva", "filed"),
    processo("3", "EB-1A", "Maria da Silva"),
    processo("4", "Sem cliente visível", null),
  ];
  const ids = (busca: string, status: "active" | "filed" | null = null) =>
    filtrarProcessos(lista, { busca, status }).map((p) => p.id);

  it("sem filtro devolve todos, na mesma ordem", () => {
    expect(ids("")).toEqual(["1", "2", "3", "4"]);
  });

  it("acha pelo cliente e pelo título, sem acento nem maiúscula", () => {
    expect(ids("jose")).toEqual(["1"]);
    expect(ids("JOSÉ")).toEqual(["1"]);
    expect(ids("conceicao")).toEqual(["2"]);
    expect(ids("visivel")).toEqual(["4"]);
  });

  it("cada palavra precisa aparecer, no cliente ou no título", () => {
    expect(ids("maria silva")).toEqual(["2", "3"]);
    expect(ids("maria eb-1a")).toEqual(["3"]);
    expect(ids("maria souza")).toEqual([]);
  });

  it("status sozinho e junto com a busca", () => {
    expect(ids("", "filed")).toEqual(["2"]);
    expect(ids("maria", "active")).toEqual(["3"]);
  });
});
