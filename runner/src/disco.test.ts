import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { apontarAtalho, conteudoDe, listarStatus } from "./disco";

let raiz: string;

beforeEach(() => {
  raiz = realpathSync(mkdtempSync(join(tmpdir(), "disco-")));
});
afterEach(() => rmSync(raiz, { recursive: true, force: true }));

describe("apontarAtalho", () => {
  it("cria a pasta da conversa e o atalho cliente", () => {
    const alvo = join(raiz, "Clientes", "1. Em Andamento", "Fulano");
    mkdirSync(alvo, { recursive: true });
    const conversa = join(raiz, "trabalho", "conversas", "c1");

    apontarAtalho(conversa, alvo);

    expect(readlinkSync(join(conversa, "cliente"))).toBe(alvo);
    expect(readdirSync(conversa)).toEqual(["cliente"]);
  });

  it("troca o atalho existente sem deixar sobra", () => {
    const a = join(raiz, "a");
    const b = join(raiz, "b");
    mkdirSync(a);
    mkdirSync(b);
    const conversa = join(raiz, "c1");

    apontarAtalho(conversa, a);
    apontarAtalho(conversa, b);
    apontarAtalho(conversa, b);

    expect(readlinkSync(join(conversa, "cliente"))).toBe(b);
    expect(readdirSync(conversa)).toEqual(["cliente"]);
  });

  it("recusa trocar uma pasta de verdade chamada cliente", () => {
    const conversa = join(raiz, "c1");
    mkdirSync(join(conversa, "cliente"), { recursive: true });
    writeFileSync(join(conversa, "cliente", "x"), "x");
    mkdirSync(join(raiz, "alvo"));

    expect(() => apontarAtalho(conversa, join(raiz, "alvo"))).toThrow();
    expect(readdirSync(conversa)).toEqual(["cliente"]);
  });
});

describe("listarStatus", () => {
  it("lista só as pastas de cada status; status que não existe vem vazio", () => {
    const espelho = join(raiz, "Clientes");
    mkdirSync(join(espelho, "1. Em Andamento", "Fulano"), { recursive: true });
    mkdirSync(join(espelho, "1. Em Andamento", "Beltrano"));
    writeFileSync(join(espelho, "1. Em Andamento", "solto.txt"), "x");
    mkdirSync(join(espelho, "2. Finalizados", "Ciclano"), { recursive: true });

    const l = listarStatus(espelho);

    expect(l["1. Em Andamento"]?.slice().sort()).toEqual(["Beltrano", "Fulano"]);
    expect(l["2. Finalizados"]).toEqual(["Ciclano"]);
    expect(l["3. Suspenso"]).toEqual([]);
    expect(l["4. Aguardando"]).toEqual([]);
  });

  it("atalho para pasta conta como pasta", () => {
    const espelho = join(raiz, "Clientes");
    mkdirSync(join(espelho, "1. Em Andamento"), { recursive: true });
    mkdirSync(join(raiz, "real"));
    symlinkSync(join(raiz, "real"), join(espelho, "1. Em Andamento", "Fulano"));
    expect(listarStatus(espelho)["1. Em Andamento"]).toEqual(["Fulano"]);
  });

  it("espelho que não existe: lança, em vez de dizer que o cliente não está lá", () => {
    expect(() => listarStatus(join(raiz, "nao-existe"))).toThrow(/Espelho do OneDrive não encontrado/);
  });
});

describe("conteudoDe", () => {
  it("lista o que há na pasta do cliente", () => {
    const espelho = join(raiz, "Clientes");
    mkdirSync(join(espelho, "1. Em Andamento", "Fulano", "_Claude"), { recursive: true });
    expect(conteudoDe(espelho, "1. Em Andamento/Fulano")).toEqual(["_Claude"]);
  });
});
