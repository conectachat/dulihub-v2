/**
 * Inserir os marcadores do modelo no editor do contrato.
 *
 * Valem para o editor de tela (Plate) e para o editor estático do teste: só
 * usam `editor.tf`, que os dois têm.
 */
import type { SlateEditor, TElement } from "platejs";

import { PREFIXO_DO_PAGAMENTO } from "@/lib/contrato/montagem";
import { TIPO, type BlocoDoContrato, type CampoDoContrato } from "@/lib/contrato/nos";

/** O campo entra inline, no ponto do cursor, e o cursor segue depois dele. */
export function inserirCampo(editor: SlateEditor, campo: CampoDoContrato): void {
  const no: TElement = { type: TIPO.campo, campo, children: [{ text: "" }] };
  editor.tf.insertNodes(no);
  editor.tf.move({ unit: "offset" });
}

/**
 * O bloco entra no lugar do cursor (o parágrafo se divide ali). O pagamento
 * nasce com o prefixo da cláusula 3, que a equipe troca no próprio bloco.
 * Bloco vazio no fim do texto prenderia o cursor: entra um parágrafo depois.
 */
export function inserirBloco(editor: SlateEditor, bloco: BlocoDoContrato): void {
  const no: TElement = {
    type: TIPO.bloco,
    bloco,
    ...(bloco === "pagamento" ? { prefixo: PREFIXO_DO_PAGAMENTO } : {}),
    children: [{ text: "" }],
  };
  editor.tf.insertNodes(no);

  const ultimo = editor.children[editor.children.length - 1];
  if (ultimo?.type === TIPO.bloco) {
    editor.tf.insertNodes(
      { type: "p", children: [{ text: "" }] },
      { at: [editor.children.length], select: true },
    );
  }
}
