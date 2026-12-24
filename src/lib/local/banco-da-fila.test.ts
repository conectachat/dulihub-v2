import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { armazemDaFila, BancoDaFila } from "./banco-da-fila";
import type { ItemDaFila } from "./fila";

/** A fila no Dexie: o que só o banco de verdade do aparelho garante. */

let banco: BancoDaFila;

beforeEach(async () => {
  banco = new BancoDaFila("u1");
  await banco.open();
});

afterEach(async () => {
  banco.close();
  await BancoDaFila.delete("dulihub-fila-u1");
});

function item(id: string, estado: ItemDaFila["estado"] = "pendente"): ItemDaFila {
  return {
    id,
    alvo: id,
    depende: [],
    passos: [{ tipo: "delete", tabela: "tags", id }],
    rotulo: id,
    criada_em: "2026-12-24T10:00:00Z",
    estado,
    enviada_em: estado === "enviada" ? "2026-12-24T10:00:01Z" : null,
    motivo: null,
  };
}

describe("gravarJuntos (REC-13)", () => {
  it("grava todos", async () => {
    await armazemDaFila(banco).gravarJuntos([item("a"), item("b")]);

    expect(await banco.fila.count()).toBe(2);
  });

  it("um recusado pelo IndexedDB leva os outros junto: nada fica", async () => {
    // Função não se clona: é o jeito de o segundo item falhar de verdade.
    const ruim = { ...item("ruim"), motivo: (() => "") as unknown as string };

    await expect(armazemDaFila(banco).gravarJuntos([item("bom"), ruim])).rejects.toThrow();

    expect(await banco.fila.count()).toBe(0);
  });
});

describe("gravarSeIgual", () => {
  it("outra aba atrasada não transforma em conflito o que já subiu", async () => {
    // Duas abas mandam o mesmo item; a segunda recebe recusa do que a
    // primeira já gravou. O que o servidor aceitou não volta atrás.
    const lido = item("e");
    await banco.fila.put(item("e", "enviada"));

    await armazemDaFila(banco).gravarSeIgual(lido, {
      ...lido,
      estado: "conflito",
      motivo: "Recusado.",
    });

    expect((await banco.fila.get("e"))?.estado).toBe("enviada");
  });
});
