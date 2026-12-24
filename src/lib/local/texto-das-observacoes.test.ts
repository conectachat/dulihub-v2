// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { textoDosPedacos } from "./texto-das-observacoes";

/** Texto que o banco nunca aceita precisa poder ser lido e copiado (D2). */
describe("textoDosPedacos", () => {
  it("lê o que foi digitado mesmo sem o começo da página", () => {
    const doc = new Y.Doc();
    const raiz = doc.get("content", Y.XmlText);
    const linha = new Y.XmlText();
    raiz.insertEmbed(0, linha);
    linha.insert(0, "já estava no banco ");

    const pedacos: Uint8Array[] = [];
    doc.on("update", (u: Uint8Array) => pedacos.push(u));
    for (const letra of "Ligar") linha.insert(linha.length, letra);
    const outra = new Y.XmlText();
    raiz.insertEmbed(1, outra);
    outra.insert(0, "amanhã cedo");
    outra.delete(6, 5);

    expect(textoDosPedacos(pedacos)).toBe("Ligar\namanhã");
  });

  it("sem texto nenhum, devolve vazio", () => {
    expect(textoDosPedacos([])).toBe("");
  });
});
