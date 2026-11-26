import { render, screen } from "@testing-library/react";
import { createPlateEditor } from "platejs/react";
import type { Value } from "platejs";
import { describe, expect, it, vi } from "vitest";

import { EXEMPLOS } from "@/lib/contrato/exemplos";
import { montarContrato, pecasEditadas, type DadosDoContrato } from "@/lib/contrato/montagem";
import {
  CAMPOS_DO_CONTRATO,
  TIPO,
  type CampoDoContrato,
  type CorpoDoContrato,
  type NoDoContrato,
} from "@/lib/contrato/nos";

import { ContratoKit } from "./contrato-kit";
import EditorDoContratoPlate from "./editor-do-contrato-plate";
import { PreviaDoContrato } from "./previa-do-contrato";

/**
 * A ida e volta do "editado à mão": o contrato montado entra no editor da
 * versão, o Plate normaliza o valor do jeito dele, alguém mexe numa cláusula
 * livre e o valor que o editor devolve (`aoMudar`, isto é, `editor.children`)
 * é o que se grava. Se a normalização mexesse nas peças, a prévia acusaria
 * "editado à mão" sem ninguém ter tocado nelas — e o Gerar de novo avisaria
 * de uma edição que não existe.
 */

const campos = Object.fromEntries(
  CAMPOS_DO_CONTRATO.map((c) => [c, c === "nome" ? "Maria Exemplo" : `valor de ${c}`]),
) as Record<CampoDoContrato, string>;

const campo = (c: CampoDoContrato): NoDoContrato => ({ type: TIPO.campo, campo: c, children: [{ text: "" }] });

// O campo no fim do parágrafo (sem texto depois) é o caso em que o Slate
// acrescenta um texto vazio em volta do inline.
const modelo: CorpoDoContrato = [
  { type: "h1", children: [{ text: "Contrato de Prestação de Serviços" }] },
  { type: "p", children: [{ text: "Contratante: " }, campo("nome"), { text: ", CPF " }, campo("cpf")] },
  { type: "h2", children: [{ text: "1. Objeto" }] },
  { type: TIPO.bloco, bloco: "servicos", children: [{ text: "" }] },
  { type: "h2", children: [{ text: "3. Pagamento" }] },
  { type: TIPO.bloco, bloco: "pagamento", prefixo: "3", children: [{ text: "" }] },
  { type: "p", children: [{ text: "São Paulo, " }, campo("data_do_contrato")] },
  {
    type: "table",
    children: [
      {
        type: "tr",
        children: [
          { type: "td", children: [{ type: "p", children: [campo("assinante_nome")] }] },
          { type: "td", children: [{ type: "p", children: [campo("nome")] }] },
        ],
      },
    ],
  },
];

const servicos: CorpoDoContrato[] = [
  [
    { type: "p", children: [{ text: "Assessoria para o visto EB-2 NIW:" }] },
    { type: "p", listStyleType: "disc", indent: 1, children: [{ text: "petição" }] },
    { type: "p", listStyleType: "disc", indent: 1, children: [{ text: "cartas" }] },
  ],
  [{ type: "p", children: [{ text: "Assessoria para o ", bold: true }, { text: "visto de turista." }] }],
];

function dadosCom(forma: DadosDoContrato["forma"]): DadosDoContrato {
  return {
    campos,
    servicos,
    forma,
    frases: { pix: "Frase do Pix.", transferencia: "Frase da transferência.", cartao: "Frase do cartão." },
  };
}

/** O editor da versão, como o `usePlateEditor` de `editor-do-contrato-plate.tsx` o cria. */
function editorDaVersao(corpo: CorpoDoContrato) {
  const editor = createPlateEditor({ plugins: ContratoKit, value: structuredClone(corpo) as Value });
  // Tudo o que o Slate normalizaria em qualquer momento da edição, de uma vez.
  editor.tf.normalize({ force: true });
  return editor;
}

describe("editor da versão", () => {
  it("abrir o contrato montado não devolve peça marcada", () => {
    const aoMudar = vi.fn();
    render(
      <EditorDoContratoPlate valorInicial={montarContrato(modelo, dadosCom(EXEMPLOS[0].forma))} aoMudar={aoMudar} modo="versao" />,
    );

    expect(screen.getAllByText("Maria Exemplo").length).toBeGreaterThan(0);
    for (const [valor] of aoMudar.mock.calls) expect(pecasEditadas(valor)).toEqual([]);
  });
});

describe.each(EXEMPLOS.map((e) => [e.titulo, e.forma] as const))("ida e volta: %s", (_titulo, forma) => {
  it("editar fora das peças não marca peça nenhuma", () => {
    const editor = editorDaVersao(montarContrato(modelo, dadosCom(forma)));

    // Um texto no título, que não é peça.
    editor.tf.insertText(" (revisado)", { at: { path: [0, 0], offset: 33 } });
    const emitido = editor.children as CorpoDoContrato;

    expect(JSON.stringify(emitido)).toContain("(revisado)");
    expect(pecasEditadas(emitido)).toEqual([]);

    render(<PreviaDoContrato corpo={emitido} marcarEditados />);
    expect(screen.getByText(/\(revisado\)/)).toBeInTheDocument();
    expect(screen.queryByText("editado à mão")).not.toBeInTheDocument();
  });

  it("editar dentro de uma peça é o que aparece", () => {
    const editor = editorDaVersao(montarContrato(modelo, dadosCom(forma)));

    // O nome, no segundo parágrafo: [1] → "Contratante: ", peca_campo, …
    const [, caminho] = editor.api.node({ at: [], match: (n) => (n as NoDoContrato).type === TIPO.pecaCampo })!;
    editor.tf.insertText("Editada ", { at: { path: [...caminho, 0], offset: 6 } });
    const emitido = editor.children as CorpoDoContrato;

    expect(pecasEditadas(emitido)).toEqual(["Nome"]);

    render(<PreviaDoContrato corpo={emitido} marcarEditados />);
    expect(screen.getAllByText("editado à mão")).toHaveLength(1);
  });
});
