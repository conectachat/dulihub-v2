// @vitest-environment node

import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { deBase64, deBytea, paraBase64, paraBytea } from "@/lib/bytes";

import { Sincronia, type Deposito, type Pedaco, type Transporte } from "./sincronia";

/**
 * A sincronização das Observações, sem Supabase e sem editor.
 *
 * Um banco de mentira (lista de pedaços + snapshot) e um canal de mentira
 * (entrega às outras pontas quando o teste mandar). O que se exige é o que o
 * Renato vai perceber se falhar: duas pessoas escrevendo juntas terminam com
 * o mesmo texto, e nada escrito some — nem com mensagem atrasada, repetida,
 * fora de ordem, ou com o banco recusando uma gravação.
 */

type Banco = {
  snapshot: Uint8Array | null;
  versao: number;
  pedacos: Pedaco[];
  proximo: number;
};

function novoBanco(): Banco {
  return { snapshot: null, versao: 0, pedacos: [], proximo: 1 };
}

/** Canal que segura as mensagens até o teste entregar. */
function novoCanal() {
  const pontas: Sincronia[] = [];
  const fila: { de: Sincronia; evento: "update" | "awareness"; dados: Uint8Array }[] = [];
  return {
    pontas,
    fila,
    entregar(ordem: "normal" | "invertida" = "normal", duplicar = false) {
      const lote = ordem === "invertida" ? [...fila].reverse() : [...fila];
      fila.length = 0;
      for (const m of duplicar ? [...lote, ...lote] : lote) {
        for (const p of pontas) if (p !== m.de) p.receber(m.evento, m.dados);
      }
    },
  };
}

type Falhas = {
  compactar?: boolean;
  gravar?: number;
  carregar?: number;
  /** Quanto cada gravação demora, em ms. */
  demora?: number;
  erro?: Error;
};

function transporte(
  banco: Banco,
  canal: ReturnType<typeof novoCanal>,
  quem: () => Sincronia,
  falhas: Falhas = {},
): Transporte & { gravados: number } {
  const t = {
    gravados: 0,
    async carregar() {
      if (falhas.carregar) {
        falhas.carregar -= 1;
        throw new Error("sem rede");
      }
      return { snapshot: banco.snapshot, versao: banco.versao, pedacos: [...banco.pedacos] };
    },
    async buscarDepois(id: number) {
      return banco.pedacos.filter((p) => p.id > id);
    },
    async snapshotSeMudou(versao: number) {
      return banco.versao === versao ? null : { snapshot: banco.snapshot, versao: banco.versao };
    },
    // O mesmo contrato de `compactar_pagina` (0082).
    async compactar(snapshot: Uint8Array, ids: number[], versao: number) {
      if (falhas.compactar) throw new Error("função inexistente");
      if (banco.versao !== versao) return null;
      banco.snapshot = snapshot;
      banco.pedacos = banco.pedacos.filter((p) => !ids.includes(p.id));
      return ++banco.versao;
    },
    async gravar(update: Uint8Array) {
      if (falhas.demora) await new Promise((r) => setTimeout(r, falhas.demora));
      if (falhas.gravar) {
        falhas.gravar -= 1;
        throw falhas.erro ?? new Error("banco fora do ar");
      }
      const id = banco.proximo++;
      banco.pedacos.push({ id, update });
      t.gravados += 1;
      return id;
    },
    transmitir(evento: "update" | "awareness", dados: Uint8Array) {
      canal.fila.push({ de: quem(), evento, dados });
    },
  };
  return t;
}

/** Depósito falso: o que o IndexedDB do aparelho faria. */
function deposito(): Deposito & { guardados: Map<string, Uint8Array> } {
  const guardados = new Map<string, Uint8Array>();
  let proxima = 1;

  return {
    guardados,
    async guardar(update) {
      const chave = String(proxima++);
      guardados.set(chave, update);
      return chave;
    },
    async pendentes() {
      return [...guardados].map(([chave, update]) => ({ chave, update }));
    },
    async limpar(chaves) {
      for (const chave of chaves) guardados.delete(chave);
    },
  };
}

/** Uma pessoa com o editor aberto: documento, sincronia e transporte. */
async function abrir(
  banco: Banco,
  canal: ReturnType<typeof novoCanal>,
  opcoes: {
    falhas?: Falhas;
    deposito?: Deposito;
    limiteCompactacao?: number;
  } = {},
) {
  const doc = new Y.Doc();
  const ref: { s?: Sincronia } = {};
  const t = transporte(banco, canal, () => ref.s!, opcoes.falhas);
  const estados: string[] = [];
  const s = new Sincronia(doc, t, {
    esperaRetentativa: 0,
    limiteCompactacao: opcoes.limiteCompactacao,
    esperaAbertura: () => 0,
    prazoDeposito: 30,
    desistir: (e) => (e as Error).message === "recusa definitiva",
    aoMudarEstado: (e) => estados.push(e),
    deposito: opcoes.deposito,
  });
  ref.s = s;
  canal.pontas.push(s);
  await s.iniciar();
  return { doc, s, t, estados, texto: () => doc.getText("t").toString() };
}

/** Deixa as gravações assíncronas (e retentativas) terminarem. */
const assentar = () => new Promise((r) => setTimeout(r, 20));

describe("conversões", () => {
  const bytes = new Uint8Array([0, 1, 127, 128, 255]);

  it("bytea do Postgres vai e volta", () => {
    expect(paraBytea(bytes)).toBe("\\x00017f80ff");
    expect(deBytea(paraBytea(bytes))).toEqual(bytes);
  });

  it("base64 do canal vai e volta", () => {
    expect(deBase64(paraBase64(bytes))).toEqual(bytes);
  });
});

describe("Sincronia", () => {
  it("duas pessoas escrevendo juntas terminam com o mesmo texto", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const ana = await abrir(banco, canal);
    const bia = await abrir(banco, canal);

    ana.doc.getText("t").insert(0, "Carta do Ridauto. ");
    bia.doc.getText("t").insert(0, "Carta do Marcos. ");
    canal.entregar();
    await assentar();

    expect(ana.texto()).toBe(bia.texto());
    expect(ana.texto()).toContain("Ridauto");
    expect(ana.texto()).toContain("Marcos");
  });

  it("cada edição local vai ao banco uma vez; a recebida não é regravada", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const ana = await abrir(banco, canal);
    const bia = await abrir(banco, canal);

    ana.doc.getText("t").insert(0, "a");
    canal.entregar();
    await assentar();

    expect(ana.t.gravados).toBe(1);
    // Se a Bia regravasse o que recebeu, cada letra viraria N linhas.
    expect(bia.t.gravados).toBe(0);
    expect(banco.pedacos).toHaveLength(1);
  });

  it("quem chega depois lê tudo do banco", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const ana = await abrir(banco, canal);
    ana.doc.getText("t").insert(0, "Estratégia do caso");
    await assentar();

    const caio = await abrir(banco, canal);
    expect(caio.texto()).toBe("Estratégia do caso");
  });

  it("mensagem fora de ordem ou repetida não estraga o texto", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const ana = await abrir(banco, canal);
    const bia = await abrir(banco, canal);

    const t = ana.doc.getText("t");
    t.insert(0, "um ");
    t.insert(3, "dois ");
    t.insert(8, "três");
    canal.entregar("invertida", true);
    await assentar();

    expect(bia.texto()).toBe("um dois três");
  });

  it("ao reconectar, recupera pelo banco o que o canal perdeu", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const ana = await abrir(banco, canal);
    const bia = await abrir(banco, canal);

    ana.doc.getText("t").insert(0, "antes ");
    canal.entregar();
    await assentar();

    // A Bia cai: o que a Ana escreve agora não chega pelo canal.
    ana.doc.getText("t").insert(6, "durante");
    canal.fila.length = 0;
    await assentar();
    expect(bia.texto()).toBe("antes ");

    await bia.s.reconectar();
    expect(bia.texto()).toBe("antes durante");
  });

  it("pedaço de id menor que aparece depois chega a quem já está na página", async () => {
    // O id sai na hora do insert e a linha só aparece no commit.
    const banco = novoBanco();
    const canal = novoCanal();
    const ana = await abrir(banco, canal);
    const caio = await abrir(banco, canal);
    for (let i = 0; i < 40; i++) {
      ana.doc.getText("t").insert(i, "a");
      await ana.s.gravarPendentes();
    }
    caio.doc.getText("t").insert(0, "ATRASADO ");
    await caio.s.gravarPendentes();
    const atrasado = banco.pedacos.pop()!;
    atrasado.id = banco.pedacos.at(-1)!.id - 0.5;

    const bia = await abrir(banco, canal, { limiteCompactacao: 100 });
    expect(bia.texto()).not.toContain("ATRASADO");
    banco.pedacos.push(atrasado);
    await bia.s.reconectar();
    expect(bia.texto()).toContain("ATRASADO");

    // E sem reler a página inteira a cada conferência.
    const busca = vi.spyOn(bia.t, "buscarDepois");
    await bia.s.reconectar();
    expect(busca.mock.calls[0][0]).toBeGreaterThan(15);
  });

  it("recusa definitiva com a página aberta: diz, para de insistir, e volta se o acesso voltar", async () => {
    const banco = novoBanco();
    const falhas: Falhas = { gravar: 1_000, erro: new Error("recusa definitiva") };
    const ana = await abrir(banco, novoCanal(), { falhas });
    ana.doc.getText("t").insert(0, "x");
    await assentar();
    ana.doc.getText("t").insert(1, "y");
    await assentar();
    expect(ana.estados.at(-1)).toBe("recusado");
    expect(falhas.gravar).toBe(999);

    falhas.gravar = 0;
    await ana.s.reconectar();
    await assentar();
    expect(ana.estados.at(-1)).toBe("salvo");
    expect((await abrir(banco, novoCanal())).texto()).toBe("xy");
  });

  it("queda de rede e depois recusa: o motivo da recusa também vai para o console", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const falhas: Falhas = { gravar: 1_000, erro: new Error("rede") };
      const ana = await abrir(novoBanco(), novoCanal(), { falhas });
      ana.doc.getText("t").insert(0, "x");
      await assentar();
      falhas.erro = new Error("recusa definitiva");
      ana.s.tentarAgora();
      await assentar();
      const motivos = aviso.mock.calls.map(([, e]) => (e as Error).message);
      expect(motivos).toEqual(["rede", "recusa definitiva"]);
    } finally {
      aviso.mockRestore();
    }
  });

  it("falhando sempre, espera cada vez mais entre as tentativas", async () => {
    vi.useFakeTimers();
    try {
      const falhas: Falhas = { gravar: 1_000 };
      const banco = novoBanco();
      const doc = new Y.Doc();
      const s: Sincronia = new Sincronia(doc, transporte(banco, novoCanal(), () => s, falhas));
      await s.iniciar();
      doc.getText("t").insert(0, "x");
      await vi.advanceTimersByTimeAsync(60_000);
      // De 3 em 3 segundos seriam 21.
      expect(1_000 - falhas.gravar!).toBeLessThan(8);
      falhas.gravar = 0;
      s.tentarAgora();
      await vi.advanceTimersByTimeAsync(0);
      expect(banco.pedacos).toHaveLength(1);
      await s.destruir();
    } finally {
      vi.useRealTimers();
    }
  });

  it("gravação recusada fica guardada, avisa e sobe na próxima tentativa", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const ana = await abrir(banco, canal, { falhas: { gravar: 2 } });

    ana.doc.getText("t").insert(0, "não pode sumir");
    await assentar();
    await assentar();

    expect(ana.estados).toContain("erro");
    expect(ana.estados.at(-1)).toBe("salvo");

    const caio = await abrir(banco, canal);
    expect(caio.texto()).toBe("não pode sumir");
  });

  it("presença: o estado de quem está na página chega aos outros", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const ana = await abrir(banco, canal);
    const bia = await abrir(banco, canal);

    ana.s.awareness.setLocalStateField("user", { name: "Renato", color: "#f60" });
    canal.entregar();

    const estados = [...bia.s.awareness.getStates().values()];
    expect(estados).toContainEqual({ user: { name: "Renato", color: "#f60" } });
  });

  it("o que a pessoa digitou fica no aparelho antes de ir ao banco", async () => {
    // Toda a durabilidade dependia de um array em memória. Fechar a aba com o
    // banco fora do ar perdia o texto, e o aviso na tela dizia só "tentando
    // de novo" — a pessoa via o problema e perdia mesmo assim.
    const banco = novoBanco();
    const canal = novoCanal();
    const dep = deposito();
    const ana = await abrir(banco, canal, { falhas: { gravar: 99 }, deposito: dep });

    ana.doc.getText("t").insert(0, "não pode sumir");
    await assentar();

    expect(dep.guardados.size).toBeGreaterThan(0);
    expect(banco.pedacos).toHaveLength(0);
  });

  it("o depósito esvazia quando o banco confirma", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const dep = deposito();
    const ana = await abrir(banco, canal, { deposito: dep });

    ana.doc.getText("t").insert(0, "subiu");
    await assentar();

    expect(banco.pedacos).toHaveLength(1);
    expect(dep.guardados.size).toBe(0);
  });

  it("fechar a aba e reabrir traz de volta o que não tinha subido", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const dep = deposito();

    const antes = await abrir(banco, canal, { falhas: { gravar: 99 }, deposito: dep });
    antes.doc.getText("t").insert(0, "escrito no avião");
    await assentar();
    antes.s.destruir();

    // Aba nova, banco de volta: o texto reaparece e sobe.
    const depois = await abrir(banco, canal, { deposito: dep });
    await assentar();

    expect(depois.texto()).toBe("escrito no avião");
    expect(banco.pedacos.length).toBeGreaterThan(0);
    expect(dep.guardados.size).toBe(0);
  });

  it("pedaço ilegível no aparelho não impede a página de abrir", async () => {
    const banco = novoBanco();
    const canal = novoCanal();
    const dep = deposito();
    const antes = await abrir(banco, canal, { falhas: { gravar: 99 }, deposito: dep });
    antes.doc.getText("t").insert(0, "legível");
    await assentar();
    antes.s.destruir();
    dep.guardados.set("estragado", new Uint8Array([255, 255, 255]));

    const depois = await abrir(banco, canal, { deposito: dep });
    await assentar();
    expect(depois.texto()).toBe("legível");
    // Não se apaga o que não se conseguiu ler.
    expect([...dep.guardados.keys()]).toEqual(["estragado"]);
  });

  it("o lote em voo não some se a gravação falhar", async () => {
    // A fila era esvaziada ANTES do await da rede: morrer nessa janela
    // perdia o lote sem deixar rastro em lugar nenhum.
    const banco = novoBanco();
    const canal = novoCanal();
    const dep = deposito();
    const ana = await abrir(banco, canal, { falhas: { gravar: 1 }, deposito: dep });

    ana.doc.getText("t").insert(0, "primeiro");
    await assentar();
    await assentar();

    expect(ana.texto()).toBe("primeiro");
    const caio = await abrir(banco, canal);
    expect(caio.texto()).toBe("primeiro");
  });

  it("sem depósito, continua funcionando como antes", async () => {
    // O depósito é opcional: quem monta o editor fora do navegador (teste,
    // servidor) não tem IndexedDB, e isso não pode quebrar a sincronia.
    const banco = novoBanco();
    const canal = novoCanal();
    const ana = await abrir(banco, canal);

    ana.doc.getText("t").insert(0, "sem aparelho");
    await assentar();

    expect(banco.pedacos).toHaveLength(1);
  });

  describe("abrir", () => {
    it("falhou ao abrir: avisa, não fica pronta e tenta de novo até abrir (S1)", async () => {
      const banco = novoBanco();
      const canal = novoCanal();
      const ana = await abrir(banco, canal);
      ana.doc.getText("t").insert(0, "já existia");
      await assentar();

      const bia = await abrir(banco, canal, { falhas: { carregar: 2 } });
      expect(bia.estados.slice(0, 3)).toEqual(["carregando", "falhou-ao-abrir", "falhou-ao-abrir"]);
      expect(bia.estados.at(-1)).toBe("salvo");
      expect(bia.texto()).toBe("já existia");
    });

    it("o que entra no documento antes de a carga terminar também sobe (S2)", async () => {
      const banco = novoBanco();
      const canal = novoCanal();
      const doc = new Y.Doc();
      const t = transporte(banco, canal, () => s);
      let soltar = () => {};
      const carregar = t.carregar;
      t.carregar = async () => {
        await new Promise<void>((r) => (soltar = r));
        return carregar();
      };
      const s: Sincronia = new Sincronia(doc, t, { esperaRetentativa: 0 });
      const abrindo = s.iniciar();
      doc.getText("t").insert(0, "ANTES ");
      soltar();
      await abrindo;
      doc.getText("t").insert(6, "DEPOIS");
      await assentar();

      expect((await abrir(banco, canal)).texto()).toBe("ANTES DEPOIS");
    });

    it("destruída durante a carga, não liga nada", async () => {
      const banco = novoBanco();
      const canal = novoCanal();
      const doc = new Y.Doc();
      const t = transporte(banco, canal, () => s);
      const s: Sincronia = new Sincronia(doc, t, { esperaAbertura: () => 0 });
      const abrindo = s.iniciar();
      await s.destruir();
      await abrindo;
      expect(s.pronto).toBe(false);
      doc.getText("t").insert(0, "x");
      await assentar();
      expect(banco.pedacos).toHaveLength(0);
    });

    it("reabrir com a mesma presença volta a mostrar quem está na página (S5)", async () => {
      const banco = novoBanco();
      const canal = novoCanal();
      const ana = await abrir(banco, canal);
      const presenca = ana.s.awareness;
      await ana.s.destruir();
      const s: Sincronia = new Sincronia(
        ana.doc,
        transporte(banco, canal, () => s),
        { awareness: presenca },
      );
      await s.iniciar();
      presenca.setLocalStateField("data", { name: "Renato" });
      expect(presenca.getLocalState()).toEqual({ data: { name: "Renato" } });
    });
  });

  describe("fechar", () => {
    it("com uma gravação em voo, o resto também sobe (S4)", async () => {
      const banco = novoBanco();
      const canal = novoCanal();
      const ana = await abrir(banco, canal, { falhas: { demora: 20 }, deposito: deposito() });
      ana.doc.getText("t").insert(0, "Ligar");
      await new Promise((r) => setTimeout(r, 5));
      ana.doc.getText("t").insert(5, " amanhã");
      await ana.s.destruir();

      expect((await abrir(banco, canal)).texto()).toBe("Ligar amanhã");
    });

    it("sem banco, tenta uma vez e deixa para o aparelho", async () => {
      const banco = novoBanco();
      const canal = novoCanal();
      const falhas = { gravar: 99 };
      const dep = deposito();
      const ana = await abrir(banco, canal, { falhas, deposito: dep });
      ana.doc.getText("t").insert(0, "offline");
      await ana.s.destruir();
      const restantes = falhas.gravar;
      await assentar();

      expect(falhas.gravar).toBe(restantes);
      expect(dep.guardados.size).toBe(1);
    });

    it("sem aparelho onde guardar, insiste até subir", async () => {
      const banco = novoBanco();
      const canal = novoCanal();
      const ana = await abrir(banco, canal, { falhas: { gravar: 5 } });
      ana.doc.getText("t").insert(0, "aba anônima");
      await ana.s.destruir();
      expect((await abrir(banco, canal)).texto()).toBe("aba anônima");
    });

    it("sem aparelho e com recusa definitiva, para", async () => {
      const falhas = { gravar: 99, erro: new Error("recusa definitiva") };
      const ana = await abrir(novoBanco(), novoCanal(), { falhas });
      ana.doc.getText("t").insert(0, "x");
      await ana.s.destruir();
      expect(falhas.gravar).toBeGreaterThan(80);
    });
  });

  describe("depósito lento (S6)", () => {
    it("o banco confirma antes de a chave chegar: o depósito esvazia mesmo assim", async () => {
      const banco = novoBanco();
      const dep = deposito();
      const guardar = dep.guardar;
      dep.guardar = async (u) => {
        const chave = await guardar(u);
        await new Promise((r) => setTimeout(r, 10));
        return chave;
      };
      const ana = await abrir(banco, novoCanal(), { deposito: dep });
      ana.doc.getText("t").insert(0, "rápido");
      await assentar();
      await assentar();
      expect(banco.pedacos).toHaveLength(1);
      expect(dep.guardados.size).toBe(0);
    });

    it("o depósito nunca responde: a página abre e o texto sobe", async () => {
      const banco = novoBanco();
      const nunca = () => new Promise<never>(() => {});
      const ana = await abrir(banco, novoCanal(), {
        deposito: { guardar: nunca, pendentes: nunca, limpar: nunca },
      });
      ana.doc.getText("t").insert(0, "um");
      await assentar();
      ana.doc.getText("t").insert(2, " dois");
      await assentar();
      expect(banco.pedacos).toHaveLength(2);
      expect(ana.estados.at(-1)).toBe("salvo");
    });

    it("o depósito responde depois do prazo: o texto recuperado entra e sobe", async () => {
      const banco = novoBanco();
      const canal = novoCanal();
      const dep = deposito();
      const antes = await abrir(banco, canal, { falhas: { gravar: 99 }, deposito: dep });
      antes.doc.getText("t").insert(0, "do avião");
      await antes.s.destruir();
      const pendentes = dep.pendentes;
      dep.pendentes = async () => {
        await new Promise((r) => setTimeout(r, 60));
        return pendentes();
      };
      const depois = await abrir(banco, canal, { deposito: dep });
      expect(depois.texto()).toBe("");
      await new Promise((r) => setTimeout(r, 80));
      expect(depois.texto()).toBe("do avião");
      expect(banco.pedacos).toHaveLength(1);
      expect(dep.guardados.size).toBe(0);
    });
  });
});

describe("compactar (B1, B2)", () => {
  async function comPedacos(n: number) {
    const banco = novoBanco();
    const canal = novoCanal();
    const autor = await abrir(banco, canal);
    for (let i = 0; i < n; i++) {
      autor.doc.getText("t").insert(i, String(i % 10));
      await autor.s.gravarPendentes();
    }
    expect(banco.pedacos).toHaveLength(n);
    return { banco, canal, autor };
  }

  it("página com muitos pedaços vira snapshot ao abrir, com o texto igual", async () => {
    const { banco, canal, autor } = await comPedacos(6);
    await abrir(banco, canal, { limiteCompactacao: 5 });
    await assentar();
    expect(banco.pedacos).toHaveLength(0);
    expect((await abrir(banco, canal)).texto()).toBe(autor.texto());
  });

  it("até o limite, não compacta", async () => {
    const { banco, canal } = await comPedacos(5);
    await abrir(banco, canal, { limiteCompactacao: 5 });
    await assentar();
    expect(banco.pedacos).toHaveLength(5);
  });

  it("pedaço que apareceu depois da leitura sobrevive, mesmo com id menor", async () => {
    const { banco, canal } = await comPedacos(6);
    const [atrasado] = banco.pedacos.splice(2, 1);
    const original = banco.pedacos;
    const quemAbre = abrir(banco, canal, { limiteCompactacao: 4 });
    banco.pedacos = [...original, atrasado];
    await quemAbre;
    await assentar();
    expect(banco.pedacos).toEqual([atrasado]);
  });

  it("quem ficou offline recebe o que foi compactado enquanto isso", async () => {
    const { banco, canal, autor } = await comPedacos(1);
    const longe = await abrir(banco, canal);
    canal.pontas.splice(canal.pontas.indexOf(longe.s), 1);

    autor.doc.getText("t").insert(0, "texto novo ");
    await assentar();
    await abrir(banco, canal, { limiteCompactacao: 1 });
    await assentar();
    expect(banco.pedacos).toHaveLength(0);

    await longe.s.reconectar();
    expect(longe.texto()).toBe(autor.texto());
  });

  it("compactação recusada não atrapalha quem abriu", async () => {
    const { banco, canal, autor } = await comPedacos(6);
    const quem = await abrir(banco, canal, { limiteCompactacao: 5, falhas: { compactar: true } });
    await assentar();
    expect(quem.texto()).toBe(autor.texto());
    expect(quem.estados).not.toContain("erro");
    expect(banco.pedacos).toHaveLength(6);
  });
});
