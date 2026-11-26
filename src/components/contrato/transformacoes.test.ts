import { createSlateEditor, type Value } from "platejs";
import { describe, expect, it } from "vitest";

import { TIPO } from "@/lib/contrato/nos";

import { ContratoBaseKit } from "./contrato-base-kit";
import { inserirBloco, inserirCampo } from "./transformacoes";

function editorCom(value: Value) {
  return createSlateEditor({ plugins: ContratoBaseKit, value });
}

describe("inserirCampo", () => {
  it("põe o campo inline no parágrafo do cursor", () => {
    const editor = editorCom([{ type: "p", children: [{ text: "CPF: " }] }]);
    editor.tf.select({ path: [0, 0], offset: 5 });

    inserirCampo(editor, "cpf");

    const paragrafo = editor.children[0];
    expect(paragrafo.type).toBe("p");
    const campo = paragrafo.children.find((n) => "type" in n && n.type === TIPO.campo);
    expect(campo).toMatchObject({ type: TIPO.campo, campo: "cpf" });
    expect(editor.api.isInline(campo as never)).toBe(true);
    expect(editor.api.isVoid(campo as never)).toBe(true);
  });
});

describe("inserirBloco", () => {
  it("o pagamento entra como bloco com prefixo 3", () => {
    const editor = editorCom([
      { type: "p", children: [{ text: "Antes" }] },
      { type: "p", children: [{ text: "Depois" }] },
    ]);
    editor.tf.select({ path: [0, 0], offset: 5 });

    inserirBloco(editor, "pagamento");

    const bloco = editor.children.find((n) => n.type === TIPO.bloco);
    expect(bloco).toMatchObject({ type: TIPO.bloco, bloco: "pagamento", prefixo: "3" });
    expect(editor.api.isVoid(bloco as never)).toBe(true);
  });

  it("serviços entra sem prefixo", () => {
    const editor = editorCom([{ type: "p", children: [{ text: "Antes" }] }]);
    editor.tf.select({ path: [0, 0], offset: 5 });

    inserirBloco(editor, "servicos");

    const bloco = editor.children.find((n) => n.type === TIPO.bloco);
    expect(bloco).toMatchObject({ type: TIPO.bloco, bloco: "servicos" });
    expect(bloco).not.toHaveProperty("prefixo");
  });
});
