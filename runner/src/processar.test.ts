import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SemAssinatura, type Pedido, type Resultado } from "./claude";
import { apontarAtalho, conteudoDe, listarStatus } from "./disco";
import { montarLimites } from "./cerca";
import { pastaDaConversa } from "./pasta";
import {
  AVISO_DE_SESSAO_NOVA,
  LIMITE_ESTOURADO,
  SEM_ASSINATURA,
  processar,
  type Banco,
  type Dependencias,
  type Pergunta,
} from "./processar";

/*
 * O disco é de verdade (um espelho falso numa pasta temporária, com o atalho
 * trocado de fato); o banco, o Claude e o sincronizador são falsos e anotam
 * o que receberam, na ordem.
 */

const CONVERSA = "0b5d8a3e-6f1c-4d2a-9e7b-1c2d3e4f5a6b";

let raiz: string;
let espelho: string;
let trabalho: string;

beforeEach(() => {
  raiz = realpathSync(mkdtempSync(join(tmpdir(), "processar-")));
  espelho = join(raiz, "Clientes");
  trabalho = join(raiz, "trabalho");
  for (const s of ["1. Em Andamento", "2. Finalizados", "3. Suspenso", "4. Aguardando"]) mkdirSync(join(espelho, s), { recursive: true });
  mkdirSync(join(espelho, "1. Em Andamento", "Fulano de Tal"));
  writeFileSync(join(espelho, "1. Em Andamento", "Fulano de Tal", "cv.pdf"), "cv");
});
afterEach(() => rmSync(raiz, { recursive: true, force: true }));

const pergunta = (extra: Partial<Pergunta> = {}): Pergunta => ({
  id: "m1",
  conversaId: CONVERSA,
  organizacaoId: "org",
  texto: "quais evidências temos?",
  pasta: "Fulano de Tal",
  sessao: null,
  ...extra,
});

type Registro = { passos: string[]; gravacoes: { id: string; campos: Record<string, unknown> }[]; sessoes: (string | null)[]; pedidos: Omit<Pedido, "aoMensagem">[] };

function bancoFalso(r: Registro, falhas: { criarResposta?: boolean } = {}): Banco {
  let n = 0;
  return {
    async criarResposta(p) {
      r.passos.push("criarResposta");
      if (falhas.criarResposta) throw new Error("rede caiu");
      n += 1;
      const id = `r${n}`;
      r.gravacoes.push({ id, campos: { criada: true, conversa: p.conversaId } });
      return id;
    },
    async gravarResposta(id, campos) {
      r.gravacoes.push({ id, campos: { ...campos } });
    },
    async finalizarPergunta(id, status, erro) {
      r.passos.push(`pergunta:${status}`);
      r.gravacoes.push({ id, campos: { status, error: erro } });
    },
    async gravarSessao(_conversa, sessao) {
      r.sessoes.push(sessao);
    },
  };
}

type Roteiro = (p: Pedido, vez: number) => Promise<Resultado>;

function montar(roteiro: Roteiro, opcoes: Partial<Dependencias> & { falhas?: { criarResposta?: boolean } } = {}) {
  const { falhas, ...extra } = opcoes;
  const r: Registro = { passos: [], gravacoes: [], sessoes: [], pedidos: [] };
  let relogio = 0;
  let vez = 0;
  const deps: Dependencias = {
    espelho,
    trabalho,
    skills: [],
    plugin: join(trabalho, "plugin-duli"),
    limiteMs: 30 * 60 * 1000,
    env: { HOME: "/home/plural", PATH: "/usr/bin", ROBO_SENHA: "segredo", ROBO_EMAIL: "r@x", SUPABASE_URL: "u", SUPABASE_PUBLISHABLE_KEY: "k" },
    agora: () => relogio,
    listarStatus,
    conteudoDe: (rel) => conteudoDe(espelho, rel),
    apontarAtalho: (pasta, alvo) => {
      r.passos.push("apontarAtalho");
      apontarAtalho(pasta, alvo);
    },
    montarLimites,
    banco: bancoFalso(r, falhas),
    rodarClaude: async (p) => {
      r.passos.push("rodarClaude");
      const { aoMensagem: _, ...resto } = p;
      r.pedidos.push(resto);
      vez += 1;
      return roteiro(p, vez);
    },
    sincronizar: () => {
      r.passos.push("sincronizar");
    },
    ...extra,
  };
  return { r, deps, avancar: (ms: number) => (relogio += ms) };
}

const ok = (texto: string, extra: Partial<Resultado> = {}): Resultado => ({
  texto,
  erro: null,
  sessaoInexistente: false,
  estourou: false,
  ...extra,
});

const ultimaDa = (r: Registro, id: string) => {
  const todas = r.gravacoes.filter((g) => g.id === id).map((g) => g.campos);
  return Object.assign({}, ...todas) as Record<string, unknown>;
};

describe("processar: a resposta certa não vira erro", () => {
  it("fechar a pergunta falha depois da resposta done → a resposta continua done, e tenta fechar de novo", async () => {
    const { r, deps } = montar(async () => ok("resposta completa"));
    let vezes = 0;
    const original = deps.banco.finalizarPergunta;
    deps.banco.finalizarPergunta = async (id, status, erro) => {
      vezes += 1;
      if (vezes === 1) throw new Error("rede caiu");
      return original(id, status, erro);
    };

    await processar(pergunta(), deps);

    expect(ultimaDa(r, "r1")).toMatchObject({ text: "resposta completa", status: "done" });
    expect(vezes).toBe(2);
    expect(ultimaDa(r, "m1")).toMatchObject({ status: "done", error: null });
  });
});

describe("processar", () => {
  it("caminho feliz: texto aos poucos (no máximo 1/s), sessão na conversa, done, e a ordem certa", async () => {
    let avancar = (_: number) => 0;
    const m = montar(async (p) => {
      await p.aoMensagem({ sessao: "s-nova" });
      await p.aoMensagem({ texto: "Temos" });
      avancar(300);
      await p.aoMensagem({ texto: "Temos o cv" }); // menos de 1 s: não grava
      avancar(800);
      await p.aoMensagem({ texto: "Temos o cv e cartas" }); // passou 1 s: grava
      return ok("Temos o cv e cartas.");
    });
    avancar = m.avancar;

    const fim = await processar(pergunta(), m.deps);

    expect(fim).toEqual({ parar: false });
    expect(m.r.passos).toEqual(["apontarAtalho", "criarResposta", "rodarClaude", "pergunta:done", "sincronizar"]);
    const textos = m.r.gravacoes.filter((g) => g.id === "r1" && "text" in g.campos).map((g) => g.campos.text);
    expect(textos).toEqual(["Temos", "Temos o cv e cartas", "Temos o cv e cartas."]);
    expect(ultimaDa(m.r, "r1")).toMatchObject({ status: "done", error: null, text: "Temos o cv e cartas." });
    expect(ultimaDa(m.r, "m1")).toMatchObject({ status: "done", error: null });
    expect(m.r.sessoes).toEqual(["s-nova"]);
  });

  it("pasta não encontrada: a pergunta vira error com a frase, sem Claude e sem sincronizar", async () => {
    const m = montar(async () => ok("não devia"));
    await processar(pergunta({ pasta: "Ciclano" }), m.deps);

    expect(m.r.passos).toEqual(["pergunta:error"]);
    expect(ultimaDa(m.r, "m1").error).toBe(
      "Pasta “Ciclano” não encontrada. Procurei em: 1. Em Andamento, 2. Finalizados, 3. Suspenso, 4. Aguardando.",
    );
  });

  it("nome de pasta perigoso: recusado antes de montar caminho", async () => {
    const m = montar(async () => ok("não devia"));
    await processar(pergunta({ pasta: ".." }), m.deps);
    expect(m.r.passos).toEqual(["pergunta:error"]);
    expect(String(ultimaDa(m.r, "m1").error)).toContain("barra");
  });

  it("passou do limite: error com a frase dos 30 minutos, o texto fica, e sincroniza assim mesmo", async () => {
    const m = montar(async (p) => {
      await p.aoMensagem({ texto: "meio caminho" });
      return ok("meio caminho", { estourou: true });
    });
    await processar(pergunta(), m.deps);

    expect(LIMITE_ESTOURADO).toBe("A resposta passou de 30 minutos e foi encerrada.");
    expect(ultimaDa(m.r, "r1")).toMatchObject({ status: "error", error: LIMITE_ESTOURADO, text: "meio caminho" });
    expect(m.r.passos.at(-1)).toBe("sincronizar");
  });

  it("result com erro: a resposta vira error com a mensagem do Claude", async () => {
    const m = montar(async () => ok("", { erro: "Limite do plano atingido." }));
    await processar(pergunta(), m.deps);
    expect(ultimaDa(m.r, "r1")).toMatchObject({ status: "error", error: "Limite do plano atingido." });
    expect(ultimaDa(m.r, "m1")).toMatchObject({ status: "done" });
  });

  it("retomada: resume é a sessão gravada e o cwd é o mesmo, mesmo com o cliente em outra pasta de status", async () => {
    const m = montar(async () => ok("lembro"));
    await processar(pergunta({ sessao: "abc" }), m.deps);

    // O cliente muda de status no OneDrive entre duas mensagens.
    rmSync(join(espelho, "1. Em Andamento", "Fulano de Tal"), { recursive: true });
    mkdirSync(join(espelho, "2. Finalizados", "Fulano de Tal"));
    await processar(pergunta({ id: "m2", sessao: "abc" }), m.deps);

    const cwd = pastaDaConversa(trabalho, CONVERSA);
    expect(m.r.pedidos.map((p) => p.resume)).toEqual(["abc", "abc"]);
    expect(m.r.pedidos.map((p) => p.cwd)).toEqual([cwd, cwd]);
    expect(readlinkSync(join(cwd, "cliente"))).toBe(join(espelho, "2. Finalizados", "Fulano de Tal"));
    expect(m.r.pedidos[1].limites.cliente).toBe(join(espelho, "2. Finalizados", "Fulano de Tal"));
  });

  it("a cerca passada ao Claude usa os limites da pasta real do cliente", async () => {
    const m = montar(async () => ok("ok"), { skills: [espelho] });
    await processar(pergunta(), m.deps);
    const { limites } = m.r.pedidos[0];
    const real = join(espelho, "1. Em Andamento", "Fulano de Tal");
    expect(limites.cliente).toBe(real);
    expect(limites.claude).toBe(join(real, "_Claude"));
    expect(limites.cwd).toBe(pastaDaConversa(trabalho, CONVERSA));
    expect(limites.skills).toEqual([espelho]);
  });

  it("sessão que não retoma: limpa a sessão, começa outra e avisa no começo da resposta", async () => {
    const m = montar(async (p, vez) => {
      if (vez === 1) return ok("", { erro: "No conversation found", sessaoInexistente: true });
      await p.aoMensagem({ sessao: "s2" });
      await p.aoMensagem({ texto: "Oi de novo" });
      return ok("Oi de novo");
    });
    await processar(pergunta({ sessao: "velha" }), m.deps);

    expect(m.r.pedidos.map((p) => p.resume)).toEqual(["velha", undefined]);
    expect(m.r.sessoes).toEqual([null, "s2"]);
    expect(AVISO_DE_SESSAO_NOVA).toBe(
      "(Não consegui retomar a conversa anterior; comecei uma nova a partir desta mensagem.)",
    );
    expect(ultimaDa(m.r, "r1")).toMatchObject({ status: "done", text: `${AVISO_DE_SESSAO_NOVA}\n\nOi de novo` });
  });

  it("sem assinatura (D16): error com a frase, e o serviço para", async () => {
    const m = montar(async () => {
      throw new SemAssinatura("bedrock");
    });
    const fim = await processar(pergunta(), m.deps);

    expect(fim).toEqual({ parar: true });
    expect(SEM_ASSINATURA).toBe("O Claude não está usando a assinatura; nada foi respondido.");
    expect(ultimaDa(m.r, "r1")).toMatchObject({ status: "error", error: SEM_ASSINATURA });
    expect(ultimaDa(m.r, "m1")).toMatchObject({ status: "error" });
  });

  it("o ambiente do Claude vai sem a senha do robô nem o Supabase, e com HOME e PATH", async () => {
    const m = montar(async () => ok("ok"));
    await processar(pergunta(), m.deps);
    const { env } = m.r.pedidos[0];
    expect(env.HOME).toBe("/home/plural");
    expect(env.PATH).toBe("/usr/bin");
    expect(Object.keys(env).filter((k) => k.startsWith("ROBO_") || k.startsWith("SUPABASE_"))).toEqual([]);
  });

  it("apontarAtalho lança: a pergunta vira error, e a mensagem seguinte é atendida", async () => {
    let primeira = true;
    const m = montar(async () => ok("respondida"));
    const deps: Dependencias = {
      ...m.deps,
      apontarAtalho: (pasta, alvo) => {
        m.r.passos.push("apontarAtalho");
        if (primeira) {
          primeira = false;
          throw new Error("disco cheio");
        }
        apontarAtalho(pasta, alvo);
      },
    };

    expect(await processar(pergunta(), deps)).toEqual({ parar: false });
    expect(ultimaDa(m.r, "m1")).toMatchObject({ status: "error" });
    expect(String(ultimaDa(m.r, "m1").error)).toContain("disco cheio");

    await processar(pergunta({ id: "m2" }), deps);
    expect(ultimaDa(m.r, "m2")).toMatchObject({ status: "done" });
    expect(ultimaDa(m.r, "r1")).toMatchObject({ status: "done", text: "respondida" });
  });

  it("exceção depois de a resposta nascer: as duas viram error, e o texto parcial fica", async () => {
    const m = montar(async (p) => {
      await p.aoMensagem({ texto: "parcial" });
      throw new Error("o Claude caiu");
    });
    expect(await processar(pergunta(), m.deps)).toEqual({ parar: false });
    expect(ultimaDa(m.r, "r1")).toMatchObject({ status: "error", text: "parcial" });
    expect(String(ultimaDa(m.r, "r1").error)).toContain("o Claude caiu");
    expect(ultimaDa(m.r, "m1")).toMatchObject({ status: "error", error: null });
    expect(m.r.passos.at(-1)).toBe("sincronizar");
  });

  it("falha ao criar a resposta: a pergunta vira error com o motivo", async () => {
    const m = montar(async () => ok("não devia"), { falhas: { criarResposta: true } });
    await processar(pergunta(), m.deps);
    expect(m.r.passos).not.toContain("rodarClaude");
    expect(ultimaDa(m.r, "m1")).toMatchObject({ status: "error" });
    expect(String(ultimaDa(m.r, "m1").error)).toContain("rede caiu");
  });
});
