import { type TElement, KEYS, PathApi } from 'platejs';
import type { PlateEditor } from 'platejs/react';

/**
 * No Plate, "dentro do toggle" não é filho na árvore: são os blocos seguintes
 * com recuo maior que o dele. Sem nenhum, abrir o toggle só gira a seta.
 */

/** Item de lista nasce com recuo 1, que é o do marcador — o Plate desconta. */
export const recuoDe = (bloco: TElement) => {
  const recuo = Number(bloco[KEYS.indent] ?? 0);
  return bloco[KEYS.listType] && recuo ? recuo - 1 : recuo;
};

export const toggleVazio = (toggle: TElement, seguinte: TElement | undefined) =>
  !seguinte || recuoDe(seguinte) <= Number(toggle[KEYS.indent] ?? 0);

/** O primeiro parágrafo de dentro, logo abaixo do título, já com o cursor. */
export const escreverDentroDoToggle = (editor: PlateEditor, toggle: TElement) => {
  const path = editor.api.node({ id: toggle.id as string, at: [] })?.[1];
  if (!path) return;

  editor.tf.insertNodes(
    editor.api.create.block({
      type: KEYS.p,
      [KEYS.indent]: Number(toggle[KEYS.indent] ?? 0) + 1,
    }),
    { at: PathApi.next(path), select: true }
  );
  editor.tf.focus();
};
