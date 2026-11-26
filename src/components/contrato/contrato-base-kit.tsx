/**
 * O Plate do contrato sem React de edição: o kit da prévia (navegador) e do
 * Word (servidor, `src/lib/contrato/word.ts`).
 *
 * Só o que um contrato usa — parágrafo, títulos, negrito/itálico/sublinhado,
 * listas, alinhamento, tabela — e os quatro nós do contrato
 * (`src/lib/contrato/nos.ts`):
 *
 * - `campo_do_contrato` (inline, vazio) e `bloco_do_contrato` (bloco, vazio)
 *   são os marcadores do modelo: desenhados como um chip "‹rótulo›";
 * - `peca_campo` (inline) e `peca_bloco` (bloco) são as peças já calculadas:
 *   desenham só o texto. Com `marcarEditados`, a peça cujo texto não bate mais
 *   com o hash ganha o selo "editado à mão".
 *
 * Sem `'use client'`: o Word é desenhado no servidor por estes mesmos
 * componentes.
 */
import * as React from "react";

import {
  createSlatePlugin,
  getPluginByType,
  type Descendant,
  type SlateEditor,
  type Value,
} from "platejs";
import { SlateElement, type SlateElementProps } from "platejs/static";

import { BaseAlignKit } from "@/components/editor/plugins/align-base-kit";
import { BaseBasicBlocksKit } from "@/components/editor/plugins/basic-blocks-base-kit";
import { BaseBasicMarksKit } from "@/components/editor/plugins/basic-marks-base-kit";
import { BaseListKit } from "@/components/editor/plugins/list-base-kit";
import { BaseTableKit } from "@/components/editor/plugins/table-base-kit";
import {
  hashDaPeca,
  ROTULO_DO_BLOCO,
  ROTULO_DO_CAMPO,
  TIPO,
  type BlocoDoContrato,
  type CampoDoContrato,
  type NoDoContrato,
} from "@/lib/contrato/nos";

/** O chip de um marcador do modelo. Usado também pelo editor. */
export const CLASSE_DO_CHIP =
  "inline-flex items-center rounded-full bg-muted px-2 py-0.5 align-baseline text-sm font-medium text-primary";

/** Fundo das peças calculadas no editor: a equipe vê o que o sistema escreveu. */
export const CLASSE_DA_PECA_CAMPO = "rounded-xl bg-accent px-0.5";

export function rotuloDoCampo(campo: unknown): string {
  return ROTULO_DO_CAMPO[campo as CampoDoContrato] ?? String(campo ?? "campo");
}

export function rotuloDoBloco(bloco: unknown): string {
  return ROTULO_DO_BLOCO[bloco as BlocoDoContrato] ?? String(bloco ?? "bloco");
}

/** A peça mudou desde a montagem? Peça sem hash não é tratada como editada. */
export function pecaFoiEditada(no: NoDoContrato): boolean {
  return typeof no.hash === "string" && hashDaPeca(no) !== no.hash;
}

export function SeloEditadoAMao() {
  return (
    <span
      contentEditable={false}
      className="ml-1 inline-flex select-none items-center rounded-full bg-brand/15 px-2 py-0.5 align-baseline text-xs font-medium text-brand"
    >
      editado à mão
    </span>
  );
}

/**
 * Tipo de nó que nenhum plugin conhece (veio de outro editor, de uma versão
 * antiga, de um Word importado) não pode derrubar a prévia nem o Word: vira
 * parágrafo. Se dentro dele houver blocos, os blocos sobem no lugar dele.
 */
export function normalizarDesconhecidos(editor: SlateEditor, nos: Descendant[]): Descendant[] {
  return nos.flatMap((no): Descendant[] => {
    if (!("children" in no) || !Array.isArray(no.children)) return [no];
    const filhos = normalizarDesconhecidos(editor, no.children as Descendant[]);
    const tipo = typeof no.type === "string" ? no.type : undefined;
    if (tipo && getPluginByType(editor, tipo)) return [{ ...no, children: filhos } as Descendant];

    const temBloco = filhos.some((filho) => {
      if (!("children" in filho)) return false;
      const plugin = typeof filho.type === "string" ? getPluginByType(editor, filho.type) : null;
      return !plugin?.node.isInline;
    });
    if (temBloco) return filhos;

    // Só o texto: os atributos do nó estranho (url de imagem e afins) ficam.
    return [{ type: "p", children: filhos.length > 0 ? filhos : [{ text: "" }] } as Descendant];
  });
}

/**
 * Raiz do contrato: normaliza o valor que chega e guarda a opção
 * `marcarEditados`, lida pelas peças na hora de desenhar.
 */
export const BaseContratoPlugin = createSlatePlugin({
  key: "contrato",
  options: { marcarEditados: false },
  transformInitialValue: ({ editor, value }) =>
    normalizarDesconhecidos(editor, value as Descendant[]) as Value,
});

function marcarEditados(editor: SlateEditor): boolean {
  return editor.getOption(BaseContratoPlugin, "marcarEditados") === true;
}

export function CampoDoContratoStatic(props: SlateElementProps) {
  return (
    <SlateElement {...props} as="span">
      <span className={CLASSE_DO_CHIP}>‹{rotuloDoCampo(props.element.campo)}›</span>
      {props.children}
    </SlateElement>
  );
}

export function BlocoDoContratoStatic(props: SlateElementProps) {
  return (
    <SlateElement {...props} className="my-1">
      <span className={CLASSE_DO_CHIP}>‹{rotuloDoBloco(props.element.bloco)}›</span>
      {props.children}
    </SlateElement>
  );
}

export function PecaCampoStatic(props: SlateElementProps) {
  const editado = marcarEditados(props.editor) && pecaFoiEditada(props.element as NoDoContrato);
  return (
    <SlateElement {...props} as="span">
      {props.children}
      {editado && <SeloEditadoAMao />}
    </SlateElement>
  );
}

export function PecaBlocoStatic(props: SlateElementProps) {
  const editado = marcarEditados(props.editor) && pecaFoiEditada(props.element as NoDoContrato);
  return (
    <SlateElement {...props}>
      {editado && <SeloEditadoAMao />}
      {props.children}
    </SlateElement>
  );
}

/**
 * O `peca_bloco` no Word: só os blocos de dentro, sem elemento em volta. O
 * contrato é o que o cliente assina, e o `div` da peça fica à mercê do
 * `html-to-docx` decidir se vira um parágrafo vazio antes da cláusula. O selo
 * não vai ao Word.
 */
export function PecaBlocoDocx(props: SlateElementProps) {
  return <>{props.children}</>;
}

export const BaseCampoDoContratoPlugin = createSlatePlugin({
  key: TIPO.campo,
  node: { isElement: true, isInline: true, isVoid: true },
});

export const BaseBlocoDoContratoPlugin = createSlatePlugin({
  key: TIPO.bloco,
  node: { isElement: true, isVoid: true },
});

export const BasePecaCampoPlugin = createSlatePlugin({
  key: TIPO.pecaCampo,
  node: { isElement: true, isInline: true },
});

export const BasePecaBlocoPlugin = createSlatePlugin({
  key: TIPO.pecaBloco,
  node: { isElement: true },
});

export const ContratoBaseKit = [
  ...BaseBasicBlocksKit,
  ...BaseBasicMarksKit,
  ...BaseListKit,
  ...BaseAlignKit,
  ...BaseTableKit,
  BaseCampoDoContratoPlugin.withComponent(CampoDoContratoStatic),
  BaseBlocoDoContratoPlugin.withComponent(BlocoDoContratoStatic),
  BasePecaCampoPlugin.withComponent(PecaCampoStatic),
  BasePecaBlocoPlugin.withComponent(PecaBlocoStatic),
  BaseContratoPlugin,
];

/** O kit do Word (`src/lib/contrato/word.ts`): o da prévia, com o `peca_bloco` sem invólucro. */
export const ContratoWordKit = ContratoBaseKit.map((plugin) =>
  plugin.key === TIPO.pecaBloco ? BasePecaBlocoPlugin.withComponent(PecaBlocoDocx) : plugin,
);
